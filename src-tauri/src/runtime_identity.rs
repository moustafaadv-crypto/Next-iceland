//! Next owns separate settings and IPC names, but shares the legacy shell
//! ownership mutex so two Bloom taskbar replacements cannot run together.
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::sync::Mutex;
use windows::core::PCWSTR;
use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
use windows::Win32::System::Threading::{
    CreateEventW, CreateMutexW, OpenEventW, SetEvent, EVENT_MODIFY_STATE,
};

pub const APP_ID: &str = "com.bloomcustom.next";
pub const APP_NAME: &str = "Bloom Next";
pub const EXECUTABLE_NAME: &str = "bloom-next.exe";
pub const INSTANCE_MUTEX: &str = "BloomNextSingleInstance";
pub const SETTINGS_EVENT: &str = "BloomNextOpenSettings";
const DESKTOP_MUTEX: &str = "BloomSingleInstance";
static OWNERSHIP: Mutex<Option<Ownership>> = Mutex::new(None);

/// The person's own choice of Start with Windows. Windows' entry alone is not
/// enough: the uninstaller that an upgrade runs deletes it.
const AUTOSTART_KEY: &str = "bloom-autostart";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum AutostartStep {
    Leave,
    Remember,
    Enable,
    Disable,
}

/// `registered` is Windows' own entry and `blocked` a disable in Task Manager,
/// which is never undone here. On is the default; only a saved off keeps it off.
fn autostart_step(
    choice: Option<&str>,
    registered: bool,
    blocked: bool,
    imported: bool,
) -> AutostartStep {
    match choice {
        None | Some("true") if !registered && !blocked => AutostartStep::Enable,
        None if registered && !blocked => AutostartStep::Remember,
        Some("false") if registered && imported => AutostartStep::Disable,
        _ => AutostartStep::Leave,
    }
}

/// Windows marks a disabled startup entry with an odd first byte and the time.
fn startup_entry_blocked(entry: &[u8]) -> bool {
    entry.first().is_some_and(|flags| flags & 1 == 1)
        || entry.len() >= 8 && entry[entry.len() - 8..].iter().any(|byte| *byte != 0)
}

/// (Windows has the entry, Task Manager disabled it). Only reads.
fn startup_entry() -> (bool, bool) {
    use windows::core::w;
    use windows::Win32::Foundation::{ERROR_MORE_DATA, ERROR_SUCCESS};
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_ANY};
    let name = wide(APP_NAME);
    let name = PCWSTR(name.as_ptr());
    let mut approved = [0u8; 64];
    let mut size = approved.len() as u32;
    unsafe {
        let registered = RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
            name,
            RRF_RT_ANY,
            None,
            None,
            None,
        );
        let read = RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run"),
            name,
            RRF_RT_ANY,
            None,
            Some(approved.as_mut_ptr().cast()),
            Some(&mut size),
        );
        let size = if read == ERROR_SUCCESS { size } else { 0 };
        (
            registered == ERROR_SUCCESS || registered == ERROR_MORE_DATA,
            startup_entry_blocked(&approved[..(size as usize).min(approved.len())]),
        )
    }
}

/// Turns Start with Windows on by default, puts it back after an upgrade
/// removed it, or remembers an
/// entry from before the choice was saved. `imported` also follows a saved off.
/// Reads the registry and may write settings, so not for the UI thread.
pub fn follow_autostart_choice(app: &tauri::AppHandle, imported: bool) {
    use tauri_plugin_autostart::ManagerExt;
    // A development build shares the settings and must not register itself.
    if cfg!(debug_assertions) {
        return;
    }
    let choice = crate::utils::get_setting_str(app, AUTOSTART_KEY);
    let (registered, blocked) = startup_entry();
    let step = autostart_step(choice.as_deref(), registered, blocked, imported);
    let result = match step {
        AutostartStep::Leave => return,
        AutostartStep::Remember => {
            crate::commands::save_setting(app.clone(), AUTOSTART_KEY.into(), "true".into())
        }
        AutostartStep::Enable => app.autolaunch().enable().map_err(|e| e.to_string()),
        AutostartStep::Disable => app.autolaunch().disable().map_err(|e| e.to_string()),
    };
    crate::diagnostics::record("autostart", &format!("{step:?} ok={}", result.is_ok()));
}

fn wide(name: &str) -> Vec<u16> {
    name.encode_utf16().chain(std::iter::once(0)).collect()
}

fn owned(handle: HANDLE) -> OwnedHandle {
    // Create/Open APIs transfer one valid, non-inheritable handle to us.
    unsafe { OwnedHandle::from_raw_handle(handle.0) }
}

fn create_mutex(name: &str) -> Result<(OwnedHandle, bool), String> {
    let name = wide(name);
    let (result, error) = unsafe {
        // This is an existence reservation, never a waited/thread-owned mutex.
        let result = CreateMutexW(None, false, PCWSTR(name.as_ptr()));
        (result, GetLastError())
    };
    let handle =
        result.map_err(|error| format!("Could not reserve the desktop for Bloom Next: {error}"))?;
    Ok((owned(handle), error == ERROR_ALREADY_EXISTS))
}

fn claim_named_mutex(name: &str) -> Result<OwnedHandle, String> {
    let (handle, exists) = create_mutex(name)?;
    if exists {
        return Err("Another Bloom version is already running. Quit it from its tray menu before starting Bloom Next. Your current version has not been changed.".into());
    }
    Ok(handle)
}

struct Ownership {
    event: Option<OwnedHandle>,
    instance: Option<OwnedHandle>,
    desktop: Option<OwnedHandle>,
}

impl Ownership {
    fn acquire(instance: &str, event: &str, desktop: &str) -> Result<Option<Self>, String> {
        let (instance, exists) = create_mutex(instance)?;
        if exists {
            let event = wide(event);
            // Preserve Next's second-instance settings signal. Failure to signal
            // never permits the rejected process to continue starting services.
            if let Ok(event) =
                unsafe { OpenEventW(EVENT_MODIFY_STATE, false, PCWSTR(event.as_ptr())) }
            {
                let event = owned(event);
                unsafe {
                    let _ = SetEvent(HANDLE(event.as_raw_handle()));
                }
            }
            return Ok(None);
        }

        let event = wide(event);
        let event = owned(
            unsafe { CreateEventW(None, false, false, PCWSTR(event.as_ptr())) }
                .map_err(|error| format!("Could not create the Next settings event: {error}"))?,
        );
        let desktop = claim_named_mutex(desktop)?;
        // Locals are RAII-owned: every failure above closes earlier acquisitions.
        Ok(Some(Self {
            event: Some(event),
            instance: Some(instance),
            desktop: Some(desktop),
        }))
    }

    fn release(&mut self) {
        // Wake the duplicate-owning waiter so shutdown needs no polling timer.
        if let Some(event) = &self.event {
            unsafe {
                let _ = SetEvent(HANDLE(event.as_raw_handle()));
            }
        }
        self.event.take();
        self.instance.take();
        // Release the shared reservation last, after Next's own names.
        self.desktop.take();
    }
}

impl Drop for Ownership {
    fn drop(&mut self) {
        self.release();
    }
}

/// Held across build/run; unwinding or early return also releases the names.
pub struct OwnershipGuard;

impl Drop for OwnershipGuard {
    fn drop(&mut self) {
        release();
    }
}

pub fn acquire() -> Result<Option<OwnershipGuard>, String> {
    let mut ownership = OWNERSHIP.lock().map_err(|error| error.to_string())?;
    if ownership.is_some() {
        return Err("Next ownership is already initialized.".into());
    }
    *ownership = Ownership::acquire(INSTANCE_MUTEX, SETTINGS_EVENT, DESKTOP_MUTEX)?;
    Ok(ownership.as_ref().map(|_| OwnershipGuard))
}

// A preparation worker retains the reservation until its bounded work ends.
pub fn duplicate_desktop_reservation() -> Result<OwnedHandle, String> {
    OWNERSHIP
        .lock()
        .map_err(|_| "Desktop reservation unavailable")?
        .as_ref()
        .and_then(|owner| owner.desktop.as_ref())
        .ok_or("Desktop reservation unavailable")?
        .try_clone()
        .map_err(|_| "Desktop reservation duplication failed".into())
}

pub fn settings_event() -> Result<OwnedHandle, String> {
    let ownership = OWNERSHIP.lock().map_err(|error| error.to_string())?;
    ownership
        .as_ref()
        .and_then(|owner| owner.event.as_ref())
        .ok_or_else(|| "Next ownership has not been acquired.".to_string())?
        .try_clone()
        .map_err(|error| error.to_string())
}

pub fn release() {
    crate::state::SHUTTING_DOWN.store(true, std::sync::atomic::Ordering::Relaxed);
    // Recover a poisoned lock for cleanup; take makes repeated cleanup harmless.
    OWNERSHIP
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .take();
}

/// Reserve the same existence gate as every legitimate Bloom desktop owner.
/// Recovery never runs concurrently with a new owner; no thread-owned wait.
pub fn recovery_reservation() -> Result<OwnedHandle, String> {
    claim_named_mutex(DESKTOP_MUTEX)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use windows::Win32::Foundation::GetHandleInformation;
    use windows::Win32::System::Threading::WaitForSingleObject;

    static NEXT_TEST: AtomicUsize = AtomicUsize::new(0);

    #[test]
    fn start_with_windows_is_on_until_the_user_turns_it_off() {
        use AutostartStep::*;
        let at_startup = |choice, registered, blocked| {
            autostart_step(choice, registered, blocked, false)
        };
        // An upgrade removed the entry.
        assert_eq!(at_startup(Some("true"), false, false), Enable);
        assert_eq!(at_startup(Some("true"), true, false), Leave);
        // Turned on before the choice was saved.
        assert_eq!(at_startup(None, true, false), Remember);
        // On is the default (owner, 2027-01-02); a saved off stays off.
        assert_eq!(at_startup(None, false, false), Enable);
        assert_eq!(at_startup(Some("false"), false, false), Leave);
        assert_eq!(at_startup(Some("false"), true, false), Leave);
        // Disabled in Task Manager.
        for choice in [None, Some("true"), Some("false")] {
            for registered in [false, true] {
                assert_eq!(at_startup(choice, registered, true), Leave);
            }
        }
        // A settings file brought back: its off counts as well as its on.
        assert_eq!(autostart_step(Some("false"), true, false, true), Disable);
        assert_eq!(autostart_step(Some("false"), false, false, true), Leave);
        assert_eq!(autostart_step(Some("true"), false, false, true), Enable);
        assert_eq!(autostart_step(Some("true"), false, true, true), Leave);
        assert_eq!(autostart_step(None, false, false, true), Enable);
    }

    #[test]
    fn a_task_manager_disable_is_recognized() {
        assert!(!startup_entry_blocked(&[]));
        assert!(!startup_entry_blocked(&[2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
        assert!(startup_entry_blocked(&[3, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8]));
        assert!(startup_entry_blocked(&[3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
    }

    fn names() -> [String; 3] {
        let id = NEXT_TEST.fetch_add(1, Ordering::Relaxed);
        ["instance", "event", "desktop"]
            .map(|kind| format!("BloomNextM0Test-{}-{id}-{kind}", std::process::id()))
    }

    fn event(name: &str) -> OwnedHandle {
        let name = wide(name);
        owned(unsafe { CreateEventW(None, false, false, PCWSTR(name.as_ptr())) }.unwrap())
    }

    fn acquire(names: &[String; 3]) -> Result<Option<Ownership>, String> {
        Ownership::acquire(&names[0], &names[1], &names[2])
    }

    fn assert_available(names: &[String; 3]) {
        let _instance = claim_named_mutex(&names[0]).unwrap();
        let _desktop = claim_named_mutex(&names[2]).unwrap();
        // A mutex at the event name proves no previous event handle leaked.
        let _event_name = claim_named_mutex(&names[1]).unwrap();
    }

    #[test]
    fn failed_instance_acquisition_never_reaches_desktop_or_services() {
        let names = names();
        let collision = event(&names[0]);
        let mut services_started = false;
        let result = acquire(&names).map(|lease| {
            if lease.is_some() {
                services_started = true;
            }
        });
        assert!(result.is_err());
        assert!(!services_started);
        let _desktop = claim_named_mutex(&names[2]).unwrap();
        drop(collision);
        let _instance = claim_named_mutex(&names[0]).unwrap();
    }

    #[test]
    fn event_creation_failure_cleans_up_the_partial_instance() {
        let names = names();
        let collision = claim_named_mutex(&names[1]).unwrap();
        assert!(acquire(&names).is_err());
        let _instance = claim_named_mutex(&names[0]).unwrap();
        let _desktop = claim_named_mutex(&names[2]).unwrap();
        drop(collision);
    }

    #[test]
    fn existing_desktop_owner_rejects_startup_and_cleans_up_next_names() {
        let names = names();
        let owner = claim_named_mutex(&names[2]).unwrap();
        let mut services_started = false;
        assert!(acquire(&names)
            .map(|lease| {
                if lease.is_some() {
                    services_started = true;
                }
            })
            .is_err());
        assert!(!services_started);
        assert!(claim_named_mutex(&names[2]).is_err());
        drop(owner);
        assert_available(&names);
    }

    #[test]
    fn desktop_api_failure_also_cleans_up_partial_resources() {
        let names = names();
        let collision = event(&names[2]);
        assert!(acquire(&names).is_err());
        drop(collision);
        assert_available(&names);
    }

    #[test]
    fn second_next_instance_signals_settings_without_taking_the_desktop() {
        let names = names();
        let first = acquire(&names).unwrap().unwrap();
        assert!(acquire(&names).unwrap().is_none());
        let event = HANDLE(first.event.as_ref().unwrap().as_raw_handle());
        assert_eq!(
            unsafe { WaitForSingleObject(event, 0) },
            windows::Win32::Foundation::WAIT_OBJECT_0
        );
        assert!(claim_named_mutex(&names[2]).is_err());
        drop(first);
        assert_available(&names);
    }

    #[test]
    fn repeated_cleanup_cannot_close_a_newly_allocated_handle() {
        let names = names();
        let mut lease = acquire(&names).unwrap().unwrap();
        lease.release();
        let sentinel = event(&format!("{}-sentinel", names[1]));
        lease.release();
        drop(lease);
        let mut flags = 0;
        assert!(
            unsafe { GetHandleInformation(HANDLE(sentinel.as_raw_handle()), &mut flags) }.is_ok()
        );
        assert_available(&names);
    }

    #[test]
    fn restart_handoff_releases_names_once_and_rejects_a_competing_owner() {
        let names = names();
        let mut old = acquire(&names).unwrap().unwrap();
        old.release();
        let replacement = acquire(&names).unwrap().unwrap();
        // Late cleanup of the previous lease must not close replacement handles.
        old.release();
        drop(old);
        assert!(acquire(&names).unwrap().is_none());
        drop(replacement);
        let competitor = claim_named_mutex(&names[2]).unwrap();
        assert!(acquire(&names).is_err());
        drop(competitor);
        assert_available(&names);
    }

    #[test]
    fn failed_initializer_unwinds_and_releases_the_owned_names() {
        let names = names();
        let result = std::panic::catch_unwind(|| {
            let _lease = acquire(&names).unwrap().unwrap();
            panic!("isolated initializer failure; no shell services were started");
        });
        assert!(result.is_err());
        assert_available(&names);
    }

    #[test]
    fn waiter_uses_a_duplicate_that_outlives_the_ownership_handle() {
        let names = names();
        let lease = acquire(&names).unwrap().unwrap();
        let duplicate = lease.event.as_ref().unwrap().try_clone().unwrap();
        let thread = std::thread::spawn(move || {
            assert_eq!(
                unsafe { WaitForSingleObject(HANDLE(duplicate.as_raw_handle()), 5_000) },
                windows::Win32::Foundation::WAIT_OBJECT_0
            );
        });
        drop(lease);
        thread.join().unwrap();
        assert_available(&names);
    }

    #[test]
    fn identity_matches_config_and_keeps_the_stable_profile_separate() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["identifier"], APP_ID);
        assert_eq!(config["productName"], APP_NAME);
        assert_ne!(APP_ID, "com.bloomcustom.desktop");
        assert_ne!(INSTANCE_MUTEX, "BloomSingleInstance");
        assert_ne!(SETTINGS_EVENT, "BloomOpenSettings");
        assert_eq!(config["bundle"]["active"], false);
        assert_eq!(config["plugins"]["updater"]["active"], false);
        assert_eq!(
            config["plugins"]["updater"]["endpoints"]
                .as_array()
                .unwrap()
                .len(),
            0
        );
    }

    #[test]
    fn preparing_worker_keeps_reservation_until_its_cleanup_finishes() {
        let names = names();
        let owner = acquire(&names).unwrap().unwrap();
        let worker = owner.desktop.as_ref().unwrap().try_clone().unwrap();
        drop(owner);
        assert!(claim_named_mutex(&names[2]).is_err());
        drop(worker);
        assert_available(&names);
    }

    #[test]
    fn recovery_and_replacement_owner_cannot_overlap() {
        let names = names();
        let recovery = claim_named_mutex(&names[2]).unwrap();
        assert!(
            acquire(&names).is_err(),
            "replacement must not start during recovery"
        );
        drop(recovery);
        let replacement = acquire(&names).unwrap().unwrap();
        assert!(
            claim_named_mutex(&names[2]).is_err(),
            "recovery must not alter a live owner's desktop"
        );
        drop(replacement);
        assert_available(&names);
    }

    #[test]
    fn desktop_claim_refuses_an_existing_owner_and_can_be_released() {
        // Unique test mutex only; never opens the user's real Bloom mutex.
        let name = format!(
            "BloomNextIsolationTest-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let first = claim_named_mutex(&name).unwrap();
        assert!(claim_named_mutex(&name).is_err());
        drop(first);
        let _next = claim_named_mutex(&name).unwrap();
    }
}
