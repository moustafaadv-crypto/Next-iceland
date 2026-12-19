# AGENTS.md

## Resource-efficient development policy

- Default to the smallest sufficient verification scope. Read only relevant documentation and source; start with the current HANDOFF summary and consult historical sections only when needed.
- Do not repeat completed audits, repository-wide inventories, full hash comparisons or historical analysis without a concrete reason, such as relevant drift or a new failure.
- Prefer targeted edits and regression tests. Reserve comprehensive validation for significant architectural changes, release preparation, high-risk changes or explicit requests.
- For frontend-only changes, skip Cargo/Rust and installer builds unless affected dependencies or contracts justify them. Preserve mandatory CI/release gates.
- For visual changes, capture representative affected surfaces and states. Generate full review packages, ZIPs, large reports or duplicate evidence only when requested.
- Reuse existing build caches, fixtures and tooling when safe and applicable. Use parallel agents only when explicitly requested or permitted and clearly beneficial.
- Keep final responses concise: changes made, tests executed, remaining issues and decisions requiring user input.
- Maintain a concise current-state/active-milestone HANDOFF summary; link existing evidence instead of duplicating lengthy historical reports.
- Preserve source safety, privacy, user modifications, existing functionality and established approval rules. Never weaken tests, security checks or release requirements to save resources.
- If an instruction mandates unnecessary repeated work, identify the conflict and propose a proportionate revision; do not silently bypass safety or approval requirements. The scoped continuity/design checks below replace unconditional repetition for routine tasks.

## Canonical continuity and design system V2.3

- Canonical development source is `E:\Mine\Work\Projects\Next Project\bloom-next`. `E:\Mine\Work\Projects\Custom Island\bloom-next` is a read-only historical reference. Never replace a complete tree with another or edit Bloom Custom/user data/runtime processes as a reconciliation shortcut.
- Start new development sessions with the lightweight `node scripts/project-continuity.mjs --expected-head=<reviewed-sha>` check and inspect relevant outstanding changes; do not repeat completed checks within an unchanged session. A matching HEAD alone does not prove uncommitted source continuity. Review relevant diffs; use affected-file snapshots and drift analysis when reconciliation, risk or explicit instructions require them, without repeating full-tree inventories.
- Consult relevant sections of `BLOOM_NEXT_DESIGN_SYSTEM.md` for UI/design changes. `theme.ts` is the single theme authority; `src/design-system/foundation.css` owns semantic values and scoped control rules; `controls.tsx` owns BloomSwitch/BloomButton/BloomNotice; `tokens.css` provides V2.2 compatibility aliases only. Reuse the shared API for new Settings code and justify variants instead of parallel implementations.
- Settings V2.3 Solid is the Product Owner-approved visual direction. Preserve Solid in production; native Windows acceptance remains separate. Translucent/Solid comparison attributes are isolated fixture inputs, never persisted preferences. No global foundation rollout: protect Notch/Dock/Overlay/Launcher/Clipboard-window geometry, interactions, M6.1 privacy and M6.2 access. Existing Smart Workspace concepts remain synthetic, not production approval.
- Preserve all eight Settings categories and 87 inventory entries. Verify affected categories, bindings and relevant states (English/LTR copy, Arabic content/search, consent/status/pending/error/focus, reduced motion, forced colors, theme switching and computed composite contrast); expand coverage when shared changes create broader risk or release gates require it. Preserve save lifecycle, defaults, unknown keys, native IPC and independent Dock pin order. Browser evidence never substitutes for native Windows acceptance.
- Use fresh external review outputs or canonical logs with explicit overrides. Never overwrite historical source evidence during a build. Preserve source manifests, review entry/source overrides, scoped component contracts and the existing Phase01/02 suites. No automatic stage/commit/push, dependency install or installer execution.

Bloom Next development channel. Windows-only Tauri v2 app: Rust backend + React 19/TypeScript frontend. Replaces the native Windows taskbar (dock) and adds a notch/island UI. Bun is the package manager. App CI runs on `windows-latest`; website and dependency audits run on Ubuntu.

Read `HANDOFF.md`, then inspect `git status` and relevant diffs before editing. The dirty working tree contains user-owned work; preserve unrelated changes.

The source upstream is `https://github.com/Atomic-Spheres-US-EG/The-Iseland.git` (`origin`, baseline `main`). Bloom Next's publication repository is `https://github.com/moustafaadv-crypto/Next-iceland.git` (`next-publish`). Current installer development branch is `ci/windows-foundation`; keep origin as the source reference and use an explicit destination/refspec for Next pushes. Do not commit or push without the user's instruction.

## Commands

Run from the repo root unless noted. Bun 1.4.0, Rust stable.

- `bun install` — deps (CI uses `bun install --frozen-lockfile`; never create a root `package-lock.json`)
- `bun run tauri dev` — full dev loop. Vite is on strict port 1430 (remote HMR 1431); do not start `bun run dev` separately
- `bun run build` — `node ./node_modules/typescript/bin/tsc && vite build`; this is the frontend typecheck. `strict` + `noUnusedLocals`/`noUnusedParameters` fail the build. There is no root lint script
- The build now invokes `node ./node_modules/typescript/bin/tsc` explicitly before Vite. Controlled CI installs from the frozen lockfile without restoring Bun dependency caches; keep the BUN_TMPDIR fix. `scripts/frontend-build-info.mjs` records compiler/type-resolution hashes and checks compile-only contracts before CI builds. Never weaken strict/noImplicitAny or patch node_modules to hide CI discrepancies; see TYPESCRIPT_CI_FIX_AR.md for evidence and unresolved runner/cache attribution.
- `bun test scripts/*.test.ts` and `node --test scripts/*.test.mjs` — frontend and tooling unit tests, run by quality CI
- `cargo check --locked`, `cargo clippy --locked --all-targets`, and `cargo test --locked` in `src-tauri` — quality CI's Rust gates
- `bun run bump <x.y.z>` — bumps `package.json`, `tauri.conf.json`, `Cargo.toml`, `Cargo.lock` together
- Next's unsigned NSIS test installer is built only by the controlled GitHub workflow; see `WINDOWS_INSTALLER_CI_AR.md`. Local `build-windows.ps1` and `bun run release` remain blocked; inherited Custom release docs are not the Next distribution policy
- `website/` is a separate static site: use `npm ci` / `npm run dev` there. Quality CI builds and lints it

## File-Scoped Commands

| Task | Command |
|---|---|
| TypeScript test | `bun test scripts/<name>.test.ts` |
| Node tooling test | `node --test scripts/<name>.test.mjs` |
| Format check | `bun x oxfmt --check <path>` |

## Architecture

- Four existing webview entries: `main` = notch (`index.html` → `src/main.tsx` → `src/App.tsx`), `dock` (`dock.html` → `src/Dock.tsx`), `overlay` (`overlay.html` → `src/Overlay.tsx`), `settings` (`settings.html` → `src/Settings.tsx`). M2 adds one separate lazy `launcher` shell (`launcher.html` → `src/launcher-shell/main.tsx`), destroyed on dismissal. Adding or renaming a window means editing `src-tauri/tauri.conf.json`, `vite.config.ts` inputs, the HTML file, and the matching files in `src-tauri/capabilities/`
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
- Next's installer has separate identity, per-user directory and shortcuts. Verify commit, hashes and unsigned status; taskbar restoration and upgrade/uninstall acceptance require later controlled manual testing

## Commit Attribution

AI commits MUST include `Co-Authored-By: (agent model name and attribution byline)`.

## Next isolation rules

- M6.2 explicitly authorizes Option A only: primary `main` Notch Command Center adds the existing-styled 32px circular Clipboard action (14px icon) between Notifications and Settings. Keep 375×230 reference geometry, resting/dynamic widths, hover/expansion, all other controls and secondary Notches unchanged. `clipboard_open` may be called by `main` and `settings` only, using the same serialized lazy panel path; no Notch history/status/configure/copy access or new shortcut. Keep PANEL serialization shared with ready/close, and never change monitoring or Clipboard renderer state on open/focus. Native Windows/final visual acceptance remains separate; isolated browser fixtures must never access host clipboard, settings or desktop ownership.

- M6/M6.1 Clipboard lives in clipboard.rs/clipboard_native.rs/clipboard_service.rs and src/clipboard-shell. Monitoring defaults OFF. M6.1 explicitly permits remembering consent/state through the existing Settings store's two string-boolean keys only; resume at startup requires both remember-monitoring and monitoring-enabled to equal "true". Never persist/import clipboard content or enable from a frontend mirror. History stays in Rust memory (100 items / 1 MiB, 32 KiB per item, one deletion-token-qualified six-second undo). Clear History preserves monitoring; separately confirmed Clear & Stop, manual disable and shutdown erase history/undo and stop/join the Windows worker. Pin order is newest explicit pin first; unpin restores copy-recency order. Clipboard alone may read history/copy by opaque id; Settings owns monitoring/consent and receives metadata. Launcher exposes one generation-qualified destination command, never history/configure/copy access; reuse the existing M2 dismissal and M4 reservation gate without changing normal blur/Escape or hotkey behavior. Theme IPC projects only existing theme keys. Events contain metadata only. No content logs/network/disk, automatic sensitive-content detection claims, second global shortcut, or Notch integration. Alt+Tab remains normal; never force always-on-top or dismiss Clipboard on blur. Tests must not read/write the host clipboard or create native Clipboard windows. See M6_1_CLIPBOARD_REFINEMENT_AR.md and the historical V1 report for verification limits.

- Controlled Windows CI lives in .github/workflows/bloom-next-windows-ci.yml, .github/ci/windows-ci.ps1 (validation) and .github/ci/windows-installer.ps1 (NSIS). Keep Rust/Tauri native. It runs only for the approved Next test repository/ci/windows-foundation ref; a branch push itself triggers CI and needs explicit authorization. workflow_dispatch additionally needs the workflow on the default branch. Validation and installer build are separate, lockfiles required, artifacts limited to seven days, and installer Build requires a clean exact-commit hosted checkout. Never stage/reset user changes to satisfy that guard. Keep inherited Custom installer job disabled; no release/production signing or installer/app execution in CI. See WINDOWS_INSTALLER_CI_AR.md for current installer rules; CI_FOUNDATION_AR.md is historical. CI success does not constitute M5/native acceptance.
- This is an independent local clone, not the stable checkout. Do not edit ../bloom-publish, outputs/, or history/.
- Read NEXT_BASELINE.json and README_NEXT_AR.md before changing identity or startup. The inherited README_CUSTOM_AR.md and release docs describe the stable channel, not a Next release workflow.
- Product Bloom Next, app identifier com.bloomcustom.next, executable bloom-next.exe. Rust package/library names remain inherited to preserve lockfile and crate contracts; do not normalize versions casually.
- runtime_identity.rs owns Next names and claims the legacy BloomSingleInstance mutex only as a shared desktop ownership gate. Never remove that gate just to run two docks together. Settings IPC events remain Next-specific.
- Keep first-run autostart off, updater endpoints empty, updater active false, and base bundle active false. Only the explicit tauri.installer.conf.json overlay enables unsigned Next NSIS in controlled CI. Keep currentUser install mode, distinct publisher/product/uninstall keys, restricted Next install path and finish-page launch unchecked; reject silent /R. The user manually closes running Bloom before testing Next. No release/publishing without a separate explicit request.
- Installer CI keeps Rust's +crt-static request; it is not proof of a self-contained binary. `scripts/windows-runtime-audit.mjs` reads normal/delay PE imports and permits only reviewed Windows 10/11 inbox components and exact UCRT/API Set contracts. External compiler runtimes (VCRUNTIME/MSVCP/etc.), unknown names/versions and malformed/incomplete inventories block upload. Keep pe-imports.log and per-binary hashes/classifications in runtime-audit.json/manifest. Hosted 7-Zip statically extracts NSIS so all extracted PEs (payload, plugins, bootstrapper/additional DLLs) are audited alongside the setup stub; exact payload bytes must match. Never launch extracted files. See WINDOWS_RUNTIME_CLASSIFIER_AR.md for baseline and limits. WebView2 embeds the official bootstrapper and downloads Evergreen Runtime if absent; network may be required, no offline/repair guarantee. Never install runtimes or execute an installer on the daily-use host. Hyper-V, Sandbox and VM provisioning remain paused.
- Keep the narrow `.gitattributes` LF rule for `src-tauri/Cargo.toml`: Tauri 2.11.5 serializes that manifest with LF; a CRLF Windows checkout can report it dirty even with an empty normalized diff and can fail the raw input-hash audit. Do not refresh/stage/reset the index as a build workaround. `scripts/installer-source-integrity.mjs` retains NUL-delimited Git evidence in ignored CI reports and rejects every reported tracked/staged/untracked change. See POST_BUILD_GIT_INTEGRITY_FIX_AR.md.
- NSIS identity compares the shipped image, not Tauri's restored unbundled EXE. For reviewed CLI 2.11.5 only, `nsis-payload-identity.mjs` derives an expected image in memory using exactly one documented UNK→NSS bundle marker replacement; candidate bytes are never rewritten. Require exactly one candidate and full byte/hash equality to that expected image; reject unknown versions/markers and every other difference. Record the full extracted-file inventory and extraction metadata even on failure. Runtime scanning and signatures use the shipped payload; manifest executableSHA256 is shipped, releaseExecutableSHA256 is unbundled. See NSIS_PAYLOAD_IDENTITY_AR.md. Local forensic NSIS compilation was explicitly authorized for this task only; it is not permission for local distribution or Setup execution.
- Do not start the GUI or perform RAM measurements over the user's running stable dock. Builds and hidden isolated tests are permitted; manual shell ownership/restart/crash tests need a controlled run.
- No new product features in the initial isolation milestone. Launcher is the next feature, clipboard follows.
- UX Concept Lab A/B/C/D V02/D V03 remain browser experiments. V03 preserves the original Notch and uses an independent simulated palette. Publication does not integrate a production design.
- Pre-existing unwired launcher source remains work in progress. Do not claim native integration is complete. Keep machine-local tools/configuration, dependencies, targets, logs, sibling checkouts and real app data out of publication.
- Launcher hotkeys live in hotkey.rs/hotkey_service.rs, separately from the unwired launcher.rs. Development opt-in is bloom-launcher-enabled="false" by default; registering a hotkey must never open the Notch or launch an application in M1.
- Native hotkey registration/unregistration belongs to one worker thread. Preserve the test-build prohibition on real RegisterHotKey calls and the shutdown join before desktop ownership is released. Real conflict/message-loop/keyboard-layout QA runs only in isolated Windows.
- M2 consumes the counted M1 event in launcher_window.rs. launcher_lifecycle.rs owns generation/state/focus/placement policy; launcher_native.rs alone creates/focuses/destroys the shell and is replaced by a rejecting adapter in test builds. M3 adds catalog search; M4 adds one catalog-only launch operation. Clipboard and later milestones require separate approval.
- Keep Launcher create=false/visible=false/focus=false at startup. Never synchronously join an in-flight WebView creation from the Windows UI thread; cancel its generation and make an existing shell inert. Preserve original Notch/Dock/taskbar/AppBar sources and capabilities.
- M3 reuses INSTALLED_APPS_CACHE and the existing scanner; catalog_scan.rs owns its atomic lease and status only, not another catalog. launcher_catalog.rs projects opaque ids/names and bounded visible icons; launcher_ipc.rs denies unapproved legacy commands from the launcher label. Keep generation authorization before/after asynchronous reads and preserve other windows' dispatcher behavior. No scans on typing or unconditional Launcher-open refreshes; never enumerate real applications in unit tests.
- src/launcher-shell/catalog.ts is the tested subscription/search controller. src/launcher-shell/launch.ts now owns M4 Enter/click/retry handling; the old M3 acknowledgement method is not wired to native UI execution. Keep icon storage bounded, clean up late listeners, and preserve input/selection through catalog updates by actual identity. No Clipboard or M5 work without explicit approval.
- M4 launch requests contain only generation/requestId/opaque catalog id. launcher_launch.rs validates the strict request, resolves ids again in Rust, and uses app_launch.rs: the same checked Shell engine as the legacy Dock wrapper. Do not expose open_app or raw paths/arguments/search text to Launcher. Preserve the existing Dock IPC signatures and special Start/settings routing.
- Launch reservation/commit/completion is generation-qualified and single-flight; one RAII WorkerSlot also spans window generations to bound slow Shell work. Before OS commit, a closed session cancels; after commit/acceptance never restore the previous foreground over the target. Unknown outcomes remain nonretryable in that session. Native Shell/COM adapters are absent in test builds; tests must use mocks and must not start real apps.

## Storage Hygiene & Retention (Bloom Next)

- The V2.2 review remains preserved historical evidence; current ownership is the V2.3 section above. `ux-concept-lab/v22` and `review-v22` stay synthetic browser artifacts, with the previous architecture proposals retained. Product visual/native acceptance remains separate from browser verification.

- Preserve source code, configuration, lockfiles, Git history/metadata, all user modifications, approved designs, milestone reports and unique QA evidence. Never classify ignored or untracked files as disposable solely by name or tracking status.
- Distinguish permanent evidence (results, failure-reproduction details, source patches, unique test commits, fixtures, screenshots, manifests and hashes) from disposable test working data. Do not rewrite or relocate existing evidence during storage maintenance.
- Review synthetic browser profiles after completed tests. Remove a profile only within authorized task scope after verifying its producer, inactive processes, exact path/file identities and the continued availability of required screenshots, reports and fixture sources outside it.
- Review redundant temporary dependency installations and package caches after diagnostic tasks. Verify reproducibility and full-file equality where applicable; preserve exact restoration references when dependency or environment differences are part of the investigation. Preserve the application dependency installations needed for current development.
- Review generated build artifacts after completed milestones. Preserve useful current development caches when more development is expected. Preserve required rollback installers, historical forensic binaries, debug symbols and their provenance/integrity records. Rebuild-required removal needs explicit task approval; do not rebuild just to refill intentionally removed caches.
- Avoid unnecessary full project copies. Reuse existing inventories and audit evidence, prefer compact reports and compress large manifests. Before declaring a milestone complete, report significant temporary storage it created and identify artifacts verified to be disposable; preserve unresolved candidates for review.
- Keep Bloom Publish and Bloom Next isolated. A cleanup approval for one checkout never authorizes cleanup of the other. Do not introduce shared Cargo targets, junctions, hardlinks, automatic deletion scripts, scheduled cleanup tasks, background services or new dependencies as a storage policy.
- Never use broad destructive cleanup commands. Use a reviewed exact-file allowlist; verify authorized-root containment, current metadata/identity, reparse points, shared storage and active usage immediately before deletion, and record every removal. Obtain explicit task approval before removing ambiguous, unique or rebuild-required artifacts; existing authorization must not be expanded to unreviewed paths.
