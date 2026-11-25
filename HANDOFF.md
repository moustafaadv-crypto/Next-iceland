# Bloom Custom — AI Handoff

## Read First
- Follow `AGENTS.md`; it contains commands, architectural constraints, and safety rules.
- Run `git status --short --branch` and inspect diffs for files you will touch.
- Preserve all pre-existing changes. Never reset, discard, or overwrite unrelated work.
- Implement only the user's current request; do not commit, push, release, or modify deliverables without explicit instruction.

## Current Task
- No implementation task is recorded here. The user's latest instruction is the source of truth.
- Update this file only when durable architecture, workflow, or handoff state changes.

## Project Snapshot
- Product: **Bloom Custom**, a Windows-only Tauri v2 desktop app that replaces the Windows taskbar with a dock and adds notch/island and overlay UI.
- Stack: React 19 + TypeScript + Vite frontend; Rust + Win32 APIs backend; Bun at the repository root.
- Repository: `https://github.com/Atomic-Spheres-US-EG/The-Iseland.git`, branch `main`; this is the canonical `origin` selected by the user on 2026-11-25.
- Migration on 2026-11-25: local and destination `main` shared base `fb8ed03`. The user authorized pushing the current local work to the new repository. Always confirm the live `HEAD` and working-tree status.
- App identity: `Bloom Custom`, `com.bloomcustom.desktop`.
- Current custom package version: `3.10.1-custom.8` in `src-tauri/tauri.conf.json`.
- Root `package.json` and `src-tauri/Cargo.toml` remain at upstream version `3.10.1`; do not normalize versions casually.

## Source Map
| Area | Primary files |
|---|---|
| Notch/island | `src/App.tsx`, `src/App.css`, `src/main.tsx` |
| Dock/taskbar | `src/Dock.tsx`, `src/Dock.css`, `src/dockApps.ts`, `src/dockGeometry.ts`, `src/dockExtras.ts` |
| Overlays | `src/Overlay.tsx`, `src/Overlay.css` |
| Settings window | `src/Settings.tsx`, `src/Settings.css`, `src/settings/` |
| Settings sync/schema | `src/settings/useSettings.ts`, `src/hooks/useSettingsSync.ts`, `SETTINGS.md` |
| Device UI | `src/components/`, `src/devices/`, `src/hooks/useConnectedDevices.ts` |
| Tauri/Win32 backend | `src-tauri/src/main.rs`, `commands.rs`, `services.rs`, `multi_monitor.rs` |
| Battery/Bluetooth/Wi-Fi/USB | matching modules under `src-tauri/src/` plus frontend panels/hooks |
| Windows/capabilities | `src-tauri/tauri.conf.json`, `src-tauri/capabilities/`, `vite.config.ts` |
| Installer/release | `build-windows.ps1`, `.github/workflows/build-custom-installer.yml`, `RELEASE_CHECKLIST.md` |
| Separate website | `website/` (npm, its own lockfile and lint/build setup) |

## Runtime Contracts
- Four webviews: `main` (notch), `dock`, `overlay`, and `settings`; each has an HTML/Vite entry and Tauri capability scope.
- Every new `#[tauri::command]` must be registered in `generate_handler!` in `src-tauri/src/main.rs`.
- Settings are string values stored in `settings.json` under Tauri's config directory for `com.bloomcustom.desktop`; see `SETTINGS.md` before adding or renaming a key.
- Frontend setting writes go through `localStorage` plus `invoke("save_setting")`; synchronization uses Tauri events.
- Exit/restart/crash paths must restore the native taskbar and unregister AppBars.
- New network origins require CSP review; new plugins/commands require narrowly scoped Tauri capabilities.

## Validation
| Change | Minimum relevant checks |
|---|---|
| React/TypeScript | `bun run build` and the matching `bun test scripts/<name>.test.ts` when present |
| Node tooling | `node --test scripts/<name>.test.mjs` |
| Rust/Win32 | from `src-tauri`: `cargo check --locked`, targeted tests, then `cargo clippy --locked --all-targets` |
| Website | from `website`: `npm run build` and `npm run lint` |
| Installer/release | Follow `RELEASE_CHECKLIST.md`; verify identity, version, hash, signature state, and taskbar restoration |

## Completion Handoff
- State the user-visible outcome first.
- List files changed and why.
- Record commands/tests run and their results.
- Call out skipped validation, manual Windows checks, and remaining risks.
- If work remains, give the next model one concrete next action and the exact files involved.
