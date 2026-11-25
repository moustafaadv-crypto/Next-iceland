$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

foreach ($tool in @('bun', 'cargo')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "Missing $tool. See README_CUSTOM_AR.md for the Windows build requirements."
    }
}

$linker = Get-Command link.exe -ErrorAction SilentlyContinue
if (-not $linker) {
    throw 'Visual Studio C++ Build Tools are missing. Open a Developer PowerShell for VS 2022 or install Desktop development with C++.'
}

& bun install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { throw 'bun install failed' }
& bun run tauri -- build --bundles nsis
if ($LASTEXITCODE -ne 0) { throw 'Tauri build failed' }

Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'src-tauri\target\release\bundle\nsis') -Filter '*.exe' |
    Select-Object -ExpandProperty FullName
