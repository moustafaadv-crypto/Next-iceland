# AGENTS.md

Bloom Next development channel. Windows-only Tauri v2 app: Rust backend + React 19/TypeScript frontend. Replaces the native Windows taskbar (dock) and adds a notch/island UI. Bun is the package manager. App CI runs on `windows-latest`; website and dependency audits run on Ubuntu.

Read `HANDOFF.md`, then inspect `git status` and relevant diffs before editing. The dirty working tree contains user-owned work; preserve unrelated changes.

The source upstream is `https://github.com/Atomic-Spheres-US-EG/The-Iseland.git` (`origin`, baseline `main`). Bloom Next's publication repository is `https://github.com/moustafaadv-crypto/Next-iceland.git` (`next-publish`, publication branch `main`). Work locally on `next`; keep origin as the source reference and use an explicit destination/refspec for Next pushes. Do not commit or push without the user's instruction.

## Commands

Run from the repo root unless noted. Bun 1.4.0, Rust stable.

- `bun install` — deps (CI uses `bun install --frozen-lockfile`; never create a root `package-lock.json`)
- `bun run tauri dev` — full dev loop. Vite is on strict port 1430 (remote HMR 1431); do not start `bun run dev` separately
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

- Stored under Tauri's app config directory for `com.bloomcustom.next` as `settings.json`, separate from upstream Bloom. Settings are a flat object of `bloom-`-prefixed keys; all values are strings (`"true"`/`"false"` for booleans). `SETTINGS.md` documents every key
- UI write path: set `localStorage`, then `invoke("save_setting")` → backend caches it and emits `settings-changed`. External file edits are watched and emitted as `settings-external-changed`
- `src/hooks/useSettingsSync.ts` is the single sync hook for both events and normalizes string booleans/numbers
- The CSP in `tauri.conf.json` allow-lists required network origins; add new origins only after reviewing the data flow. New Tauri plugins also need narrowly scoped capabilities

## Gotchas

- The app hides the native Windows taskbar and registers AppBars while running. Any new exit/restart path must restore the taskbar and unregister AppBars, like the tray menu in `main.rs` does. A marker file restores it after a crash
- The `windows` crate is pinned to 0.61 with an explicit feature list in `Cargo.toml`; add features there when using new Win32 APIs
- This fork has a manual installer workflow. Verify the package identity, installer hash, signature status, and taskbar restoration before distributing a build

## Commit Attribution

AI commits MUST include `Co-Authored-By: (agent model name and attribution byline)`.

## Next isolation rules

- This is an independent local clone, not the stable checkout. Do not edit ../bloom-publish, outputs/, or history/.
- Read NEXT_BASELINE.json and README_NEXT_AR.md before changing identity or startup. The inherited README_CUSTOM_AR.md and release docs describe the stable channel, not a Next release workflow.
- Product Bloom Next, app identifier com.bloomcustom.next, executable bloom-next.exe. Rust package/library names remain inherited to preserve lockfile and crate contracts; do not normalize versions casually.
- runtime_identity.rs owns Next names and claims the legacy BloomSingleInstance mutex only as a shared desktop ownership gate. Never remove that gate just to run two docks together. Settings IPC events remain Next-specific.
- Keep first-run autostart off, updater endpoints empty, updater active false, and bundle active false. Do not create an installer or re-enable publishing without the user's explicit request.
- Do not start the GUI or perform RAM measurements over the user's running stable dock. Builds and hidden isolated tests are permitted; manual shell ownership/restart/crash tests need a controlled run.
- No new product features in the initial isolation milestone. Launcher is the next feature, clipboard follows.
- UX Concept Lab A/B/C/D V02/D V03 remain browser experiments. V03 preserves the original Notch and uses an independent simulated palette. Publication does not integrate a production design.
- Pre-existing unwired launcher source remains work in progress. Do not claim native integration is complete. Keep machine-local tools/configuration, dependencies, targets, logs, sibling checkouts and real app data out of publication.
