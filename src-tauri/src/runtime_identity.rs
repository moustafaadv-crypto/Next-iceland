//! Next owns separate settings and IPC names, but shares the legacy shell
//! ownership mutex so two Bloom taskbar replacements cannot run together.
use std::sync::atomic::{AtomicIsize, Ordering};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
use windows::Win32::System::Threading::CreateMutexW;

pub const APP_ID: &str = "com.bloomcustom.next";
pub const APP_NAME: &str = "Bloom Next";
pub const EXECUTABLE_NAME: &str = "bloom-next.exe";
pub const INSTANCE_MUTEX: &str = "BloomNextSingleInstance";
pub const SETTINGS_EVENT: &str = "BloomNextOpenSettings";
static DESKTOP_OWNER: AtomicIsize = AtomicIsize::new(0);

fn claim_named_mutex(name: PCWSTR) -> Result<HANDLE, String> {
    let (result, error) = unsafe {
        let result = CreateMutexW(None, false, name);
        (result, GetLastError())
    };
    let handle =
        result.map_err(|error| format!("Could not reserve the desktop for Bloom Next: {error}"))?;
    if error == ERROR_ALREADY_EXISTS {
        unsafe {
            let _ = CloseHandle(handle);
        }
        return Err("Another Bloom version is already running. Quit it from its tray menu before starting Bloom Next. Your current version has not been changed.".into());
    }
    Ok(handle)
}

pub fn claim_desktop() -> Result<(), String> {
    let handle = claim_named_mutex(w!("BloomSingleInstance"))?;
    DESKTOP_OWNER.store(handle.0 as isize, Ordering::Release);
    Ok(())
}

pub fn release_desktop() {
    let raw = DESKTOP_OWNER.swap(0, Ordering::AcqRel);
    if raw != 0 {
        unsafe {
            let _ = CloseHandle(HANDLE(raw as *mut _));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
        let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
        let name = PCWSTR(wide.as_ptr());
        let first = claim_named_mutex(name).unwrap();
        assert!(claim_named_mutex(name).is_err());
        unsafe {
            CloseHandle(first).unwrap();
        }
        let next = claim_named_mutex(name).unwrap();
        unsafe {
            CloseHandle(next).unwrap();
        }
    }
}
