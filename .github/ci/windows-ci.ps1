param(
    [Parameter(Mandatory)][ValidateSet('Validate', 'Build')][string]$Phase,
    [switch]$Offline,
    [switch]$RequireCleanCheckout,
    [string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$previousLocation = Get-Location
$previousTemp = $env:TEMP
$previousTmp = $env:TMP
$checks = [Collections.Generic.List[object]]::new()
$fatal = $null
$started = [DateTime]::UtcNow
$target = 'x86_64-pc-windows-msvc'
if (!$OutputDirectory) { $OutputDirectory = "logs/windows-ci/$($Phase.ToLowerInvariant())" }
$output = [IO.Path]::GetFullPath((Join-Path $repoRoot $OutputDirectory))
$allowedOutput = [IO.Path]::GetFullPath((Join-Path $repoRoot 'logs/windows-ci')) + [IO.Path]::DirectorySeparatorChar
if (!$output.StartsWith($allowedOutput, [StringComparison]::OrdinalIgnoreCase)) { throw 'Output must be under logs/windows-ci/.' }
if (Test-Path -LiteralPath (Join-Path $output 'checks.json')) { throw 'Use a fresh output directory; existing evidence will not be overwritten.' }
New-Item -ItemType Directory -Force -Path $output | Out-Null
$source = $null
$tools = $null
$lockHashes = @{}

function Get-LockHashes {
    $hashes = @{}
    foreach ($file in @('package.json', 'bun.lock', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock')) {
        $hashes[$file] = (Get-FileHash -LiteralPath (Join-Path $repoRoot $file) -Algorithm SHA256).Hash
    }
    return $hashes
}

function Assert-CleanSource {
    $status = @(git -C $repoRoot status --porcelain=v1 --untracked-files=normal)
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect Git status.' }
    if ($status.Count) { throw 'A clean committed checkout is required. Existing changes will not be staged or discarded.' }
}

function Get-TestCounts([string]$Kind, [string]$Path) {
    $counts = [ordered]@{ passed = 0; failed = 0; skipped = 0 }
    if ($Kind -eq 'JUnit') {
        [xml]$xml = Get-Content -LiteralPath $Path -Raw
        # Node can emit direct testcase children; Bun uses nested testsuites.
        # Count individual cases once rather than adding aggregate suite totals.
        $cases = @($xml.SelectNodes('//testcase'))
        if (!$cases.Count) { throw 'No JUnit test cases were reported.' }
        foreach ($case in $cases) {
            if ($case.SelectSingleNode('failure|error')) { $counts.failed++ }
            elseif ($case.SelectSingleNode('skipped')) { $counts.skipped++ }
            else { $counts.passed++ }
        }
    } else {
        $matches = [regex]::Matches((Get-Content -LiteralPath $Path -Raw), 'test result: \w+\. (\d+) passed; (\d+) failed; (\d+) ignored;')
        if (!$matches.Count) { throw 'No Rust test-result summaries were reported.' }
        foreach ($match in $matches) {
            $counts.passed += [int]$match.Groups[1].Value
            $counts.failed += [int]$match.Groups[2].Value
            $counts.skipped += [int]$match.Groups[3].Value
        }
    }
    if (($counts.passed + $counts.failed + $counts.skipped) -eq 0) { throw 'Required suite reported zero tests.' }
    return $counts
}

function Invoke-Check {
    param([string]$Name, [string]$Executable, [string[]]$Arguments,
        [string]$WorkingDirectory = $repoRoot, [string]$TestKind, [string]$TestReport)
    $log = Join-Path $output "$Name.log"
    $timer = [Diagnostics.Stopwatch]::StartNew()
    Push-Location -LiteralPath $WorkingDirectory
    try {
        & $Executable @Arguments 2>&1 | Tee-Object -FilePath $log | Out-Host
        $code = $LASTEXITCODE
    } finally { Pop-Location }
    $counts = $null
    $reportError = $null
    if ($TestKind) {
        try { $counts = Get-TestCounts $TestKind $(if ($TestReport) { $TestReport } else { $log }) }
        catch { $reportError = $_.Exception.Message }
    }
    $ok = $code -eq 0 -and !$reportError -and (!$counts -or $counts.failed -eq 0)
    $checks.Add([ordered]@{ name = $Name; result = $(if ($ok) { 'PASS' } else { 'FAIL' }); exitCode = $code;
        seconds = [math]::Round($timer.Elapsed.TotalSeconds, 3); tests = $counts; reportingError = $reportError })
    $checks | ConvertTo-Json -Depth 6 -AsArray | Set-Content -LiteralPath (Join-Path $output 'checks.json') -Encoding utf8
    return $ok
}

try {
    Set-Location -LiteralPath $repoRoot
    if ($env:OS -ne 'Windows_NT' -or ![Environment]::Is64BitProcess) { throw 'Use native Windows x64 PowerShell.' }
    foreach ($tool in @('bun', 'node', 'cargo', 'rustc', 'git')) {
        if (!(Get-Command $tool -ErrorAction SilentlyContinue)) { throw "Missing $tool; this script never installs tools or dependencies." }
    }
    $commit = (git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve source commit.' }
    $status = @(git status --porcelain=v1 --untracked-files=normal)
    $source = [ordered]@{ commit = $commit; dirty = [bool]$status.Count; ref = $env:GITHUB_REF; status = $status }
    if ($env:GITHUB_SHA -and $env:GITHUB_SHA -ne $commit) { throw 'Checkout does not match the workflow commit.' }
    if ($RequireCleanCheckout -or $Phase -eq 'Build') { Assert-CleanSource }
    $tools = [ordered]@{ bun = (& bun --version | Out-String).Trim(); node = (& node --version | Out-String).Trim();
        cargo = (& cargo --version | Out-String).Trim(); rustc = (& rustc -vV | Out-String).Trim();
        imageOS = $env:ImageOS; imageVersion = $env:ImageVersion; os = [Environment]::OSVersion.VersionString }
    $vswhere = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio/Installer/vswhere.exe'
    if (Test-Path -LiteralPath $vswhere) {
        $tools.visualStudioVersion = (& $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationVersion | Out-String).Trim()
        $vsPath = (& $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath | Out-String).Trim()
        if ($vsPath) {
            $vcVersionFile = Join-Path $vsPath 'VC/Auxiliary/Build/Microsoft.VCToolsVersion.default.txt'
            if (Test-Path -LiteralPath $vcVersionFile) { $tools.msvcToolsVersion = (Get-Content -LiteralPath $vcVersionFile -Raw).Trim() }
        }
    }
    if ($tools.rustc -notmatch "host: $target") { throw 'Rust host must be native x64 MSVC.' }
    foreach ($version in @(@($env:BLOOM_BUN_VERSION, $tools.bun), @($env:BLOOM_NODE_VERSION, $tools.node.TrimStart('v')),
        @($env:BLOOM_RUST_VERSION, ((& rustc --version) -split ' ')[1]))) {
        if ($version[0] -and $version[0] -ne $version[1]) { throw "Unexpected tool version: expected $($version[0]), got $($version[1])." }
    }
    if (!(Test-Path -LiteralPath 'node_modules')) { throw 'Install locked dependencies explicitly before running this script.' }
    $config = Get-Content -LiteralPath 'src-tauri/tauri.conf.json' -Raw | ConvertFrom-Json
    if ($config.identifier -ne 'com.bloomcustom.next' -or $config.productName -ne 'Bloom Next' -or
        $config.bundle.active -ne $false -or $config.bundle.createUpdaterArtifacts -ne $false -or
        $config.plugins.updater.active -ne $false -or @($config.plugins.updater.endpoints).Count -ne 0) {
        throw 'Next identity/distribution safety configuration changed; review before building.'
    }
    $lockHashes = Get-LockHashes
    $tempRoot = Join-Path $output 'temp'
    New-Item -ItemType Directory -Force -Path $tempRoot | Out-Null
    $env:TEMP = $tempRoot
    $env:TMP = $tempRoot
    $cargoLock = @('--locked')
    if ($Offline) { $cargoLock += '--offline' }

    $environmentOk = Invoke-Check 'frontend-environment' 'node' @('scripts/frontend-build-info.mjs',
        '--output', (Join-Path $output 'frontend-environment.json'))
    $frontendOk = Invoke-Check 'frontend-build' 'bun' @('run', 'build')
    if (!$environmentOk) { $frontendOk = $false }
    if ($Phase -eq 'Validate') {
        $tsFiles = @(Get-ChildItem -LiteralPath 'scripts' -Filter '*.test.ts' | Sort-Object Name)
        $nodeFiles = @(Get-ChildItem -LiteralPath 'scripts' -Filter '*.test.mjs' | Sort-Object Name)
        if (!$tsFiles.Count -or !$nodeFiles.Count) { throw 'Required test files are missing.' }
        foreach ($file in $tsFiles) {
            $report = Join-Path $output "$($file.BaseName).xml"
            $null = Invoke-Check "ts-$($file.BaseName)" 'bun' @('test', $file.FullName, '--reporter=junit', '--reporter-outfile', $report) -TestKind JUnit -TestReport $report
        }
        $nodeReport = Join-Path $output 'node-tests.xml'
        $null = Invoke-Check 'node-tests' 'node' (@('--test', '--test-reporter=spec', '--test-reporter-destination=stdout',
            '--test-reporter=junit', "--test-reporter-destination=$nodeReport") + @($nodeFiles.FullName)) -TestKind JUnit -TestReport $nodeReport
        $null = Invoke-Check 'cargo-check' 'cargo' (@('check') + $cargoLock) -WorkingDirectory (Join-Path $repoRoot 'src-tauri')
        $null = Invoke-Check 'cargo-clippy' 'cargo' (@('clippy') + $cargoLock + @('--all-targets')) -WorkingDirectory (Join-Path $repoRoot 'src-tauri')
        # Do not use --ignored: interactive WebView/tray tests stay excluded.
        $null = Invoke-Check 'cargo-tests' 'cargo' (@('test') + $cargoLock + @('--no-fail-fast')) -WorkingDirectory (Join-Path $repoRoot 'src-tauri') -TestKind Rust
    } else {
        if (!$frontendOk) { throw 'Frontend build failed; native artifact will not be produced.' }
        if ($env:GITHUB_ACTIONS -eq 'true' -and $env:BLOOM_VALIDATION_RESULT -ne 'success') { throw 'Required validation job did not succeed.' }
        $releaseOk = Invoke-Check 'cargo-release' 'cargo' (@('build', '--release', '--bin', 'bloom-next', '--target', $target,
            '--features', 'tauri/custom-protocol') + $cargoLock) -WorkingDirectory (Join-Path $repoRoot 'src-tauri')
        if (!$releaseOk) { throw 'Native Release compilation failed.' }
        Assert-CleanSource
        $exe = Join-Path $repoRoot "src-tauri/target/$target/release/bloom-next.exe"
        $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($exe))
        try {
            if ($reader.ReadUInt16() -ne 0x5a4d) { throw 'Artifact is not a PE executable.' }
            $reader.BaseStream.Position = 0x3c
            $pe = $reader.ReadInt32()
            $reader.BaseStream.Position = $pe
            if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne 0x8664) { throw 'Artifact must be Windows x64 PE.' }
        } finally { $reader.Dispose() }
        $signature = Get-AuthenticodeSignature -LiteralPath $exe
        if ($signature.Status.ToString() -ne 'NotSigned') { throw 'Expected an unsigned test executable; review unexpected signature state.' }
        $package = Join-Path $output 'package'
        if (Test-Path -LiteralPath $package) { throw 'Refusing to mix a new artifact with existing package contents.' }
        New-Item -ItemType Directory -Path $package | Out-Null
        Copy-Item -LiteralPath $exe -Destination $package
        Copy-Item -LiteralPath (Join-Path $repoRoot 'LICENSE') -Destination $package
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'TEST_ARTIFACT_README_AR.md') -Destination $package
        $files = @(Get-ChildItem -LiteralPath $package -File | Sort-Object Name | ForEach-Object {
            [ordered]@{ name = $_.Name; bytes = $_.Length; sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash }
        })
        [ordered]@{ formatVersion = 1; product = $config.productName; identifier = $config.identifier; version = $config.version;
            sourceCommit = $commit; sourceClean = $true; repository = $env:GITHUB_REPOSITORY; ref = $env:GITHUB_REF;
            runId = $env:GITHUB_RUN_ID; runAttempt = $env:GITHUB_RUN_ATTEMPT; target = $target; profile = 'release';
            cargoFeatures = @('tauri/custom-protocol'); tools = $tools; lockfileSHA256 = $lockHashes;
            validationJobResult = $env:BLOOM_VALIDATION_RESULT; interactiveQA = 'NOT VERIFIED'; signed = $false; signatureStatus = $signature.Status.ToString();
            prerequisites = @('Microsoft VC++ v14 x64 runtime compatible with build tools', 'Usable Microsoft WebView2 Runtime, x64');
            files = $files } | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $package 'manifest.json') -Encoding utf8
        Get-ChildItem -LiteralPath $package -File | Sort-Object Name | ForEach-Object {
            '{0}  {1}' -f (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash, $_.Name
        } | Set-Content -LiteralPath (Join-Path $package 'SHA256SUMS.txt') -Encoding ascii
    }
    $after = Get-LockHashes
    foreach ($file in $lockHashes.Keys) { if ($lockHashes[$file] -ne $after[$file]) { throw "Dependency input changed: $file" } }
    if ($RequireCleanCheckout) { Assert-CleanSource }
    if (@($checks | Where-Object result -eq 'FAIL').Count) { throw 'One or more required checks failed. See checks.json and logs.' }
} catch {
    $fatal = $_.Exception.Message
    throw
} finally {
    $result = if ($fatal -or @($checks | Where-Object result -eq 'FAIL').Count) { 'FAIL' } else { 'PASS' }
    [ordered]@{ phase = $Phase; result = $result; startedUtc = $started.ToString('o'); finishedUtc = [DateTime]::UtcNow.ToString('o');
        source = $source; tools = $tools; fatal = $fatal; checks = @($checks.ToArray()) } |
        ConvertTo-Json -Depth 9 | Set-Content -LiteralPath (Join-Path $output 'results.json') -Encoding utf8
    $summary = @("## Bloom Next $Phase - $result", '', '| Check | Result | Exit | Passed / Failed / Skipped |', '| --- | --- | --- | --- |')
    foreach ($check in $checks) {
        $counts = if ($check.tests) { "$($check.tests.passed) / $($check.tests.failed) / $($check.tests.skipped)" } else { '-' }
        $summary += "| $($check.name) | $($check.result) | $($check.exitCode) | $counts |"
    }
    if ($fatal) { $summary += @('', "Failure: $fatal") }
    $summary += @('', 'Compilation and automated tests do not establish interactive Windows acceptance. No product executable was started by this script.')
    $summary | Set-Content -LiteralPath (Join-Path $output 'summary.md') -Encoding utf8
    if ($env:GITHUB_STEP_SUMMARY) { $summary | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Encoding utf8 }
    $env:TEMP = $previousTemp
    $env:TMP = $previousTmp
    Set-Location -LiteralPath $previousLocation.Path
}
