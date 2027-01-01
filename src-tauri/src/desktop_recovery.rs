//! Desktop handoff readiness and explicit recovery. Never starts a Tauri UI.
use std::{
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};
use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::{FILETIME, HANDLE, WAIT_OBJECT_0, WAIT_TIMEOUT},
        System::Threading::{
            CreateEventW, GetProcessTimes, OpenEventW, OpenProcess, SetEvent, WaitForSingleObject,
            EVENT_MODIFY_STATE, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
        },
    },
};
pub const READY_MS: u32 = 10_000;
const READY_POLL_MS: u32 = 50;
// A new guardian may first wait for the previous one to release the chord.
const _: () = assert!(READY_MS > crate::emergency_exit::CHORD_WAIT_MS);
#[derive(Default, Clone, Copy, PartialEq, Debug)]
enum Phase {
    #[default]
    Idle,
    Preparing,
    Ready,
    Failed,
}
#[derive(Default)]
struct Readiness {
    phase: Phase,
    journal: String,
    child: Option<std::process::Child>,
}
static READINESS: Mutex<Readiness> = Mutex::new(Readiness {
    phase: Phase::Idle,
    journal: String::new(),
    child: None,
});
fn running() -> bool {
    !crate::state::SHUTTING_DOWN.load(std::sync::atomic::Ordering::Acquire)
}
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}
fn owned(h: HANDLE) -> OwnedHandle {
    unsafe { OwnedHandle::from_raw_handle(h.0) }
}
pub fn creation_time(handle: HANDLE) -> Result<u64, String> {
    let (mut created, mut exited, mut kernel, mut user) = (
        FILETIME::default(),
        FILETIME::default(),
        FILETIME::default(),
        FILETIME::default(),
    );
    unsafe { GetProcessTimes(handle, &mut created, &mut exited, &mut kernel, &mut user) }
        .map_err(|_| "Owner identity unavailable")?;
    Ok(((created.dwHighDateTime as u64) << 32) | created.dwLowDateTime as u64)
}
pub fn current_creation_time() -> Result<u64, String> {
    creation_time(unsafe { windows::Win32::System::Threading::GetCurrentProcess() })
}
// Pure decision gate used by production and isolated tests. No waiting on UI.
fn may_take_over(phase: Phase, journal_matches: bool, alive: bool, cancelled: bool) -> bool {
    phase == Phase::Ready && journal_matches && alive && !cancelled
}
fn queue_rollback() {
    let Some(app) = crate::state::DISPLAY_MONITOR_HANDLE
        .get()
        .filter(|_| running())
    else {
        return;
    };
    let app = app.clone();
    let dispatcher = app.clone();
    crate::ui_reconcile::schedule(&dispatcher, "takeover-rollback", move || {
        crate::commands::release_appbars(&app);
        if crate::state::NATIVE_TASKBAR_HIDDEN.load(std::sync::atomic::Ordering::Relaxed)
            && crate::utils::restore_taskbar_after_crash()
        {
            crate::state::NATIVE_TASKBAR_HIDDEN.store(false, std::sync::atomic::Ordering::Relaxed);
        }
        crate::diagnostics::record(
            "takeover_rollback",
            "AppBars released; hidden flag cleared only after verified restoration",
        );
    });
}
pub fn emergency_ready() -> bool {
    if !crate::emergency_exit::configuration_available() {
        return false;
    }
    let Ok(mut state) = READINESS.try_lock() else {
        return false;
    };
    running()
        && state.phase == Phase::Ready
        && state
            .child
            .as_mut()
            .is_some_and(|child| matches!(child.try_wait(), Ok(None)))
}
/// The guardian's answer is still on its way. A busy lock counts as pending.
pub fn preparing() -> bool {
    READINESS
        .try_lock()
        .map_or(true, |state| state.phase == Phase::Preparing)
}
/// The guardian failed or was lost, which is final: Windows keeps its taskbar.
/// A busy lock is not an answer.
pub fn takeover_refused() -> bool {
    READINESS
        .try_lock()
        .is_ok_and(|state| state.phase == Phase::Failed)
}
fn watchdog_lost(phase: Phase, alive: bool) -> bool {
    phase == Phase::Ready && !alive
}
pub fn request(marker: PathBuf, journal: String) -> bool {
    if !crate::emergency_exit::configuration_available() {
        return false;
    }
    let journal_matches =
        crate::utils::read_recovery_journal(&marker).ok().as_deref() == Some(journal.as_str());
    let Ok(mut state) = READINESS.try_lock() else {
        return false;
    };
    if !running() {
        return false;
    }
    let alive = state
        .child
        .as_mut()
        .is_some_and(|c| matches!(c.try_wait(), Ok(None)));
    if watchdog_lost(state.phase, alive) {
        state.phase = Phase::Failed;
        drop(state);
        crate::diagnostics::record(
            "watchdog_unavailable",
            "takeover refused; scheduling owned rollback, no restart",
        );
        queue_rollback();
        return false;
    }
    if may_take_over(
        state.phase,
        state.journal == journal && journal_matches,
        alive,
        false,
    ) {
        return true;
    }
    if matches!(state.phase, Phase::Preparing | Phase::Failed) {
        return false;
    }
    let Ok(lease) = crate::runtime_identity::duplicate_desktop_reservation() else {
        state.phase = Phase::Failed;
        return false;
    };
    let child = state.child.take();
    state.phase = Phase::Preparing;
    drop(state);
    tauri::async_runtime::spawn_blocking(move || {
        let _reservation = lease;
        let begin = Instant::now();
        let prepared = prepare(&marker, &journal, child);
        let mut state = READINESS.lock().unwrap_or_else(|e| e.into_inner());
        match prepared {
            Ok(child) if running() => {
                state.child = Some(child);
                state.journal = journal;
                state.phase = Phase::Ready;
            }
            Ok(child) => {
                state.child = Some(child);
                state.phase = Phase::Failed;
            }
            Err(error) => {
                state.phase = Phase::Failed;
                crate::diagnostics::record("watchdog_readiness_failed", error);
            }
        }
        let ready = state.phase == Phase::Ready;
        drop(state);
        crate::diagnostics::record(
            "watchdog_readiness",
            &format!("ready={ready} elapsed_ms={}", begin.elapsed().as_millis()),
        );
        if let Some(app) = crate::state::DISPLAY_MONITOR_HANDLE.get() {
            if ready {
                crate::services::sync_overlays(app);
                crate::services::reconcile_main_appbar(app);
                if let Some(dock) = tauri::Manager::get_webview_window(app, "dock") {
                    crate::services::register_dock_appbar(dock);
                }
                crate::multi_monitor::sync(app);
            } else if running() {
                queue_rollback();
            }
        }
    });
    false
}
fn prepare(
    marker: &Path,
    journal: &str,
    child: Option<std::process::Child>,
) -> Result<std::process::Child, &'static str> {
    crate::utils::validate_recovery_journal(journal, std::process::id())
        .map_err(|_| "Invalid handoff journal")?;
    if !running() {
        return Err("Shutdown cancelled handoff");
    }
    if marker.exists() {
        let old = crate::utils::read_recovery_journal(marker)
            .map_err(|_| "Existing recovery journal unreadable")?;
        if crate::utils::recovery_journal_pid(&old) != Some(std::process::id()) {
            return Err("Another owner journal exists");
        }
    }
    commit_then_ready(
        || {
            if let Some(directory) = marker.parent() {
                std::fs::create_dir_all(directory)
                    .map_err(|_| "Recovery journal directory unavailable")?;
            }
            crate::utils::write_recovery_marker(marker, journal.as_bytes())
                .map_err(|_| "Recovery journal commit failed")
        },
        || start_watchdog(marker, child),
        || !running(),
    )
}
fn commit_then_ready<T>(
    commit: impl FnOnce() -> Result<(), &'static str>,
    initialize: impl FnOnce() -> Result<T, &'static str>,
    cancelled: impl Fn() -> bool,
) -> Result<T, &'static str> {
    if cancelled() {
        return Err("Shutdown cancelled handoff");
    }
    commit()?;
    if cancelled() {
        return Err("Shutdown cancelled handoff");
    }
    initialize()
}
fn start_watchdog(
    marker: &Path,
    child: Option<std::process::Child>,
) -> Result<std::process::Child, &'static str> {
    if let Some(mut child) = child {
        if matches!(child.try_wait(), Ok(None)) {
            return Ok(child);
        }
        return Err("Watchdog exited; takeover refused");
    }
    let name = format!(
        "BloomNextWatchdogReady-{}-{}",
        std::process::id(),
        current_creation_time().map_err(|_| "Owner identity unavailable")?
    );
    let (created, collision) = unsafe {
        let created = CreateEventW(None, true, false, PCWSTR(wide(&name).as_ptr()));
        (
            created,
            windows::Win32::Foundation::GetLastError()
                == windows::Win32::Foundation::ERROR_ALREADY_EXISTS,
        )
    };
    let event = owned(created.map_err(|_| "Readiness event creation failed")?);
    if collision {
        return Err("Readiness event already exists; takeover refused");
    }
    let mut child =
        std::process::Command::new(std::env::current_exe().map_err(|_| "Executable unavailable")?)
            .arg("--taskbar-watchdog")
            .arg(std::process::id().to_string())
            .arg(marker)
            .arg(&name)
            .spawn()
            .map_err(|_| "Watchdog spawn failed")?;
    crate::diagnostics::record("watchdog_spawned", &format!("child_pid={}", child.id()));
    wait_ready(
        HANDLE(event.as_raw_handle()),
        READY_MS,
        || matches!(child.try_wait(), Ok(None)),
        || !running(),
    )?;
    Ok(child)
}
// Short waits, so a lost guardian or a shutdown ends this early: until then the
// worker holds the desktop reservation a restarted Bloom needs.
fn wait_ready(
    event: HANDLE,
    timeout_ms: u32,
    mut alive: impl FnMut() -> bool,
    cancelled: impl Fn() -> bool,
) -> Result<(), &'static str> {
    let deadline = Instant::now() + Duration::from_millis(timeout_ms.into());
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        let slice = (left.as_millis() as u32).min(READY_POLL_MS);
        let signalled = unsafe { WaitForSingleObject(event, slice) } == WAIT_OBJECT_0;
        let (is_alive, is_cancelled) = (alive(), cancelled());
        if signalled || !is_alive || is_cancelled || slice == 0 {
            return readiness_result(signalled, is_alive, is_cancelled)
                .map_err(|_| "Watchdog readiness timed out, exited or cancelled");
        }
    }
}
fn readiness_result(signalled: bool, alive: bool, cancelled: bool) -> Result<(), ()> {
    if signalled && alive && !cancelled {
        Ok(())
    } else {
        Err(())
    }
}
pub fn acknowledge(name: &str, parent: HANDLE, journal: &str, pid: u32) -> Result<(), String> {
    let started = crate::utils::validate_recovery_journal(journal, pid)?;
    if creation_time(parent)? != started {
        return Err("Owner identity changed".into());
    }
    if unsafe { WaitForSingleObject(parent, 0) } != WAIT_TIMEOUT {
        return Err("Owner exited before readiness".into());
    }
    let expected = format!("BloomNextWatchdogReady-{pid}-{started}");
    if name != expected {
        return Err("Unexpected readiness event".into());
    }
    let event = owned(
        unsafe { OpenEventW(EVENT_MODIFY_STATE, false, PCWSTR(wide(name).as_ptr())) }
            .map_err(|_| "Readiness event unavailable")?,
    );
    unsafe { SetEvent(HANDLE(event.as_raw_handle())) }
        .map_err(|_| "Readiness acknowledgement failed".into())
}
fn verify_owner_exit(pid: u32, started: u64) -> Result<(), String> {
    match unsafe {
        OpenProcess(
            PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION,
            false,
            pid,
        )
    } {
        Ok(handle) => {
            let handle = owned(handle);
            if creation_time(HANDLE(handle.as_raw_handle()))? != started {
                return Err("Owner PID was reused".into());
            }
            if unsafe { WaitForSingleObject(HANDLE(handle.as_raw_handle()), 0) } != WAIT_OBJECT_0 {
                return Err("Previous owner is still running or exit is uncertain".into());
            }
        }
        Err(e) if e.code() == windows::core::HRESULT::from_win32(87) => {}
        Err(_) => return Err("Previous owner exit could not be verified".into()),
    }
    Ok(())
}
/// Requires exit, the exact persisted owner identity and the shared reservation.
pub fn recover(marker: PathBuf, pid: u32) -> Result<(), String> {
    let _reservation = crate::runtime_identity::recovery_reservation()?;
    let journal =
        crate::utils::read_recovery_journal(&marker).map_err(|_| "Recovery journal unavailable")?;
    let started = crate::utils::validate_recovery_journal(&journal, pid)?;
    verify_owner_exit(pid, started)?;
    if crate::utils::read_recovery_journal(&marker).ok().as_deref() != Some(&journal) {
        return Err("Recovery journal changed".into());
    }
    crate::utils::set_recovery_marker(marker.clone())?;
    crate::diagnostics::record("recovery_begin", "exclusive recovery of recorded state");
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        crate::utils::restore_taskbar_after_crash();
        if !marker.exists() {
            crate::diagnostics::record("recovery_complete", "state verified; journal cleared");
            return Ok(());
        }
        if Instant::now() >= deadline {
            return Err("Restoration verification incomplete; journal retained".into());
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}
pub fn emergency() -> Result<(), String> {
    crate::diagnostics::initialize();
    let marker = PathBuf::from(std::env::var_os("APPDATA").ok_or("APPDATA unavailable")?)
        .join(crate::runtime_identity::APP_ID)
        .join("taskbar_hidden.flag");
    let journal = crate::utils::read_recovery_journal(&marker)
        .map_err(|_| "No recovery journal; original preference will not be guessed")?;
    let pid = crate::utils::recovery_journal_pid(&journal).ok_or("Invalid owner in journal")?;
    recover(marker, pid)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn losing_a_ready_watchdog_requires_owned_rollback() {
        assert!(watchdog_lost(Phase::Ready, false));
        assert!(!watchdog_lost(Phase::Ready, true));
        assert!(!watchdog_lost(Phase::Preparing, false));
        assert!(!watchdog_lost(Phase::Failed, false));
    }
    #[test]
    fn readiness_requires_acknowledgement_and_live_child() {
        assert!(readiness_result(true, true, false).is_ok());
        for (ack, alive, cancel) in [
            (false, true, false),
            (true, false, false),
            (true, true, true),
            (false, false, false),
        ] {
            assert!(readiness_result(ack, alive, cancel).is_err());
        }
    }
    #[test]
    fn timeout_failure_and_shutdown_never_allow_takeover() {
        for phase in [Phase::Idle, Phase::Preparing, Phase::Failed] {
            assert!(!may_take_over(phase, true, true, false));
        }
        assert!(!may_take_over(Phase::Ready, false, true, false));
        assert!(!may_take_over(Phase::Ready, true, false, false));
        assert!(!may_take_over(Phase::Ready, true, true, true));
        assert!(may_take_over(Phase::Ready, true, true, false));
    }
    #[test]
    fn isolated_readiness_event_times_out_then_acknowledges() {
        let event = owned(unsafe { CreateEventW(None, true, false, PCWSTR::null()) }.unwrap());
        let h = HANDLE(event.as_raw_handle());
        assert!(wait_ready(h, 1, || true, || false).is_err());
        unsafe { SetEvent(h) }.unwrap();
        assert!(wait_ready(h, 1, || true, || false).is_ok());
        assert!(wait_ready(h, 1, || false, || false).is_err());
        assert!(wait_ready(h, 1, || true, || true).is_err());
    }
    #[test]
    fn a_lost_guardian_or_shutdown_ends_the_wait_early() {
        let event = owned(unsafe { CreateEventW(None, true, false, PCWSTR::null()) }.unwrap());
        let h = HANDLE(event.as_raw_handle());
        let begin = Instant::now();
        assert!(wait_ready(h, 60_000, || false, || false).is_err());
        assert!(wait_ready(h, 60_000, || true, || true).is_err());
        assert!(begin.elapsed() < Duration::from_secs(30));
    }
    #[test]
    fn a_late_acknowledgement_is_still_accepted() {
        let event = owned(unsafe { CreateEventW(None, true, false, PCWSTR::null()) }.unwrap());
        let h = HANDLE(event.as_raw_handle());
        let mut checks = 0;
        // Signalled after several short waits, as a slow restart does.
        let result = wait_ready(
            h,
            60_000,
            || {
                checks += 1;
                if checks == 3 {
                    unsafe { SetEvent(h) }.unwrap();
                }
                true
            },
            || false,
        );
        assert!(result.is_ok());
        assert_eq!(checks, 4);
    }
    #[test]
    fn journal_failure_and_shutdown_do_not_initialize_or_take_over() {
        use std::cell::Cell;
        let called = Cell::new(false);
        assert!(commit_then_ready(
            || Err("write failed"),
            || {
                called.set(true);
                Ok(())
            },
            || false
        )
        .is_err());
        assert!(!called.get());
        let cancelled = Cell::new(false);
        assert!(commit_then_ready(
            || {
                cancelled.set(true);
                Ok(())
            },
            || {
                called.set(true);
                Ok(())
            },
            || cancelled.get()
        )
        .is_err());
        assert!(!called.get());
        assert!(commit_then_ready(
            || Ok(()),
            || Err::<(), _>("initialization failed"),
            || false
        )
        .is_err());
    }
    #[test]
    fn live_or_reused_owner_is_refused_without_restoration() {
        let started = current_creation_time().unwrap();
        assert!(verify_owner_exit(std::process::id(), started)
            .unwrap_err()
            .contains("still running"));
        assert!(verify_owner_exit(std::process::id(), started + 1)
            .unwrap_err()
            .contains("reused"));
    }
    #[test]
    fn exited_owner_fixture() {}
    #[test]
    fn surviving_observer_confirms_isolated_owner_process_exit() {
        use std::os::windows::process::CommandExt;
        let mut child = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "desktop_recovery::tests::exited_owner_fixture"])
            .creation_flags(0x08000000)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let owner = owned(
            unsafe {
                OpenProcess(
                    PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION,
                    false,
                    child.id(),
                )
            }
            .unwrap(),
        );
        let started = creation_time(HANDLE(owner.as_raw_handle())).unwrap();
        assert_eq!(
            unsafe { WaitForSingleObject(HANDLE(owner.as_raw_handle()), 5_000) },
            WAIT_OBJECT_0
        );
        assert!(verify_owner_exit(child.id(), started).is_ok());
        assert!(child.wait().unwrap().success());
    }
}
