param(
    [ValidateSet('Check', 'Dev', 'Frontend')]
    [string]$Action = 'Check'
)

$ErrorActionPreference = 'Stop'
$previousPath = $env:PATH
$previousCargoHome = $env:CARGO_HOME
$previousRustupHome = $env:RUSTUP_HOME
$previousLocation = Get-Location

function Invoke-NextCommand {
    param([string]$Command, [string[]]$Arguments)
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Command failed with exit code $LASTEXITCODE."
    }
}

try {
    Set-Location -LiteralPath $PSScriptRoot
    $localToolsPath = Join-Path $PSScriptRoot '.next-tools.local.json'
    if (Test-Path -LiteralPath $localToolsPath) {
        $localTools = Get-Content -LiteralPath $localToolsPath -Raw | ConvertFrom-Json
        $bunDirectory = Split-Path -Parent (Join-Path $PSScriptRoot $localTools.bun)
        $env:PATH = $bunDirectory + ';' + $localTools.rustToolchainBin + ';' + $env:PATH
        $env:CARGO_HOME = $localTools.cargoHome
        $env:RUSTUP_HOME = $localTools.rustupHome
    }

    foreach ($name in @('bun', 'cargo', 'node')) {
        if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
            throw "Missing $name. Install the documented build tools or configure .next-tools.local.json."
        }
    }
    if (-not (Test-Path -LiteralPath 'node_modules')) {
        Invoke-NextCommand -Command 'bun' -Arguments @('install', '--frozen-lockfile', '--ignore-scripts', '--backend', 'copyfile')
    }
    if ($Action -eq 'Dev') {
        Write-Host 'Starting Bloom Next. Quit the stable dock from its tray first; Next refuses to take the desktop while it is running.'
        Invoke-NextCommand -Command 'bun' -Arguments @('run', 'tauri', 'dev')
    } else {
        Invoke-NextCommand -Command 'bun' -Arguments @('run', 'build')
        if ($Action -eq 'Check') {
            # The inherited combined suite shares a read-only window mock.
            # Isolate files so the same 71 assertions can run without global pollution.
            $frontendTests = @(Get-ChildItem -LiteralPath 'scripts' -Filter '*.test.ts')
            if ($frontendTests.Count -eq 0) { throw 'No frontend tests found.' }
            foreach ($testFile in $frontendTests) {
                Invoke-NextCommand -Command 'bun' -Arguments @('test', $testFile.FullName)
            }
            $toolingTests = @(Get-ChildItem -LiteralPath 'scripts' -Filter '*.test.mjs' | Select-Object -ExpandProperty FullName)
            Invoke-NextCommand -Command 'node' -Arguments (@('--test') + $toolingTests)
            Set-Location -LiteralPath (Join-Path $PSScriptRoot 'src-tauri')
            Invoke-NextCommand -Command 'cargo' -Arguments @('check', '--locked', '--offline')
            Invoke-NextCommand -Command 'cargo' -Arguments @('test', '--locked', '--offline')
            Invoke-NextCommand -Command 'cargo' -Arguments @('clippy', '--locked', '--offline', '--all-targets')
        }
    }
} finally {
    $env:PATH = $previousPath
    $env:CARGO_HOME = $previousCargoHome
    $env:RUSTUP_HOME = $previousRustupHome
    Set-Location -LiteralPath $previousLocation.Path
}
