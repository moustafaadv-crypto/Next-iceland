//! Optional copies of the notch and dock on a second display.
//! The primary windows continue to own global hooks and system state.
use std::{
    collections::HashSet,
    sync::{
        atomic::{AtomicBool, Ordering},
        LazyLock, Mutex,
    },
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, WebviewWindowBuilder};

static SYNC_LOCK: Mutex<()> = Mutex::new(());
static APPBARS: LazyLock<Mutex<HashSet<isize>>> = LazyLock::new(|| Mutex::new(HashSet::new()));
static SECONDARY_BOUNDS: Mutex<Option<(i32, i32, i32, i32)>> = Mutex::new(None);
static SECONDARY_FULLSCREEN: AtomicBool = AtomicBool::new(false);
static SECONDARY_TOP_HOVER: AtomicBool = AtomicBool::new(false);
static SECONDARY_BOTTOM_HOVER: AtomicBool = AtomicBool::new(false);

pub fn set_secondary_fullscreen(app: &AppHandle, active: bool) {
    if SECONDARY_FULLSCREEN.swap(active, Ordering::Relaxed) != active {
        let _ = app.emit("secondary-fullscreen-change", active);
        if !active {
            SECONDARY_TOP_HOVER.store(false, Ordering::Relaxed);
            SECONDARY_BOTTOM_HOVER.store(false, Ordering::Relaxed);
            let _ = app.emit("secondary-notch-edge-hover", false);
            let _ = app.emit("secondary-dock-edge-hover", false);
        }
    }
}

pub fn update_cursor(app: &AppHandle, cursor: windows::Win32::Foundation::POINT) {
    if !SECONDARY_FULLSCREEN.load(Ordering::Relaxed) {
        return;
    }
    let bounds = *SECONDARY_BOUNDS
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    let Some((x, y, width, height)) = bounds else {
        return;
    };
    let within = cursor.x >= x && cursor.x < x + width;
    let top = within && cursor.y >= y && cursor.y <= y + 8;
    let bottom = within && cursor.y >= y + height - 9 && cursor.y < y + height;
    if SECONDARY_TOP_HOVER.swap(top, Ordering::Relaxed) != top {
        if top {
            if let Some(hwnd) = app
                .get_webview_window("main-secondary")
                .and_then(|w| w.hwnd().ok())
            {
                crate::utils::re_assert_topmost(hwnd);
            }
        }
        let _ = app.emit("secondary-notch-edge-hover", top);
    }
    if SECONDARY_BOTTOM_HOVER.swap(bottom, Ordering::Relaxed) != bottom {
        if bottom {
            if let Some(hwnd) = app
                .get_webview_window("dock-secondary")
                .and_then(|w| w.hwnd().ok())
            {
                crate::utils::re_assert_topmost(hwnd);
            }
        }
        let _ = app.emit("secondary-dock-edge-hover", bottom);
    }
}

fn both(app: &AppHandle, kind: &str) -> bool {
    crate::utils::get_setting_str(app, &format!("bloom-{kind}-displays")).as_deref() == Some("both")
}

fn second_monitor(app: &AppHandle) -> Option<tauri::Monitor> {
    let primary = app.primary_monitor().ok().flatten()?;
    app.available_monitors().ok()?.into_iter().find(|monitor| {
        monitor.position() != primary.position() || monitor.size() != primary.size()
    })
}

fn ensure_window(
    app: &AppHandle,
    template: &str,
    label: &str,
    monitor: &tauri::Monitor,
) -> Result<WebviewWindow, String> {
    if let Some(window) = app.get_webview_window(label) {
        return Ok(window);
    }
    let mut config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == template)
        .ok_or_else(|| format!("Missing {template} window template"))?
        .clone();
    config.label = label.to_string();
    config.visible = false;
    config.x = Some(monitor.position().x as f64);
    config.y = Some(monitor.position().y as f64);
    config.width = monitor.size().width as f64 / monitor.scale_factor();
    let window = WebviewWindowBuilder::from_config(app, &config)
        .map_err(|error| error.to_string())?
        .build()
        .map_err(|error| error.to_string())?;
    // Window regions keep transparent areas click-through; painted controls on
    // the secondary display must remain interactive without the primary hook.
    let _ = window.set_ignore_cursor_events(false);
    Ok(window)
}

fn unregister(window: &WebviewWindow) {
    if let Ok(hwnd) = window.hwnd() {
        let handle = hwnd.0 as isize;
        if APPBARS
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .remove(&handle)
        {
            crate::services::unregister_appbar_native(hwnd);
        }
    }
}

fn reserve_edge(window: &WebviewWindow, monitor: &tauri::Monitor, top: bool, pixels: i32) {
    let Ok(hwnd) = window.hwnd() else { return };
    unsafe {
        use windows::Win32::Foundation::RECT;
        use windows::Win32::UI::Shell::{
            SHAppBarMessage, ABE_BOTTOM, ABE_TOP, ABM_NEW, ABM_QUERYPOS, ABM_SETPOS, APPBARDATA,
        };
        use windows::Win32::UI::WindowsAndMessaging::RegisterWindowMessageW;
        let position = monitor.position();
        let size = monitor.size();
        let mut data = APPBARDATA {
            cbSize: std::mem::size_of::<APPBARDATA>() as u32,
            hWnd: hwnd,
            uCallbackMessage: RegisterWindowMessageW(windows::core::w!(
                "BloomCustomSecondaryAppBar"
            )),
            ..Default::default()
        };
        let mut registered = APPBARS.lock().unwrap_or_else(|error| error.into_inner());
        if !registered.contains(&(hwnd.0 as isize)) {
            if SHAppBarMessage(ABM_NEW, &mut data) == 0 {
                return;
            }
            registered.insert(hwnd.0 as isize);
        }
        drop(registered);
        data.uEdge = if top { ABE_TOP } else { ABE_BOTTOM };
        data.rc = if top {
            RECT {
                left: position.x,
                top: position.y,
                right: position.x + size.width as i32,
                bottom: position.y + pixels,
            }
        } else {
            RECT {
                left: position.x,
                top: position.y + size.height as i32 - pixels,
                right: position.x + size.width as i32,
                bottom: position.y + size.height as i32,
            }
        };
        let _ = SHAppBarMessage(ABM_QUERYPOS, &mut data);
        let _ = SHAppBarMessage(ABM_SETPOS, &mut data);
    }
}

fn position(window: &WebviewWindow, monitor: &tauri::Monitor, notch: bool, mode: &str, scale: f64) {
    let display = monitor.size();
    let origin = monitor.position();
    let dpi = monitor.scale_factor();
    let height = ((if notch { 420.0 } else { 600.0 }) * dpi * scale).round() as u32;
    if mode == "fixed" {
        let reservation = ((if notch { 40.0 } else { 56.0 }) * dpi * scale).round() as i32;
        reserve_edge(window, monitor, notch, reservation);
    } else {
        unregister(window);
    }
    let y = if notch {
        origin.y
    } else {
        origin.y + display.height as i32 - height as i32
    };
    let _ = window.show();
    let _ = window.set_position(tauri::PhysicalPosition::new(origin.x, y));
    let _ = window.set_size(tauri::PhysicalSize::new(display.width, height));
    if let Ok(hwnd) = window.hwnd() {
        crate::utils::re_assert_topmost(hwnd);
    }
}

fn remove(app: &AppHandle, label: &str) {
    if label == "dock-secondary" {
        if let Ok(mut rect) = crate::state::SECONDARY_DOCK_OVERLAP_RECT.lock() {
            *rect = None;
        }
    }
    if let Some(window) = app.get_webview_window(label) {
        unregister(&window);
        let _ = window.destroy();
    }
}

/// Reconcile after a setting, mode, scale or display-topology change.
pub fn sync(app: &AppHandle) {
    let _guard = SYNC_LOCK.lock().unwrap_or_else(|error| error.into_inner());
    let monitor = second_monitor(app);
    if monitor.is_none() {
        set_secondary_fullscreen(app, false);
    }
    *SECONDARY_BOUNDS
        .lock()
        .unwrap_or_else(|error| error.into_inner()) = monitor.as_ref().map(|monitor| {
        let position = monitor.position();
        let size = monitor.size();
        (
            position.x,
            position.y,
            size.width as i32,
            size.height as i32,
        )
    });
    let scale = crate::utils::get_bloom_scale(app);
    if both(app, "notch") {
        if let Some(monitor) = monitor.as_ref() {
            if let Ok(window) = ensure_window(app, "main", "main-secondary", monitor) {
                let mode = crate::utils::get_setting_str(app, "bloom-notch-mode")
                    .unwrap_or_else(|| "fixed".into());
                position(&window, monitor, true, &mode, scale);
            }
        } else {
            remove(app, "main-secondary");
        }
    } else {
        remove(app, "main-secondary");
    }

    if both(app, "dock") && crate::utils::dock_enabled() {
        if let Some(monitor) = monitor.as_ref() {
            if let Ok(window) = ensure_window(app, "dock", "dock-secondary", monitor) {
                let mode = crate::utils::get_setting_str(app, "bloom-dock-mode")
                    .unwrap_or_else(|| "smart".into());
                position(&window, monitor, false, &mode, scale);
            }
        } else {
            remove(app, "dock-secondary");
        }
    } else {
        remove(app, "dock-secondary");
    }
    // The original taskbar function also handles crash recovery. Running it
    // after window placement makes a primary-only dock leave secondary bars visible.
    if crate::state::NATIVE_TASKBAR_HIDDEN.load(std::sync::atomic::Ordering::Relaxed) {
        let _ = crate::utils::set_taskbar_visibility(false, false);
    }
}

pub fn unregister_all(app: &AppHandle) {
    for label in ["main-secondary", "dock-secondary"] {
        if let Some(window) = app.get_webview_window(label) {
            unregister(&window);
        }
    }
}

pub fn forget_appbars_after_explorer_restart() {
    APPBARS
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .clear();
}
