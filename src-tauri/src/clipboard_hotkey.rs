//! Clipboard registration lives on the existing Launcher hotkey owner thread.
use crate::hotkey::{Config, Shortcut};
use std::sync::Mutex;
static NEXT_ID: Mutex<i32> = Mutex::new(0x8000);
fn next_id() -> Result<i32, String> {
    let mut next = NEXT_ID
        .lock()
        .map_err(|_| "Clipboard registration identifiers unavailable.")?;
    if *next >= 0xbfff {
        return Err("Clipboard registration identifiers exhausted; restart Bloom Next.".into());
    }
    let id = *next;
    *next += 1;
    Ok(id)
}
use tauri::{AppHandle, Manager, WebviewWindow};
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub enabled: bool,
    pub shortcut: String,
    pub active: bool,
    pub error: Option<String>,
}
static ACTIVE: Mutex<Option<(i32, Shortcut)>> = Mutex::new(None);
static STATUS: Mutex<Status> = Mutex::new(Status {
    enabled: false,
    shortcut: String::new(),
    active: false,
    error: None,
});
pub fn status() -> Status {
    let mut s = STATUS.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if s.shortcut.is_empty() {
        s.shortcut = "Ctrl+Shift+V".into();
    }
    s
}
#[cfg(not(test))]
fn register(id: i32, key: &Shortcut) -> Result<(), String> {
    use windows::Win32::UI::Input::KeyboardAndMouse::*;
    unsafe {
        RegisterHotKey(
            None,
            id,
            HOT_KEY_MODIFIERS(key.modifiers) | MOD_NOREPEAT,
            key.key,
        )
    }
    .map_err(|_| "Clipboard shortcut is already in use. Choose another combination.".into())
}
#[cfg(test)]
fn register(_: i32, _: &Shortcut) -> Result<(), String> {
    Err("Native hotkeys disabled in tests.".into())
}
#[cfg(not(test))]
fn unregister(id: i32) -> Result<(), String> {
    unsafe { windows::Win32::UI::Input::KeyboardAndMouse::UnregisterHotKey(None, id) }
        .map_err(|_| "Could not release Clipboard shortcut.".into())
}
#[cfg(test)]
fn unregister(_: i32) -> Result<(), String> {
    Err("Native hotkeys disabled in tests.".into())
}
fn save(app: &AppHandle, config: &Config) -> Result<(), String> {
    let _guard = crate::state::SETTINGS_FILE_LOCK
        .lock()
        .map_err(|_| "Settings unavailable.")?;
    let path = app
        .path()
        .app_config_dir()
        .map_err(|_| "Settings unavailable.")?
        .join("settings.json");
    let mut settings = crate::utils::read_settings_file(&path)?;
    settings.insert(
        "bloom-clipboard-hotkey-enabled".into(),
        config.enabled.to_string().into(),
    );
    settings.insert(
        "bloom-clipboard-hotkey".into(),
        config.shortcut.clone().into(),
    );
    crate::utils::write_settings_file(&path, &settings)?;
    crate::utils::replace_settings_cache(settings);
    Ok(())
}
pub fn apply(app: &AppHandle, config: Config, persist: bool) -> Result<(), String> {
    let parsed = match crate::hotkey::parse(&config.shortcut) {
        Ok(parsed) => parsed,
        Err(_) if !config.enabled => crate::hotkey::parse(&status().shortcut)
            .unwrap_or_else(|_| crate::hotkey::parse("Ctrl+Shift+V").unwrap()),
        Err(e) => return Err(e),
    };
    let config = Config {
        enabled: config.enabled,
        shortcut: parsed.text.clone(),
    };
    let mut active = ACTIVE.lock().map_err(|_| "Clipboard hotkey unavailable.")?;
    let old = active.clone();
    if config.enabled && old.as_ref().is_some_and(|(_, key)| key == &parsed) {
        if persist {
            save(app, &config)?;
        }
        return Ok(());
    }
    let next_id = if config.enabled { next_id()? } else { 0 };
    if config.enabled {
        register(next_id, &parsed)?;
    }
    if let Some((id, _)) = &old {
        if let Err(e) = unregister(*id) {
            if config.enabled {
                let _ = unregister(next_id);
            }
            return Err(e);
        }
    }
    if persist {
        if let Err(e) = save(app, &config) {
            if config.enabled {
                let _ = unregister(next_id);
            }
            if let Some((id, key)) = &old {
                if register(*id, key).is_err() {
                    *active = None;
                    let mut s = STATUS.lock().unwrap_or_else(|e| e.into_inner());
                    s.active = false;
                    s.error = Some(
                        "Shortcut save failed and previous registration could not be restored."
                            .into(),
                    );
                }
            }
            return Err(e);
        }
    }
    *active = if config.enabled {
        Some((next_id, parsed.clone()))
    } else {
        None
    };
    *STATUS.lock().unwrap_or_else(|e| e.into_inner()) = Status {
        enabled: config.enabled,
        shortcut: parsed.text,
        active: config.enabled,
        error: None,
    };
    Ok(())
}
pub fn restore(app: &AppHandle) {
    let config = Config {
        enabled: crate::utils::get_setting_str(app, "bloom-clipboard-hotkey-enabled").as_deref()
            == Some("true"),
        shortcut: crate::utils::get_setting_str(app, "bloom-clipboard-hotkey")
            .unwrap_or_else(|| "Ctrl+Shift+V".into()),
    };
    if let Err(error) = apply(app, config.clone(), false) {
        *STATUS.lock().unwrap_or_else(|e| e.into_inner()) = Status {
            enabled: config.enabled,
            shortcut: config.shortcut,
            active: false,
            error: Some(error),
        };
    }
}
pub fn pressed(id: i32, modifiers: u32, key: u32) -> bool {
    ACTIVE.lock().is_ok_and(|a| {
        a.as_ref().is_some_and(|(registered, s)| {
            *registered == id && s.modifiers == modifiers && s.key == key
        })
    })
}
pub fn shutdown() {
    if let Ok(mut a) = ACTIVE.lock() {
        if let Some((id, _)) = a.take() {
            let _ = unregister(id);
        }
    }
}
#[tauri::command]
pub fn clipboard_hotkey_status(window: WebviewWindow) -> Result<Status, String> {
    if window.label() != "settings" {
        return Err("Only Settings may configure Clipboard shortcuts.".into());
    }
    Ok(status())
}
#[tauri::command]
pub async fn clipboard_hotkey_configure(
    window: WebviewWindow,
    config: Config,
) -> Result<Status, String> {
    if window.label() != "settings" {
        return Err("Only Settings may configure Clipboard shortcuts.".into());
    }
    crate::hotkey_service::apply_clipboard(config).await?;
    Ok(status())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn default_is_off_and_native_registration_is_rejected() {
        assert!(!status().enabled);
        assert!(!status().active);
        assert!(register(0x8000, &crate::hotkey::parse("Ctrl+Shift+V").unwrap()).is_err());
    }
}

#[cfg(test)]
mod identity_tests {
    use super::*;
    #[test]
    fn registration_ids_are_monotonic_and_outside_the_launcher_range() {
        let a = next_id().unwrap();
        let b = next_id().unwrap();
        assert!(a > crate::hotkey::MAX_LAUNCHER_HOTKEY_ID);
        assert!(b > a);
        assert!(b <= 0xbfff);
        assert!(!pressed(a, 6, 0x56));
    }
}
