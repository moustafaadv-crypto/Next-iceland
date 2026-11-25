# AGENTS.md

Windows-only Tauri v2 app: Rust backend + React 19/TypeScript frontend. Replaces the native Windows taskbar (dock) and adds a notch/island UI. Bun is the package manager. App CI runs on `windows-latest`; website and dependency audits run on Ubuntu.

Read `HANDOFF.md`, then inspect `git status` and relevant diffs before editing. The dirty working tree contains user-owned work; preserve unrelated changes.

The canonical repository is `https://github.com/Atomic-Spheres-US-EG/The-Iseland.git`, branch `main`. Keep `origin` pointed there; do not commit or push without the user's instruction.

## Commands

Run from the repo root unless noted. Bun 1.4.0, Rust stable.

- `bun install` — deps (CI uses `bun install --frozen-lockfile`; never create a root `package-lock.json`)
- `bun run tauri dev` — full dev loop. Vite is on strict port 1420; do not start `bun run dev` separately
- `bun run build` — `tsc && vite build`; this is the frontend typecheck. `strict` + `noUnusedLocals`/`noUnusedParameters` fail the build. There is no root lint script
- `bun test scripts/*.test.ts` and `node --test scripts/*.test.mjs` — frontend and tooling unit tests, run by quality CI
- `cargo check --locked`, `cargo clippy --locked --all-targets`, and `cargo test --locked` in `src-tauri` — quality CI's Rust gates
- `bun run bump <x.y.z>` — bumps `package.json`, `tauri.conf.json`, `Cargo.toml`, `Cargo.lock` together
- This fork currently distributes a manually built NSIS installer; `bun run release` is inherited from upstream and is not the Bloom Custom release path. Follow `RELEASE_CHECKLIST.md` before sharing an installer
- `website/` is a separate static site: use `npm ci` / `npm run dev` there. Quality CI builds and lints it

## File-Scoped Commands

| Task | Command |
|---|---|
| TypeScript test | `bun test scripts/<name>.test.ts` |
| Node tooling test | `node --test scripts/<name>.test.mjs` |
| Format check | `bun x oxfmt --check <path>` |

## Architecture

- Four webview windows, each a separate Vite/HTML entry: `main` = notch (`index.html` → `src/main.tsx` → `src/App.tsx`), `dock` (`dock.html` → `src/Dock.tsx`), `overlay` (`overlay.html` → `src/Overlay.tsx`), `settings` (`settings.html` → `src/Settings.tsx`). Adding or renaming a window means editing `src-tauri/tauri.conf.json`, `vite.config.ts` inputs, the HTML file, and the matching files in `src-tauri/capabilities/`
- Rust entrypoint is `src-tauri/src/main.rs`; `lib.rs` is an empty stub. Every `#[tauri::command]` must be registered in the `generate_handler!` list in `main.rs`
- `commands.rs` = IPC surface; `services.rs` = long-lived Win32 hooks/workers (keyboard hook, thumbnail capture, audio visualizer, AppBar registration); `utils.rs` = settings cache and file IO; `state.rs`/`types.rs` = shared statics/types
- Backend→frontend events use `app.emit`: `settings-changed`, `settings-external-changed`, `media-update`, `volume-change`, `brightness-change`, `dock-overlap`, `notch-overlap`, `windows-changed`, `update-available`, `auto-update-status`. Listen via `@tauri-apps/api/event`

## Settings

- Stored under Tauri's app config directory for `com.bloomcustom.desktop` as `settings.json`, separate from upstream Bloom. Settings are a flat object of `bloom-`-prefixed keys; all values are strings (`"true"`/`"false"` for booleans). `SETTINGS.md` documents every key
- UI write path: set `localStorage`, then `invoke("save_setting")` → backend caches it and emits `settings-changed`. External file edits are watched and emitted as `settings-external-changed`
- `src/hooks/useSettingsSync.ts` is the single sync hook for both events and normalizes string booleans/numbers
- The CSP in `tauri.conf.json` allow-lists required network origins; add new origins only after reviewing the data flow. New Tauri plugins also need narrowly scoped capabilities

## Gotchas

- The app hides the native Windows taskbar and registers AppBars while running. Any new exit/restart path must restore the taskbar and unregister AppBars, like the tray menu in `main.rs` does. A marker file restores it after a crash
- The `windows` crate is pinned to 0.61 with an explicit feature list in `Cargo.toml`; add features there when using new Win32 APIs
- This fork has a manual installer workflow. Verify the package identity, installer hash, signature status, and taskbar restoration before distributing a build

## Commit Attribution

AI commits MUST include `Co-Authored-By: (agent model name and attribution byline)`.
