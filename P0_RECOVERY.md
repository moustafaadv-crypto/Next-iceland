# next.8 diagnostic test QA and emergency recovery

Both incidents remain open. This test build does not establish native stability. Preserve settings/data and Bloom Custom.

Taskbar/AppBar takeover requires captured original flags/all present tray rectangles, a synced atomic journal with owner PID/creation identity, and an acknowledged live watchdog (2-second worker deadline). UI callers never wait for readiness. Failure refuses takeover and rolls back partial reservations. Preparation/display workers retain desktop ownership through cancellation/cleanup. No automatic restart.

Local diagnostics use a 1 MiB log plus one rotation: startup/display/window/readiness/hang/cleanup stages and durations only; no Clipboard, titles or panic payloads.

Manual QA: verify installer/hash receipt, install only under operator approval, record initial auto-hide/monitor configuration. Start with existing settings; verify watchdog ready diagnostics. Exercise Apps/Clipboard switching, shortcuts, transparency, two monitors and sustained use/idle. Normal Quit must restore Taskbars/work areas and original auto-hide. Repeat with auto-hide on/off. In isolated QA, test startup/readiness failure, pending-initialization shutdown, main-only termination with surviving watchdog, competing-owner refusal and whole-tree termination. Do not reset settings to conceal a failure.

## Explicit emergency command — not executed by this task

Use only a verified next.8 executable after the previous owner exits and with no legitimate Bloom owner active. Require the unmodified PID/creation-time journal from next.5 or later at `%APPDATA%\com.bloomcustom.next\taskbar_hidden.flag`, containing original state, monitor rectangles and owner identity. This task does not execute recovery or authorize installing/running the diagnostic build.

```powershell
(Start-Process -FilePath "$env:LOCALAPPDATA\Bloom Next\bloom-next.exe" -ArgumentList '--recover-desktop' -Wait -PassThru -WindowStyle Hidden).ExitCode
```

This entry precedes Tauri/normal startup. It takes the exclusive shared recovery reservation; rejects live/uncertain/reused owners or invalid/legacy/absent journals; restores recorded state across present Taskbars; verifies state/visibility/placement before clearing the journal. Exit 0 = verified completion, 2 = refused/incomplete. Preserve the journal and inspect diagnostics on failure; never fabricate original preferences or retry blindly. Explorer/topology changes can prevent verification; no guessed work-area override is applied.

The watchdog cannot recover over a hung-but-live owner. Whole-tree termination can kill it too; explicit recovery then requires a surviving valid journal. No service, scheduled task or persistent recovery agent is installed.

## If another hang occurs — metadata only

Next.8 contains P0.2 diagnostic-only source instrumentation; installed next.7 does not. Once separately approved for native use, the existing watchdog automatically requests one best-effort numeric WCT sample on each responsive-to-hung transition, for up to two actual owned window threads. No manual application/desktop action is required for capture. Preserve `%LOCALAPPDATA%\com.bloomcustom.next\hang-wct.log`, `operations.log`, their `.old` rotations and the existing `diagnostics.log` near the incident time; do not share settings, journals or unrelated files. Correlate `owner_pid`/`owner_start`/`ui_tid` with stage PID/TID and `op`/`observed_ms`; known background WMI roles are labelled independently. No window titles, object names or content are logged.

The collection deadline is 250ms with 16 nodes/thread; denied/invalid/stale targets are not retried. Recovery never waits for capture. Windows cancellation/IO can outlast that budget on the one detached worker, which retains its reservation until cleanup. A `begin` without a result may therefore describe incomplete diagnostic cleanup, not an application root cause. Throttling, bounded queues, asynchronous writes and process exit can leave missing/reordered stage records. WCT alone cannot establish why a UI is hung or resolve all COM/driver/GPU waits. These diagnostics have not been exercised against a live hung installed application.

During separately authorized native QA, leave the hung process in place long enough to inspect its wait chain. In Task Manager Details, identify the main and watchdog PIDs from diagnostics; use **Analyze wait chain** if available (Resource Monitor provides the equivalent inspection). Record UTC time, numeric process/thread IDs, wait relationships and any reported cycle. Take a second sample after a few seconds to distinguish a persistent cycle from a transient wait. Correlate these IDs/times with the bounded Bloom stage/hang diagnostics and note display count/DPI only.

Do not end processes from the wait-chain dialog, create a dump, collect window titles/Clipboard contents, or capture private-screen screenshots. If wait-chain inspection is unavailable or access is denied, record that limitation; do not install tools, elevate the application or change Windows configuration. No wait-chain capture was performed by this build task.
