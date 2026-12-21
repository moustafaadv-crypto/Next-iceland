# next.5 P0 supervised QA and emergency recovery

Both incidents remain open. This test build does not establish native stability. Preserve settings/data and Bloom Custom.

Taskbar/AppBar takeover requires captured original flags/all present tray rectangles, a synced atomic journal with owner PID/creation identity, and an acknowledged live watchdog (2-second worker deadline). UI callers never wait for readiness. Failure refuses takeover and rolls back partial reservations. Preparation/display workers retain desktop ownership through cancellation/cleanup. No automatic restart.

Local diagnostics use a 1 MiB log plus one rotation: startup/display/window/readiness/hang/cleanup stages and durations only; no Clipboard, titles or panic payloads.

Manual QA: verify installer/hash receipt, install only under operator approval, record initial auto-hide/monitor configuration. Start with existing settings; verify watchdog ready diagnostics. Exercise Apps/Clipboard switching, shortcuts, transparency, two monitors and sustained use/idle. Normal Quit must restore Taskbars/work areas and original auto-hide. Repeat with auto-hide on/off. In isolated QA, test startup/readiness failure, pending-initialization shutdown, main-only termination with surviving watchdog, competing-owner refusal and whole-tree termination. Do not reset settings to conceal a failure.

## Explicit emergency command — not executed by this task

Use only the verified next.5 executable after the previous owner exits and with no legitimate Bloom owner active. Require the unmodified next.5 `%APPDATA%\com.bloomcustom.next\taskbar_hidden.flag`, containing original state, monitor rectangles and owner identity.

```powershell
(Start-Process -FilePath "$env:LOCALAPPDATA\Bloom Next\bloom-next.exe" -ArgumentList '--recover-desktop' -Wait -PassThru -WindowStyle Hidden).ExitCode
```

This entry precedes Tauri/normal startup. It takes the exclusive shared recovery reservation; rejects live/uncertain/reused owners or invalid/legacy/absent journals; restores recorded state across present Taskbars; verifies state/visibility/placement before clearing the journal. Exit 0 = verified completion, 2 = refused/incomplete. Preserve the journal and inspect diagnostics on failure; never fabricate original preferences or retry blindly. Explorer/topology changes can prevent verification; no guessed work-area override is applied.

The watchdog cannot recover over a hung-but-live owner. Whole-tree termination can kill it too; explicit recovery then requires a surviving valid journal. No service, scheduled task or persistent recovery agent is installed.
