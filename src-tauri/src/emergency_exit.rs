//! Explicit keyboard containment, independent of Tauri's event loop.
use std::time::{Duration, Instant};
use windows::Win32::{
    Foundation::{ERROR_HOTKEY_ALREADY_REGISTERED, HANDLE, WAIT_OBJECT_0, WAIT_TIMEOUT},
    System::Threading::{TerminateProcess, WaitForSingleObject},
    UI::{
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, RegisterHotKey, UnregisterHotKey, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT,
            MOD_SHIFT, VK_CONTROL, VK_F11, VK_MENU, VK_SHIFT,
        },
        WindowsAndMessaging::{
            MsgWaitForMultipleObjects, PeekMessageW, MSG, PM_REMOVE, QS_ALLINPUT, WM_HOTKEY,
        },
    },
};
const ID: i32 = 0x424E;
const CONFIRM_MS: u64 = 3000;
/// On a restart the previous guardian keeps the chord until the previous Bloom
/// has fully exited, which took 6 seconds on a busy PC.
pub const CHORD_WAIT_MS: u32 = 8_000;
const CHORD_RETRY_MS: u32 = 100;
fn conflicts(value: &str) -> bool {
    crate::hotkey::parse(value).is_ok_and(|s| s.modifiers == 7 && s.key == VK_F11.0 as u32)
}
pub fn configuration_available() -> bool {
    let Some(cache) = crate::state::SETTINGS_CACHE.get() else {
        return false;
    };
    let Ok(settings) = cache.try_lock() else {
        return false;
    };
    !settings
        .iter()
        .any(|(key, value)| key.ends_with("-shortcut") && value.as_str().is_some_and(conflicts))
}
#[derive(Default)]
struct Confirm {
    armed: Option<u64>,
}
impl Confirm {
    fn press(&mut self, now: u64) -> bool {
        match self.armed {
            Some(start) if (300..=CONFIRM_MS).contains(&now.saturating_sub(start)) => {
                self.armed = None;
                true
            }
            Some(start) if now.saturating_sub(start) < 300 => false,
            _ => {
                self.armed = Some(now);
                false
            }
        }
    }
}
fn quit_name(pid: u32, started: u64) -> Vec<u16> {
    format!("BloomNextEmergencyQuit-{pid}-{started}")
        .encode_utf16()
        .chain(Some(0))
        .collect()
}
pub fn create_quit_event() -> Result<std::os::windows::io::OwnedHandle, std::io::Error> {
    use std::os::windows::io::FromRawHandle;
    use windows::Win32::{
        Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS},
        System::Threading::CreateEventW,
    };
    let started =
        crate::desktop_recovery::current_creation_time().map_err(std::io::Error::other)?;
    let name = quit_name(std::process::id(), started);
    let (event, error) = unsafe {
        let event = CreateEventW(None, false, false, windows::core::PCWSTR(name.as_ptr()));
        (event, GetLastError())
    };
    let event = event.map_err(std::io::Error::other)?;
    if error == ERROR_ALREADY_EXISTS {
        unsafe {
            let _ = CloseHandle(event);
        }
        return Err(std::io::Error::other("Emergency quit event collision"));
    }
    Ok(unsafe { std::os::windows::io::OwnedHandle::from_raw_handle(event.0) })
}
enum Attempt<T> {
    Registered(T),
    Taken,
    Failed,
}
/// Tries again only while another owner holds the chord and `pause` allows it.
fn when_free<T>(
    mut attempt: impl FnMut() -> Attempt<T>,
    mut pause: impl FnMut() -> bool,
) -> Result<T, &'static str> {
    loop {
        match attempt() {
            Attempt::Registered(key) => return Ok(key),
            Attempt::Failed => return Err("Emergency hotkey unavailable; takeover refused"),
            Attempt::Taken => {
                if !pause() {
                    return Err("Emergency hotkey collision; takeover refused");
                }
            }
        }
    }
}
pub struct Hotkey;
impl Hotkey {
    fn attempt() -> Attempt<Self> {
        let result = unsafe {
            RegisterHotKey(
                None,
                ID,
                MOD_CONTROL | MOD_ALT | MOD_SHIFT | MOD_NOREPEAT,
                VK_F11.0 as u32,
            )
        };
        let taken = windows::core::HRESULT::from_win32(ERROR_HOTKEY_ALREADY_REGISTERED.0);
        match result {
            Ok(()) => Attempt::Registered(Self),
            Err(error) if error.code() == taken => Attempt::Taken,
            Err(_) => Attempt::Failed,
        }
    }
    /// Call on the thread that runs `wait`: Windows sends the chord there.
    pub fn register_when_free(parent: HANDLE) -> Result<Self, &'static str> {
        let begin = Instant::now();
        let mut reported = false;
        when_free(Self::attempt, || {
            if begin.elapsed() >= Duration::from_millis(CHORD_WAIT_MS.into()) {
                return false;
            }
            if !reported {
                reported = true;
                crate::diagnostics::record(
                    "watchdog_chord_wait",
                    "chord held by another owner; retrying",
                );
            }
            // This is also the pause. An owner that exited needs no guardian.
            unsafe { WaitForSingleObject(parent, CHORD_RETRY_MS) == WAIT_TIMEOUT }
        })
    }
}
impl Drop for Hotkey {
    fn drop(&mut self) {
        unsafe {
            let _ = UnregisterHotKey(None, ID);
        }
    }
}
fn authorized(
    confirmed: bool,
    actual_start: Option<u64>,
    expected: u64,
    journal_start: Option<u64>,
    alive: bool,
) -> bool {
    confirmed
        && expected != 0
        && actual_start == Some(expected)
        && journal_start == Some(expected)
        && alive
}
fn session_allowed(
    pid_matches: bool,
    actual_start: Option<u64>,
    expected: u64,
    alive: bool,
) -> bool {
    pid_matches && expected != 0 && actual_start == Some(expected) && alive
}
/// Constructed only from the initial validated journal while the parent holds
/// the shared desktop reservation. This session capability outlives recovery
/// marker removal: restoring the shell is not revocation of emergency exit.
pub struct Authority {
    pid: u32,
    started: u64,
    quit: std::os::windows::io::OwnedHandle,
}
impl Authority {
    pub fn open(parent: HANDLE, pid: u32, started: u64, journal: &str) -> Result<Self, String> {
        use std::os::windows::io::FromRawHandle;
        use windows::Win32::System::Threading::{GetProcessId, OpenEventW, EVENT_MODIFY_STATE};
        let journal_start = crate::utils::validate_recovery_journal(journal, pid)?;
        if unsafe { GetProcessId(parent) } != pid
            || !authorized(
                true,
                crate::desktop_recovery::creation_time(parent).ok(),
                started,
                Some(journal_start),
                unsafe { WaitForSingleObject(parent, 0) } == WAIT_TIMEOUT,
            )
        {
            return Err("Emergency session identity unavailable".into());
        }
        let quit = unsafe {
            OpenEventW(
                EVENT_MODIFY_STATE,
                false,
                windows::core::PCWSTR(quit_name(pid, started).as_ptr()),
            )
        }
        .map_err(|_| "Emergency quit capability unavailable")?;
        Ok(Self {
            pid,
            started,
            quit: unsafe { std::os::windows::io::OwnedHandle::from_raw_handle(quit.0) },
        })
    }
    fn valid(&self, parent: HANDLE) -> bool {
        // The original kernel process object is pinned, never reopened by PID.
        session_allowed(
            unsafe { windows::Win32::System::Threading::GetProcessId(parent) } == self.pid,
            crate::desktop_recovery::creation_time(parent).ok(),
            self.started,
            unsafe { WaitForSingleObject(parent, 0) } == WAIT_TIMEOUT,
        )
    }
}
/// Called only after deliberate confirmation, using an immutable session capability.
fn exit_owner(parent: HANDLE, authority: &Authority) {
    use std::os::windows::io::AsRawHandle;
    if !authority.valid(parent) {
        return;
    }
    unsafe {
        let _ = windows::Win32::System::Threading::SetEvent(HANDLE(authority.quit.as_raw_handle()));
    }
    // Never wait on the hotkey/recovery loop. Grace is bounded on this one worker.
    if unsafe { WaitForSingleObject(parent, 500) } == WAIT_OBJECT_0 {
        return;
    }
    if authority.valid(parent) {
        unsafe {
            let _ = TerminateProcess(parent, 0x504F41);
        }
        crate::diagnostics::metadata("emergency_exit", "confirmed owner termination requested");
    }
    // Only the existing watchdog loop observes exit and attempts exclusive recovery.
}
/// Returns only on confirmed parent exit or a wait error; no UI dispatch.
pub fn wait(parent: HANDLE, authority: Authority) -> bool {
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    };
    let authority = Arc::new(authority);
    let pid = authority.pid;
    let started = authority.started;
    let busy = Arc::new(AtomicBool::new(false));
    let logging = Arc::new(AtomicBool::new(false));
    let clock = Instant::now();
    let mut confirm = Confirm::default();
    let mut last_probe = Instant::now();
    let mut last_hung = crate::hang_capture::HungWindows::default();
    loop {
        let result =
            unsafe { MsgWaitForMultipleObjects(Some(&[parent]), false, 1000, QS_ALLINPUT) };
        if result == WAIT_OBJECT_0 {
            return true;
        }
        if result != WAIT_TIMEOUT && result.0 != WAIT_OBJECT_0.0 + 1 {
            return false;
        }
        let mut msg = MSG::default();
        // Bound each message batch so parent exit is checked even under message pressure.
        for _ in 0..32 {
            if !unsafe { PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE) }.as_bool() {
                break;
            }
            if msg.message == WM_HOTKEY
                && msg.wParam.0 == ID as usize
                && [VK_F11, VK_CONTROL, VK_MENU, VK_SHIFT]
                    .iter()
                    .all(|key| unsafe { GetAsyncKeyState(key.0 as i32) } < 0)
                && confirm.press(clock.elapsed().as_millis() as u64)
                && !busy.swap(true, Ordering::AcqRel)
            {
                use windows::Win32::{
                    Foundation::{CloseHandle, DuplicateHandle, DUPLICATE_SAME_ACCESS},
                    System::Threading::GetCurrentProcess,
                };
                let mut copy = HANDLE::default();
                if unsafe {
                    DuplicateHandle(
                        GetCurrentProcess(),
                        parent,
                        GetCurrentProcess(),
                        &mut copy,
                        0,
                        false,
                        DUPLICATE_SAME_ACCESS,
                    )
                }
                .is_err()
                {
                    busy.store(false, Ordering::Release);
                    continue;
                }
                let raw = copy.0 as usize;
                let authority = authority.clone();
                let flag = busy.clone();
                let spawned = std::thread::Builder::new()
                    .name("bloom-emergency-exit".into())
                    .spawn(move || {
                        let handle = HANDLE(raw as *mut _);
                        exit_owner(handle, &authority);
                        unsafe {
                            let _ = CloseHandle(handle);
                        }
                        flag.store(false, Ordering::Release);
                    });
                if spawned.is_err() {
                    unsafe {
                        let _ = CloseHandle(copy);
                    }
                    busy.store(false, Ordering::Release);
                }
            }
        }
        if last_probe.elapsed() >= Duration::from_secs(1) {
            let windows = crate::hang_capture::hung_windows(pid);
            let hung = windows.any();
            // A second thread that stops while one is already reported is news too.
            if hung != last_hung.any() || windows.adds_to(&last_hung) {
                last_hung = windows.clone();
                if !logging.swap(true, Ordering::AcqRel) {
                    let flag = logging.clone();
                    let spawned = std::thread::Builder::new()
                        .name("bloom-emergency-transition".into())
                        .spawn(move || {
                            crate::diagnostics::record(
                                if hung {
                                    "watchdog_parent_hung"
                                } else {
                                    "watchdog_parent_responsive"
                                },
                                "Windows hang flag changed; no automatic termination",
                            );
                            if hung {
                                crate::hang_capture::request(pid, started, windows);
                            }
                            flag.store(false, Ordering::Release);
                        });
                    if spawned.is_err() {
                        logging.store(false, Ordering::Release);
                    }
                }
            }
            last_probe = Instant::now();
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn live_session_authority_survives_shell_restoration_and_graceful_cleanup() {
        // Once bound, mutable recovery state is not an input to exit authority.
        assert!(session_allowed(true, Some(8), 8, true));
        assert!(!session_allowed(true, Some(9), 8, true));
        assert!(!session_allowed(false, Some(8), 8, true));
        assert!(!session_allowed(true, Some(8), 8, false));
        assert!(!session_allowed(true, None, 8, true));
    }
    #[test]
    fn absent_or_mismatched_initial_journal_cannot_bind_authority() {
        assert!(!authorized(true, Some(8), 8, None, true));
        assert!(!authorized(true, Some(8), 8, Some(9), true));
        assert!(crate::utils::validate_recovery_journal("", 7).is_err());
    }
    #[test]
    fn a_restart_waits_for_the_previous_guardian_to_release_the_chord() {
        let (mut attempts, mut pauses) = (0, 0);
        let key = when_free(
            || {
                attempts += 1;
                if attempts < 40 {
                    Attempt::Taken
                } else {
                    Attempt::Registered("key")
                }
            },
            || {
                pauses += 1;
                true
            },
        );
        assert_eq!(key, Ok("key"));
        assert_eq!((attempts, pauses), (40, 39));
    }
    #[test]
    fn a_lasting_collision_or_other_failure_still_refuses_takeover() {
        let mut pauses = 0;
        let collision = when_free(
            || Attempt::<()>::Taken,
            || {
                pauses += 1;
                pauses < 3
            },
        );
        assert!(collision.unwrap_err().contains("collision"));
        assert_eq!(pauses, 3);
        let failed = when_free(|| Attempt::<()>::Failed, || panic!("must not retry"));
        assert!(failed.unwrap_err().contains("unavailable"));
    }
    #[test]
    fn configured_shortcuts_are_not_overridden() {
        assert!(conflicts("Ctrl+Alt+Shift+F11"));
        assert!(conflicts("Shift+Alt+Ctrl+F11"));
        assert!(!conflicts("Ctrl+2"));
        assert!(!conflicts("Alt+1"));
        assert!(!conflicts("Ctrl+Shift+V"));
    }
    #[test]
    fn deliberate_double_press_expiry_and_debounce() {
        let mut c = Confirm::default();
        assert!(!c.press(0));
        assert!(!c.press(20));
        assert!(c.press(400));
        assert!(!c.press(900));
        assert!(!c.press(5000));
        assert!(c.press(5400));
    }
    #[test]
    fn force_requires_confirmation_and_exact_live_journal_owner() {
        assert!(authorized(true, Some(8), 8, Some(8), true));
        for (confirmed, actual, journal, alive) in [
            (false, Some(8), Some(8), true),
            (true, Some(9), Some(8), true),
            (true, Some(8), None, true),
            (true, Some(8), Some(9), true),
            (true, Some(8), Some(8), false),
        ] {
            assert!(!authorized(confirmed, actual, 8, journal, alive));
        }
    }
}
