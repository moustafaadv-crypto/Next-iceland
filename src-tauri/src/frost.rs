//! A material capability, not a saved Windows or application preference.
#[tauri::command]
pub fn frost_material(window: tauri::WebviewWindow) -> Result<bool, String> {
    let label = window.label();
    if ![
        "main",
        "dock",
        "overlay",
        "settings",
        "launcher",
        "clipboard",
        "dock-secondary",
        "main-secondary",
    ]
    .contains(&label)
        && !label.starts_with("dock-display-")
        && !label.starts_with("notch-display-")
        && !label.starts_with("main-display-")
        && !label.starts_with("overlay-display-")
    {
        return Err("Unknown Frost surface.".into());
    }
    #[cfg(test)]
    {
        let _ = window;
        Ok(false)
    }
    #[cfg(not(test))]
    {
        Ok(native_material_available() && window_vibrancy::apply_acrylic(&window, None).is_ok())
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
