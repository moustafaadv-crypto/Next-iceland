# Bloom Next — handoff

## Read first

Follow AGENTS.md and README_NEXT_AR.md. This is an independent clone on local branch next. Stable source ../bloom-publish is user-owned and must stay untouched.

## Baseline

- Created 2026-11-29 from clean source main at 794c39b9e3fb4e189f6a3af376ab8538cd69f827.
- Source and canonical origin: https://github.com/Atomic-Spheres-US-EG/The-Iseland.git.
- No commit, tag, push, installer, app launch or migration of user settings performed by setup.
- Rust/Win32 + React/Tauri architecture and the four webview entries remain inherited. Settings are bloom-prefixed string values and IPC registration requirements are unchanged.

## Isolation changes

- Product Bloom Next, identifier com.bloomcustom.next, executable bloom-next.exe, Tauri version 3.10.1-next.0. Package/Cargo versions remain 3.10.1; Cargo package/library names unchanged.
- Next-specific instance mutex, settings event, AppBar window class and diagnostics directory; shell ownership reserves the legacy mutex to prevent both replacements running together. Failure happens before installing the console restore handler or starting workers/windows.
- Shared shell ownership released along with existing instance handles before restart; OS closes it on exit. Restart/crash race and watchdog behavior still require a controlled manual run.
- Vite/Tauri development port 1430 (remote HMR 1431). First-run autostart removed; manual opt-in remains and its entry is explicitly named Bloom Next.
- Updater checks/install/state honor disabled distribution configuration. No endpoints; bundle inactive. Local installer and release scripts stop explicitly.
- Self-app executable matching updated in frontend/backend, with stable identity/executable excluded from self-settings dispatch tests.

## Validation

- `bun install --frozen-lockfile --ignore-scripts --backend copyfile`: passed; independent node_modules. Cargo.lock unchanged; bun.lock changes only the root workspace name.
- `bun run build`: passed (TypeScript and Vite). `next.ps1 Frontend` also passed and restored the process PATH.
- TypeScript tests: 71 passed when each of 12 files runs in a separate Bun process. The combined suite has an inherited global `window` mock collision in windowRegion.test.ts (70 passed, 1 failed); reproduced on the unchanged stable source. No test source changed to hide it.
- `node --test scripts/*.test.mjs`: 42 passed.
- `cargo check --locked --offline`: passed.
- `cargo clippy --locked --offline --all-targets`: passed with warnings in inherited code (updater dead code and existing lint suggestions); warnings were not suppressed.
- `cargo test --locked --offline`: 104 passed, 0 failed, 2 ignored (real hidden WebView2 lifecycle and live desktop tray discovery). The new identity and uniquely named desktop-ownership mutex tests passed without touching the real desktop mutex.
- Changed Rust files pass rustfmt with skip_children=true; the full cargo fmt check also reports pre-existing formatting in bluetooth.rs, which was not edited.
- `git diff --check`: passed. Configuration/port isolation, separate Git object store (no alternates), Cargo targets, ignored machine-local tools and stable working tree checked. Stable remains clean at the source commit.
- End-to-end `./next.ps1 Check`: passed; local ignored log is logs/next-bootstrap-check.log. Clippy reports 18 binary warnings and 14 test-target warnings in inherited code; no warnings suppressed.
- No runtime RAM/CPU baseline measured. No desktop GUI launch, taskbar restoration, sleep/wake, restart/crash race, multi-monitor test or installer build performed.

## Local commands

`./next.ps1 Frontend`, `./next.ps1 Check`, and `./next.ps1 Dev` are available. The Check runner isolates frontend test files to avoid the inherited mock collision. A matching local Bun binary is copied into ignored .tools; .next-tools.local.json points at the pre-existing Rust toolchain/cache. These settings affect only the command process and are restored afterward. No dependency directory or build target is linked to the stable checkout.

## Next concrete action

Wait for the user's next implementation instruction. UX V03 is a browser concept, not native integration. Preserve the original Notch contract in ux-concept-lab/PRODUCT_BEHAVIOR_V03.md. Native launcher/clipboard integration, runtime profiling and controlled Windows focus/multi-monitor/shell tests remain unverified. Before a real GUI smoke test, arrange a controlled run with only one Bloom dock; do not terminate the user's stable instance unilaterally.

## Next source publication — 2026-11-29

- Destination: https://github.com/moustafaadv-crypto/Next-iceland.git, remote `next-publish`, branch `main`; local branch remains `next`. `origin` remains the source upstream. Publication is source-only, without a release or installer.
- Snapshot includes Next isolation, existing unwired launcher files, and UX A/B/C/D V02/D V03. No production UX design is integrated. Stable bloom-publish remains untouched.
- Pre-push `next.ps1 Check` passed: frontend build, isolated TypeScript tests, Node tooling tests, offline Cargo check/tests/clippy. Clippy retains inherited warnings. UX model tests: 33 passed. No native GUI was launched.
- The prebuilt UX reference runs standalone; optionally rebuilding that original-component reference requires the original sibling checkout. Parent folders, real app data, machine-local tool configuration, dependencies, targets and logs are not publication content.
- Inspect Git history and remote refs for the actual publication commit/status. Existing baseline validation above describes the original setup milestone.
