//! A material capability, not a saved Windows or application preference.
#[tauri::command]
pub fn frost_material(window: tauri::WebviewWindow) -> Result<bool, String> {
    if !material_eligible(window.label()) {
        // Acrylic paints the complete HWND, not the DOM silhouette. Oversized
        // edge/overlay hosts must retain per-pixel alpha and existing hit tests.
        return Ok(false);
    }
    #[cfg(test)]
    {
        let _ = window;
        Ok(false)
    }
    #[cfg(not(test))]
    {
        let applied =
            native_material_available() && window_vibrancy::apply_acrylic(&window, None).is_ok();
        if applied {
            round_corners(&window);
        }
        Ok(applied)
    }
}

/// Acrylic fills the window up to the corner Windows gives it, 8px at most.
/// frost.css draws the panel with the same corner, so none shows outside it.
#[cfg(not(test))]
fn round_corners(window: &tauri::WebviewWindow) {
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
    };
    if let Ok(hwnd) = window.hwnd() {
        let _ = unsafe {
            DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &DWMWCP_ROUND as *const _ as *const _,
                std::mem::size_of_val(&DWMWCP_ROUND) as u32,
            )
        };
    }
}

#[cfg(not(test))]
fn native_material_available() -> bool {
    use windows::{
        core::w,
        Win32::{Graphics::Dwm::DwmIsCompositionEnabled, System::Registry::*},
    };
    unsafe {
        if !DwmIsCompositionEnabled().is_ok_and(|enabled| enabled.as_bool()) {
            return false;
        }
        let mut key = HKEY::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
            Some(0),
            KEY_READ,
            &mut key,
        )
        .0 == 0
        {
            let mut enabled = 1u32;
            let mut size = 4u32;
            let result = RegQueryValueExW(
                key,
                w!("EnableTransparency"),
                None,
                None,
                Some(&mut enabled as *mut _ as *mut u8),
                Some(&mut size),
            );
            let _ = RegCloseKey(key);
            if result.0 == 0 && size == 4 && enabled == 0 {
                return false;
            }
        }
        true
    }
}

/// Only bounded, full-surface panels may opt into whole-HWND Acrylic.
fn material_eligible(label: &str) -> bool {
    matches!(label, "settings" | "launcher")
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn oversized_transparent_hosts_never_receive_native_backdrops() {
        for label in [
            "main",
            "dock",
            "overlay",
            "dock-secondary",
            "main-secondary",
            "dock-display-2",
            "notch-display-2",
            "main-display-2",
            "overlay-display-2",
            "unknown",
        ] {
            assert!(!material_eligible(label), "{label}");
        }
        assert!(material_eligible("settings"));
        assert!(material_eligible("launcher"));
    }
}
