//! Windows' own blur (Acrylic) behind Settings and the Launcher, whose window
//! also holds Clipboard. Windows paints it over the complete window, up to
//! corners of 8px, so only a window that is one full panel may have it: on the oversized transparent Notch, Dock and Overlay
//! windows it earlier showed as grey rectangles.
use windows::core::w;
use windows::Win32::Foundation::{ERROR_SUCCESS, HWND};
use windows::Win32::Graphics::Dwm::{
    DwmIsCompositionEnabled, DwmSetWindowAttribute, DWMSBT_TRANSIENTWINDOW,
    DWMWA_SYSTEMBACKDROP_TYPE, DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWCP_ROUND, DWMWINDOWATTRIBUTE,
};
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};

/// Returns whether the blur is on. Without it the panel keeps its own look.
#[tauri::command]
pub fn native_blur(window: tauri::WebviewWindow, dark: bool) -> bool {
    eligible(window.label()) && window.hwnd().is_ok_and(|hwnd| apply(hwnd, dark))
}

fn eligible(label: &str) -> bool {
    matches!(label, "settings" | "launcher")
}

unsafe fn set<T>(hwnd: HWND, attribute: DWMWINDOWATTRIBUTE, value: T) -> bool {
    let size = std::mem::size_of::<T>() as u32;
    DwmSetWindowAttribute(hwnd, attribute, &value as *const T as *const _, size).is_ok()
}

/// The backdrop exists from Windows 11 22H2; older versions refuse it.
pub fn apply(hwnd: HWND, dark: bool) -> bool {
    unsafe {
        if !transparency_on() || !DwmIsCompositionEnabled().is_ok_and(|on| on.as_bool()) {
            return false;
        }
        set(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, i32::from(dark));
        set(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, DWMSBT_TRANSIENTWINDOW)
            && set(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND)
    }
}

/// Transparency effects in Windows settings. On unless switched off.
pub fn transparency_on() -> bool {
    let mut value = 1u32;
    let mut size = std::mem::size_of::<u32>() as u32;
    let read = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
            w!("EnableTransparency"),
            RRF_RT_REG_DWORD,
            None,
            Some((&mut value as *mut u32).cast()),
            Some(&mut size),
        )
    };
    read != ERROR_SUCCESS || value != 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_full_panel_windows_get_the_native_blur() {
        assert!(eligible("settings"));
        assert!(eligible("launcher"));
        for label in [
            "main",
            "dock",
            "overlay",
            "clipboard",
            "main-secondary",
            "dock-secondary",
            "dock-display-3",
            "unknown",
        ] {
            assert!(!eligible(label), "{label}");
        }
    }
}
