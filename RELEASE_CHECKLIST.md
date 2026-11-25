# Bloom Custom release checklist

Bloom Custom currently distributes a manually built Windows NSIS installer. The upstream auto-updater is disabled in `src-tauri/tauri.conf.json`, and the inherited `bun run release` command is not the release path for this fork.

## Before building

- [ ] Confirm the intended Bloom Custom version in `src-tauri/tauri.conf.json` and record the commit being built.
- [ ] Confirm the `Quality checks` workflow passes for that commit: frontend build and tests, Rust check, Clippy and tests, website build and lint.
- [ ] Review dependency changes and run `bun audit`, `npm audit` in `website/`, and `cargo audit` in `src-tauri/` using current advisory data. Record and triage findings rather than silently ignoring them.
- [ ] Run the app on Windows and verify the notch, dock, overlays, settings import/export, and every display arrangement affected by this release.
- [ ] Quit from the tray and force-close once during a test session; confirm the native Windows taskbar is restored on the next launch.

## Build and verify

- [ ] Run the manual `Build Bloom Custom installer` workflow on the reviewed commit, or run `build-windows.ps1` in a Windows Developer PowerShell.
- [ ] Confirm the produced file is the expected NSIS installer for `com.bloomcustom.desktop`, and record its SHA-256 hash.
- [ ] Check the Authenticode signature status. If distributing publicly, sign the app and installer with a trusted certificate before release; an unsigned installer may be blocked by Windows Smart App Control.
- [ ] Install on a clean Windows test machine, launch it, check the displayed version, and confirm tray Quit restores the taskbar.
- [ ] Test a machine with multiple displays, including disconnecting and reconnecting a display while Bloom Custom is running.

## After sharing

- [ ] Publish the exact version, commit, SHA-256 hash, signature status, and known limitations beside the installer.
- [ ] Keep the previous known-good installer available for rollback and update `README_CUSTOM_AR.md` with the verified result.
- [ ] If a security issue is found, use the private process in `SECURITY.md`; do not post exploit details in a public issue.
