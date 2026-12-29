//! Native M2 adapter. Tests compile the rejecting adapter below, never windows.
use crate::launcher_lifecycle::FocusTarget;
use crate::launcher_window::Coordinator;
use std::sync::Arc;
use tauri::AppHandle;

#[cfg(test)]
pub fn foreground() -> FocusTarget {
    FocusTarget::default()
}
#[cfg(test)]
pub fn invocation_context(_: &Arc<Coordinator>) -> FocusTarget {
    foreground()
}
#[cfg(test)]
pub fn create(_: &Arc<Coordinator>, _: u64) -> Result<(), String> {
    Err("Native Launcher windows are disabled in unit tests.".into())
}
#[cfg(test)]
pub fn show(_: &Arc<Coordinator>, _: u64) -> Result<(), String> {
    Err("Native focus is disabled in unit tests.".into())
}
#[cfg(test)]
pub fn destroy(_: &Arc<Coordinator>, _: u64, _: bool, _: FocusTarget) -> Result<(), String> {
    Ok(())
}
#[cfg(test)]
pub fn reposition(_: &Arc<Coordinator>, _: u64) -> Result<(), String> {
    Ok(())
}
#[cfg(test)]
pub fn activate_existing(_: &Arc<Coordinator>) -> Result<(), String> {
    Ok(())
}
#[cfg(test)]
pub fn make_inert(_: &AppHandle) {}

#[cfg(not(test))]
pub use native::*;
#[cfg(not(test))]
mod native {
    use super::*;
    use crate::launcher_lifecycle::{may_focus, may_restore, place_command, Event, Phase, Rect};
    use std::time::{Duration, Instant};
    use tauri::{
        Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow, WebviewWindowBuilder,
        WindowEvent,
    };
    use windows::Win32::Foundation::{HWND, POINT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, HMONITOR, MONITORINFO,
        MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTOPRIMARY,
    };
    use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, GetForegroundWindow, GetWindowThreadProcessId, IsIconic, IsWindow,
        IsWindowVisible, SetForegroundWindow,
    };

    fn hwnd(target: FocusTarget) -> HWND {
        HWND(target.hwnd as *mut _)
    }
    fn target(window: HWND) -> FocusTarget {
        let mut pid = 0;
        unsafe {
            GetWindowThreadProcessId(window, Some(&mut pid));
        }
        FocusTarget {
            hwnd: window.0 as isize,
            pid,
        }
    }
    pub fn foreground() -> FocusTarget {
        target(unsafe { GetForegroundWindow() })
    }
    pub fn invocation_context(coordinator: &Arc<Coordinator>) -> FocusTarget {
        let foreground = foreground();
        if coordinator
            .app
            .get_webview_window("launcher")
            .and_then(|window| window_target(&window).ok())
            == Some(foreground)
        {
            // Reopen during teardown keeps the eligible external context,
            // rather than retaining the HWND of the dying Launcher itself.
            coordinator
                .model
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .previous
        } else {
            foreground
        }
    }
    fn valid(value: FocusTarget) -> bool {
        value.hwnd != 0
            && value.pid != 0
            && unsafe {
                IsWindow(Some(hwnd(value))).as_bool()
                    && IsWindowVisible(hwnd(value)).as_bool()
                    && !IsIconic(hwnd(value)).as_bool()
                    && target(hwnd(value)) == value
            }
    }
    fn window_target(window: &WebviewWindow) -> Result<FocusTarget, String> {
        Ok(target(window.hwnd().map_err(|e| e.to_string())?))
    }
    fn monitor_info(monitor: HMONITOR) -> Option<(Rect, f64)> {
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if monitor.0.is_null() || !unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
            return None;
        }
        let mut x = 96;
        let mut y = 96;
        let _ = unsafe { GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut x, &mut y) };
        let work = info.rcWork;
        if work.right <= work.left || work.bottom <= work.top {
            return None;
        }
        Some((
            Rect {
                x: work.left,
                y: work.top,
                width: (work.right - work.left) as u32,
                height: (work.bottom - work.top) as u32,
            },
            x as f64 / 96.0,
        ))
    }
    fn placement(previous: FocusTarget, _rows: u8) -> Result<Rect, String> {
        let mut monitors = vec![];
        if valid(previous) {
            monitors.push(unsafe { MonitorFromWindow(hwnd(previous), MONITOR_DEFAULTTONEAREST) });
        }
        let mut cursor = POINT::default();
        if unsafe { GetCursorPos(&mut cursor) }.is_ok() {
            monitors.push(unsafe { MonitorFromPoint(cursor, MONITOR_DEFAULTTONEAREST) });
        }
        monitors.push(unsafe { MonitorFromPoint(POINT::default(), MONITOR_DEFAULTTOPRIMARY) });
        monitors
            .into_iter()
            .find_map(monitor_info)
            .ok_or("No usable monitor work area.".to_string())
            .and_then(|(work, scale)| place_command(work, scale))
    }
    fn position(window: &WebviewWindow, previous: FocusTarget, _rows: u8) -> Result<(), String> {
        let rect = placement(previous, _rows)?;
        if window.inner_size().map_err(|e| e.to_string())?
            != PhysicalSize::new(rect.width, rect.height)
        {
            window
                .set_size(PhysicalSize::new(rect.width, rect.height))
                .map_err(|e| e.to_string())?;
        }
        if window.outer_position().map_err(|e| e.to_string())?
            != PhysicalPosition::new(rect.x, rect.y)
        {
            window
                .set_position(PhysicalPosition::new(rect.x, rect.y))
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }
    pub fn activate_existing(coordinator: &Arc<Coordinator>) -> Result<(), String> {
        let window = coordinator
            .app
            .get_webview_window("launcher")
            .ok_or("Command window missing.")?;
        let requested_from = foreground();
        if requested_from == window_target(&window)? {
            return Ok(());
        }
        let weak = Arc::downgrade(coordinator);
        window
            .run_on_main_thread(move || {
                if let Some(coordinator) = weak.upgrade() {
                    let model = coordinator.model.lock().unwrap_or_else(|e| e.into_inner());
                    if model.phase != Phase::Open
                        || foreground() != requested_from
                        || !valid(requested_from)
                    {
                        return;
                    }
                    if let Some(window) = coordinator.app.get_webview_window("launcher") {
                        if let Ok(own) = window_target(&window) {
                            unsafe {
                                let _ = SetForegroundWindow(hwnd(own));
                            }
                        }
                    }
                }
            })
            .map_err(|e| e.to_string())
    }
    pub fn make_inert(app: &AppHandle) {
        if let Some(window) = app.get_webview_window("launcher") {
            for result in [
                window.set_ignore_cursor_events(true),
                window.set_focusable(false),
                window.hide(),
            ] {
                if let Err(error) = result {
                    crate::diagnostics::record("launcher_inert_failed", &error.to_string());
                }
            }
        }
    }
    pub fn create(coordinator: &Arc<Coordinator>, generation: u64) -> Result<(), String> {
        if coordinator.app.get_webview_window("launcher").is_some() {
            return Err("Previous Launcher has not been destroyed.".into());
        }
        let config = coordinator
            .app
            .config()
            .app
            .windows
            .iter()
            .find(|w| w.label == "launcher")
            .ok_or("Missing Launcher template.")?;
        let window = WebviewWindowBuilder::from_config(&coordinator.app,config).map_err(|e| e.to_string())?
            .initialization_script(format!("Object.defineProperty(window,'__BLOOM_LAUNCHER_GENERATION__',{{value:{generation}}});"))
            .on_navigation(|url| {
                url.path() == "/launcher.html" && ["tauri://localhost","http://tauri.localhost","https://tauri.localhost","http://localhost:1430","http://127.0.0.1:1430"]
                    .contains(&url.origin().ascii_serialization().as_str())
            })
            .build().map_err(|e| e.to_string())?;
        let previous = coordinator
            .model
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .previous;
        position(&window, previous, coordinator.rows())?;
        // While hidden/not ready it cannot intercept mouse or keyboard input.
        window
            .set_ignore_cursor_events(true)
            .map_err(|e| e.to_string())?;
        let weak = Arc::downgrade(coordinator);
        window.on_window_event(move |event| {
            if let Some(coordinator) = weak.upgrade() {
                match event {
                    WindowEvent::Focused(false) => {
                        crate::clipboard_paste::invalidate();
                        if !crate::launcher_window::clipboard_active() {
                            coordinator.dispatch(Event::Blur(generation));
                        }
                    }
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        coordinator.dispatch(Event::Dismiss(generation, true));
                    }
                    WindowEvent::Destroyed => {
                        if coordinator.current(generation, Phase::Open)
                            || coordinator.current(generation, Phase::Creating)
                        {
                            coordinator
                                .fail(generation, "Launcher window was destroyed unexpectedly.");
                        }
                    }
                    WindowEvent::ScaleFactorChanged { .. } => {
                        coordinator.dispatch(Event::DisplayChanged(generation))
                    }
                    _ => {}
                }
            }
        });
        // Deliberately do not attach the existing whole-app restart watcher.
        // The COM event handler belongs to this WebView and holds only a Weak.
        let weak = Arc::downgrade(coordinator);
        window
            .with_webview(move |webview| unsafe {
                use webview2_com::Microsoft::Web::WebView2::Win32::{
                    COREWEBVIEW2_PROCESS_FAILED_KIND,
                    COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
                    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
                };
                use webview2_com::ProcessFailedEventHandler;
                let failure = weak.clone();
                let attached = (|| -> windows::core::Result<()> {
                    let core = webview.controller().CoreWebView2()?;
                    let mut token = 0;
                    core.add_ProcessFailed(
                        &ProcessFailedEventHandler::create(Box::new(move |_, args| {
                            if let (Some(coordinator), Some(args)) = (weak.upgrade(), args) {
                                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                                args.ProcessFailedKind(&mut kind)?;
                                if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                                    || kind
                                        == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                                {
                                    coordinator
                                        .fail(generation, "Launcher WebView process failed.");
                                }
                            }
                            Ok(())
                        })),
                        &mut token,
                    )?;
                    Ok(())
                })();
                if let Err(error) = attached {
                    if let Some(coordinator) = failure.upgrade() {
                        coordinator.fail(
                            generation,
                            &format!("Could not monitor Launcher renderer: {error}"),
                        );
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    pub fn show(coordinator: &Arc<Coordinator>, generation: u64) -> Result<(), String> {
        let window = coordinator
            .app
            .get_webview_window("launcher")
            .ok_or("Launcher window missing.")?;
        let previous = coordinator
            .model
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .previous;
        position(&window, previous, coordinator.rows())?;
        let weak = Arc::downgrade(coordinator);
        // Final token + foreground check runs on the UI thread immediately
        // before visibility/focus, not after an asynchronous window.set_focus.
        window
            .run_on_main_thread(move || {
                if let Some(coordinator) = weak.upgrade() {
                    if !coordinator.current(generation, Phase::Creating) {
                        return;
                    }
                    let Some(window) = coordinator.app.get_webview_window("launcher") else {
                        return;
                    };
                    let result = (|| -> Result<(), String> {
                        let launcher = window_target(&window)?;
                        if !may_focus(previous, foreground(), launcher, valid(previous)) {
                            return Err(
                                "Foreground context changed during creation; activation cancelled."
                                    .into(),
                            );
                        }
                        window.set_focusable(true).map_err(|e| e.to_string())?;
                        window
                            .set_ignore_cursor_events(false)
                            .map_err(|e| e.to_string())?;
                        let view = coordinator
                            .model
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .view;
                        crate::launcher_window::limit_capture(&coordinator.app, view);
                        crate::startup_gate::show(&window).map_err(|e| e.to_string())?;
                        if !coordinator.current(generation, Phase::Creating)
                            || !may_focus(previous, foreground(), launcher, valid(previous))
                        {
                            return Err("Activation context changed before focus.".into());
                        }
                        // Exactly one attempt; no attach-input tricks or retry loop.
                        if !unsafe { SetForegroundWindow(hwnd(launcher)) }.as_bool()
                            || foreground() != launcher
                        {
                            return Err("Windows declined Launcher focus.".into());
                        }
                        coordinator.dispatch(Event::Shown(generation));
                        coordinator.metric(generation, "launcher_shown");
                        window
                            .emit("launcher-shell-focus", generation)
                            .map_err(|e| e.to_string())?;
                        Ok(())
                    })();
                    if let Err(error) = result {
                        make_inert(&coordinator.app);
                        coordinator.fail(generation, &error);
                    }
                }
            })
            .map_err(|e| e.to_string())
    }
    pub fn destroy(
        coordinator: &Arc<Coordinator>,
        generation: u64,
        restore: bool,
        previous: FocusTarget,
    ) -> Result<(), String> {
        if let Some(window) = coordinator.app.get_webview_window("launcher") {
            if restore {
                let launcher = window_target(&window)?;
                if previous.pid != std::process::id()
                    && may_restore(previous, foreground(), launcher, valid(previous))
                {
                    // Revalidate at execution time. Never refocus over an outside click.
                    let weak = Arc::downgrade(coordinator);
                    let _ = window.run_on_main_thread(move || {
                        if weak.upgrade().is_some_and(|coordinator| {
                            coordinator.current(generation, Phase::Closing)
                                && coordinator
                                    .model
                                    .lock()
                                    .unwrap_or_else(|e| e.into_inner())
                                    .restore
                        }) && may_restore(previous, foreground(), launcher, valid(previous))
                        {
                            unsafe {
                                let _ = SetForegroundWindow(hwnd(previous));
                            }
                        }
                    });
                }
            }
            make_inert(&coordinator.app);
            window.destroy().map_err(|e| e.to_string())?;
            let started = Instant::now();
            while coordinator.app.get_webview_window("launcher").is_some() {
                if started.elapsed() > Duration::from_secs(5) {
                    return Err(
                        "Launcher destruction timed out; window was made hidden/noninteractive."
                            .into(),
                    );
                }
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        Ok(())
    }
    pub fn reposition(coordinator: &Arc<Coordinator>, generation: u64) -> Result<(), String> {
        if !coordinator.current(generation, Phase::Open) {
            return Ok(());
        }
        if let Some(window) = coordinator.app.get_webview_window("launcher") {
            let previous = coordinator
                .model
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .previous;
            position(&window, previous, coordinator.rows())?;
        }
        Ok(())
    }
}
