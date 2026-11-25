---
name: bloom-custom-quality
description: Review and improve security, runtime performance, and release quality for this Bloom Custom Windows Tauri fork.
---

# Bloom Custom quality

Use this skill for security reviews, performance investigations, CI changes, or installer releases in this repository. Read `AGENTS.md`, `SECURITY.md`, and the affected source before changing behavior. Treat inherited upstream release and updater instructions as historical unless the current custom configuration enables them.

## Security

- Map each webview label in `src-tauri/tauri.conf.json` and `src-tauri/capabilities/` to the Tauri APIs it actually uses. Use Tauri 2's current documentation to verify permissions and scopes.
- Review both plugin permissions and application commands registered in `src-tauri/src/main.rs`. For a sensitive command, inspect the Rust implementation and its caller; a capability change alone is not evidence that an application command is restricted.
- Pay particular attention to file previews and imports, app launching, settings changes, Bluetooth/Wi-Fi controls, and updater code. Trace user-controlled input to the OS operation and record existing checks before proposing a fix.
- Keep `SECURITY.md` pointed at this fork. Avoid placing exploit details in public issues.
- Check `bun.lock`, `website/package-lock.json`, and `src-tauri/Cargo.lock` with the audit commands in `RELEASE_CHECKLIST.md`. Triage reachability and version applicability before changing dependencies.

## Performance

- Establish a Windows baseline for idle CPU, private memory, startup time, and the interaction being optimized. Record app version, commit, display arrangement, and settings.
- Profile React commits in the affected webview and Rust/Win32 workers when applicable. Timers and large bundles are investigation targets, not proof of a bottleneck.
- Make one targeted change at a time and compare the same scenario against the baseline. Check multi-display behavior and taskbar restoration after changes to window lifecycle code.

## Verification and release

- Run `bun run build`, `bun test scripts/*.test.ts`, `node --test scripts/*.test.mjs`, and the applicable Rust commands from `AGENTS.md`. Run `npm run build` and `npm run lint` in `website/` when it changes.
- The `Quality checks` and `Dependency audit` GitHub workflows cover the same gates on PRs and scheduled dependency checks. Do not claim local verification for a tool unavailable on the current host.
- Follow `RELEASE_CHECKLIST.md` for the manually built NSIS installer. Record the hash and signature status; do not use upstream auto-update or release assumptions for Bloom Custom.
