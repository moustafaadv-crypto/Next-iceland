param([switch]$CheckOnly)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$target = 'x86_64-pc-windows-msvc'
$configPath = Join-Path $repoRoot 'src-tauri/tauri.conf.json'
$overlayPath = Join-Path $repoRoot 'src-tauri/tauri.installer.conf.json'
$config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
$overlay = Get-Content -LiteralPath $overlayPath -Raw | ConvertFrom-Json
$expectedName = "Bloom Next_$($config.version)_x64-setup.exe"
$bundleDirectory = Join-Path $repoRoot "src-tauri/target/$target/release/bundle/nsis"
$output = Join-Path $repoRoot 'logs/windows-ci/installer'
$previousLocation = Get-Location
$previousRustflags = $env:RUSTFLAGS
$started = [DateTime]::UtcNow
$fatal = $null

function Assert-CleanSource([string]$Checkpoint) {
    & node (Join-Path $repoRoot 'scripts/installer-source-integrity.mjs') $Checkpoint --check
    if ($LASTEXITCODE -ne 0) { throw 'Installer requires a clean committed checkout; inspect source-integrity reports; never stage or discard user work here.' }
}

function Get-InputHashes {
    $hashes = [ordered]@{}
    foreach ($file in @('package.json', 'bun.lock', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock',
        'src-tauri/tauri.conf.json', 'src-tauri/tauri.installer.conf.json', 'src-tauri/windows/next-installer-hooks.nsh')) {
        $hashes[$file] = (Get-FileHash -LiteralPath (Join-Path $repoRoot $file) -Algorithm SHA256).Hash
    }
    return $hashes
}

function Assert-PeMachine([string]$Path, [int]$Machine) {
    $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($Path))
    try {
        if ($reader.ReadUInt16() -ne 0x5a4d) { throw 'Not a Windows PE executable.' }
        $reader.BaseStream.Position = 0x3c
        $reader.BaseStream.Position = $reader.ReadInt32()
        if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne $Machine) { throw 'Unexpected PE architecture.' }
    } finally { $reader.Dispose() }
}

# CheckOnly is read-only: no build, installer, application or runtime is executed.
Set-Location -LiteralPath $repoRoot
try {
    & node --test scripts/windows-installer.test.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Installer configuration safety checks failed.' }
    if ($CheckOnly) {
        [ordered]@{ product = $config.productName; identifier = $config.identifier; version = $config.version;
            executable = "$($overlay.mainBinaryName).exe"; expectedInstaller = $expectedName;
            outputDirectory = $bundleDirectory; installDirectory = '%LOCALAPPDATA%\Bloom Next';
            installMode = $overlay.bundle.windows.nsis.installMode; webview2 = $overlay.bundle.windows.webviewInstallMode;
            crt = '+crt-static requested; all shipped PE imports audited before upload';
            runtimeContract = 'Windows 10/11 desktop; Windows UCRT allowed, external MSVC/unknown imports blocked';
            installerExecuted = $false } | ConvertTo-Json -Depth 5
        return
    }
    # Building an installer is authorized on the disposable hosted CI runner only.
    if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
        $env:GITHUB_REPOSITORY -cne 'moustafaadv-crypto/Next-iceland' -or
        $env:GITHUB_REF -cnotin @('refs/heads/ci/windows-foundation', 'refs/heads/investigation/p0-recovery', 'refs/heads/investigation/p0b-bounded-diagnostics') -or
        $env:BLOOM_VALIDATION_RESULT -ne 'success' -or $env:RUNNER_ARCH -ne 'X64' -or
        $env:OS -ne 'Windows_NT' -or ![Environment]::Is64BitProcess) {
        throw 'Use the approved GitHub-hosted Windows x64 branch workflow after validation succeeds.'
    }
    foreach ($name in @('TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD',
        'TAURI_SIGNING_WINDOWS_CERTIFICATE', 'TAURI_SIGNING_WINDOWS_CERTIFICATE_PASSWORD',
        'CARGO_ENCODED_RUSTFLAGS', 'CARGO_TARGET_DIR', 'CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS')) {
        if ([Environment]::GetEnvironmentVariable($name)) { throw "Unexpected build/signing override: $name" }
    }
    Assert-CleanSource 'before-tauri'
    $commit = (git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $commit -cne $env:GITHUB_SHA) { throw 'Checkout must match the exact workflow source commit.' }
    if (Test-Path -LiteralPath $output) { throw 'Use a fresh installer output directory.' }
    if (@(Get-ChildItem -LiteralPath $bundleDirectory -Filter '*.exe' -ErrorAction SilentlyContinue).Count) {
        throw 'Stale installer output found; refusing to upload a previous build.'
    }
    New-Item -ItemType Directory -Path $output | Out-Null
    $hashes = Get-InputHashes
    $tools = [ordered]@{ bun = (& bun --version | Out-String).Trim(); node = (& node --version | Out-String).Trim();
        rustc = (& rustc -vV | Out-String).Trim(); cargo = (& cargo --version | Out-String).Trim();
        tauri = (& bun run tauri --version | Out-String).Trim(); imageOS = $env:ImageOS; imageVersion = $env:ImageVersion }
    if ($tools.bun -ne $env:BLOOM_BUN_VERSION -or $tools.node.TrimStart('v') -ne $env:BLOOM_NODE_VERSION -or
        ((& rustc --version) -split ' ')[1] -ne $env:BLOOM_RUST_VERSION -or $tools.rustc -notmatch "host: $target") {
        throw 'Unexpected toolchain version or Rust host.'
    }
    if ($tools.tauri -notmatch 'tauri-cli 2\.11\.5(?:\s|$)') { throw 'Payload representation rule requires the reviewed Tauri CLI 2.11.5.' }
    $vswhere = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio/Installer/vswhere.exe'
    $vsPath = (& $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or !$vsPath) { throw 'MSVC build tools are required.' }
    $tools.msvc = (Get-Content -LiteralPath (Join-Path $vsPath 'VC/Auxiliary/Build/Microsoft.VCToolsVersion.default.txt') -Raw).Trim()
    $dumpbin = Join-Path $vsPath "VC/Tools/MSVC/$($tools.msvc)/bin/Hostx64/x64/dumpbin.exe"
    if (!(Test-Path -LiteralPath $dumpbin)) { throw 'dumpbin is required to audit runtime imports.' }
    $sevenZip = Join-Path $env:ProgramFiles '7-Zip/7z.exe'
    if (!(Test-Path -LiteralPath $sevenZip)) { throw 'Hosted runner 7-Zip is required for static NSIS payload inspection.' }
    $tools.sevenZip = [Diagnostics.FileVersionInfo]::GetVersionInfo($sevenZip).FileVersion

    # Rust's supported MSVC static CRT option; no runtime installer is run.
    $env:RUSTFLAGS = '-C target-feature=+crt-static'
    & bun run tauri build --config src-tauri/tauri.installer.conf.json --target $target --bundles nsis -- --locked 2>&1 |
        Tee-Object -FilePath (Join-Path $output 'tauri-build.log') | Out-Host
    $buildExitCode = $LASTEXITCODE
    # Capture paths even if Tauri fails; do not lose its exit code to diagnostics.
    Assert-CleanSource 'after-tauri-nsis'
    if ($buildExitCode -ne 0) { throw 'Tauri NSIS build failed.' }
    $after = Get-InputHashes
    foreach ($file in $hashes.Keys) { if ($hashes[$file] -ne $after[$file]) { throw "Build input changed: $file" } }
    $installers = @(Get-ChildItem -LiteralPath $bundleDirectory -Filter '*.exe' -File)
    if ($installers.Count -ne 1 -or $installers[0].Name -cne $expectedName) { throw 'Unexpected installer name or output count.' }
    $exe = Join-Path $repoRoot "src-tauri/target/$target/release/bloom-next.exe"
    Assert-PeMachine $exe 0x8664
    # NSIS uses a 32-bit installer stub carrying the native x64 app payload.
    Assert-PeMachine $installers[0].FullName 0x14c
    $imports = & $dumpbin /nologo /imports $exe 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) { throw 'Cannot audit executable imports.' }
    $imports | Set-Content -LiteralPath (Join-Path $output 'pe-imports.log') -Encoding utf8
    # Static archive extraction only: never launch Setup, its bootstrapper or DLLs.
    # Audit the setup stub AND every extracted PE (app, NSIS plugins, bootstrapper,
    # uninstaller/additional DLLs if present), not only bloom-next.exe's imports.
    $extracted = Join-Path $output 'extracted-nsis'
    New-Item -ItemType Directory -Path $extracted | Out-Null
    $instructionPath = Join-Path $repoRoot "src-tauri/target/$target/release/nsis/x64/installer.nsi"
    $instructions = [ordered]@{ path = $instructionPath; available = (Test-Path -LiteralPath $instructionPath); sha256 = $null; selectedLines = @() }
    if ($instructions.available) {
        $instructions.sha256 = (Get-FileHash -LiteralPath $instructionPath -Algorithm SHA256).Hash
        $instructions.selectedLines = @(Select-String -LiteralPath $instructionPath -Pattern '^!define (MAINBINARYNAME|MAINBINARYSRCPATH|VERSION|VERSIONWITHBUILD|ARCH|OUTFILE) ', '^\s*File .*MAINBINARYSRCPATH' | ForEach-Object Line)
    }
    $extractionPath = Join-Path $output 'nsis-extraction.json'
    $extraction = [ordered]@{ tool = $sevenZip; version = $tools.sevenZip;
        toolSHA256 = (Get-FileHash -LiteralPath $sevenZip -Algorithm SHA256).Hash;
        arguments = @('x', '-y', "-o$extracted", $installers[0].FullName); outputDirectory = $extracted;
        exitCode = $null; setupSHA256 = (Get-FileHash -LiteralPath $installers[0].FullName -Algorithm SHA256).Hash;
        expectedReleaseSHA256 = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash;
        instructions = $instructions; installerExecuted = $false }
    $extraction | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $extractionPath -Encoding utf8
    & $sevenZip x -y "-o$extracted" $installers[0].FullName 2>&1 |
        Tee-Object -FilePath (Join-Path $output 'nsis-extraction.log') | Out-Host
    $extraction.exitCode = $LASTEXITCODE
    $extraction | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $extractionPath -Encoding utf8
    $runtimeReportPath = Join-Path $output 'runtime-audit.json'
    # Always retain the inventory/identity condition, including partial extraction failures.
    & node (Join-Path $repoRoot 'scripts/windows-runtime-audit.mjs') --bundle $runtimeReportPath $exe $installers[0].FullName $extracted $extractionPath
    $auditExitCode = $LASTEXITCODE
    if ($extraction.exitCode -ne 0) { throw 'Cannot statically extract the complete NSIS payload; distribution blocked.' }
    if ($auditExitCode -ne 0) { throw 'Runtime import or payload identity audit failed; inspect runtime-audit.json.' }
    $runtimeReport = Get-Content -LiteralPath $runtimeReportPath -Raw | ConvertFrom-Json
    if (!$runtimeReport.accepted) { throw 'Runtime import audit did not approve distribution.' }
    $payload = $runtimeReport.payloadIdentity.selectedPath
    $payloadSHA = (Get-FileHash -LiteralPath $payload -Algorithm SHA256).Hash
    $releaseSHA = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
    $setupSHA = (Get-FileHash -LiteralPath $installers[0].FullName -Algorithm SHA256).Hash
    if ($payloadSHA -ne $runtimeReport.payloadIdentity.expectedNsisSHA256 -or
        $releaseSHA -ne $runtimeReport.payloadIdentity.expectedRelease.sha256 -or $setupSHA -ne $extraction.setupSHA256) {
        throw 'Audited payload/release/setup bytes changed; distribution blocked.'
    }
    $dlls = @($runtimeReport.binaries[0].imports | ForEach-Object name | Sort-Object -Unique)
    foreach ($file in @($exe, $payload, $installers[0].FullName)) {
        if ((Get-AuthenticodeSignature -LiteralPath $file).Status.ToString() -ne 'NotSigned') { throw 'Expected unsigned test binaries.' }
    }
    $package = Join-Path $output 'package'
    New-Item -ItemType Directory -Path $package | Out-Null
    Copy-Item -LiteralPath $installers[0].FullName -Destination $package
    Copy-Item -LiteralPath (Join-Path $repoRoot 'LICENSE') -Destination $package
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'INSTALLER_README_AR.md') -Destination $package
    $files = @(Get-ChildItem -LiteralPath $package -File | Sort-Object Name | ForEach-Object {
        [ordered]@{ name = $_.Name; bytes = $_.Length; sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash }
    })
    if (@($files | Where-Object { $_.name -ceq $expectedName -and $_.sha256 -eq $setupSHA }).Count -ne 1) {
        throw 'Packaged Setup does not match the statically inspected archive.'
    }
    [ordered]@{ formatVersion = 1; product = $config.productName; identifier = $config.identifier; version = $config.version;
        sourceCommit = $commit; sourceClean = $true; repository = $env:GITHUB_REPOSITORY; ref = $env:GITHUB_REF;
        runId = $env:GITHUB_RUN_ID; runAttempt = $env:GITHUB_RUN_ATTEMPT;
        runUrl = "https://github.com/$($env:GITHUB_REPOSITORY)/actions/runs/$($env:GITHUB_RUN_ID)";
        builtUtc = [DateTime]::UtcNow.ToString('o'); target = $target; profile = 'release'; bundle = 'nsis';
        tools = $tools; inputSHA256 = $hashes; validationJobResult = $env:BLOOM_VALIDATION_RESULT;
        executableSHA256 = $payloadSHA;
        releaseExecutableSHA256 = $releaseSHA; importedDLLs = $dlls;
        crt = 'crt-static requested; Windows UCRT/system imports accepted; external MSVC and unknown PE imports blocked';
        runtimeAudit = $runtimeReport;
        webview2 = 'embedded bootstrapper; downloads Evergreen Runtime if absent; network required';
        installMode = 'currentUser'; installDirectory = '%LOCALAPPDATA%\Bloom Next'; autostartDefault = $false;
        launchAfterInstallDefault = $false; silentLaunchFlag = 'rejected'; signed = $false; interactiveQA = 'NOT VERIFIED';
        files = $files } | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $package 'manifest.json') -Encoding utf8
    Get-ChildItem -LiteralPath $package -File | Sort-Object Name | ForEach-Object {
        '{0}  {1}' -f (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash, $_.Name
    } | Set-Content -LiteralPath (Join-Path $package 'SHA256SUMS.txt') -Encoding ascii
} catch {
    $fatal = $_.Exception.Message
    throw
} finally {
    if (!$CheckOnly -and (Test-Path -LiteralPath $output)) {
        [ordered]@{ result = $(if ($fatal) { 'FAIL' } else { 'PASS' }); fatal = $fatal;
            startedUtc = $started.ToString('o'); finishedUtc = [DateTime]::UtcNow.ToString('o');
            expectedInstaller = $expectedName; installerExecuted = $false } |
            ConvertTo-Json | Set-Content -LiteralPath (Join-Path $output 'results.json') -Encoding utf8
        $summary = @("## Bloom Next NSIS - $(if ($fatal) { 'FAIL' } else { 'PASS' })", '',
            "Expected installer: $expectedName", 'No installer, application or runtime was executed. Interactive QA: NOT VERIFIED.')
        if ($fatal) { $summary += "Failure: $fatal" }
        $summary | Set-Content -LiteralPath (Join-Path $output 'summary.md') -Encoding utf8
        if ($env:GITHUB_STEP_SUMMARY) { $summary | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Encoding utf8 }
    }
    $env:RUSTFLAGS = $previousRustflags
    Set-Location -LiteralPath $previousLocation.Path
}
