//! Clipboard owns its window, commands and volatile history; never the Dock/Launcher.
use crate::{
    clipboard::{History, Snapshot, Status},
    clipboard_native::{self, Monitor},
};
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Mutex, OnceLock,
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
static HISTORY: OnceLock<Mutex<History>> = OnceLock::new();
static MONITOR: Mutex<Option<Monitor>> = Mutex::new(None);
static PANEL: Mutex<()> = Mutex::new(());
static GENERATION: AtomicU64 = AtomicU64::new(0);
static STOPPING: AtomicBool = AtomicBool::new(false);
fn history() -> &'static Mutex<History> {
    HISTORY.get_or_init(|| Mutex::new(History::default()))
}
fn stopping() -> bool {
    STOPPING.load(Ordering::Acquire) || crate::state::SHUTTING_DOWN.load(Ordering::Relaxed)
}
fn authorize(window: &WebviewWindow, label: &str) -> Result<(), String> {
    if window.label() != label || stopping() {
        Err("Clipboard operation unavailable.".into())
    } else {
        Ok(())
    }
}
fn session(window: &WebviewWindow, generation: u64) -> Result<(), String> {
    authorize(window, "clipboard")?;
    if generation == 0 || generation != GENERATION.load(Ordering::Acquire) {
        return Err("Clipboard window closed.".into());
    }
    Ok(())
}
fn publish(app: &AppHandle) {
    let status = history().lock().unwrap_or_else(|e| e.into_inner()).status();
    // Notifications carry metadata only, never copied text, to explicit windows.
    let _ = app.emit_to("clipboard", "clipboard-changed", status.clone());
    let _ = app.emit_to("settings", "clipboard-status", status);
}
#[cfg(not(test))]
pub fn capture(app: &AppHandle, sequence: u32) -> bool {
    let mut h = history().lock().unwrap_or_else(|e| e.into_inner());
    if stopping() {
        return false;
    }
    let before = h.revision;
    let retry = h.update(sequence, clipboard_native::read_text);
    let changed = h.revision != before;
    drop(h);
    if changed {
        publish(app);
    }
    retry
}
#[cfg(not(test))]
pub fn listener_ended(app: &AppHandle) {
    let mut h = history().lock().unwrap_or_else(|e| e.into_inner());
    if !h.enabled {
        return;
    }
    h.disable();
    h.error = Some("Clipboard listener stopped. Enable it again in Settings.");
    drop(h);
    publish(app);
}
fn configure(app: &AppHandle, enabled: bool) -> Result<Status, String> {
    let mut monitor = MONITOR
        .lock()
        .map_err(|_| "Clipboard service unavailable.")?;
    if stopping() {
        return Err("Bloom is shutting down.".into());
    }
    let mut h = history()
        .lock()
        .map_err(|_| "Clipboard history unavailable.")?;
    if enabled && h.enabled {
        return Ok(h.status());
    }
    h.disable();
    drop(h);
    // Native callback may take HISTORY; never hold it while joining its thread.
    monitor.take();
    if enabled {
        {
            let mut h = history()
                .lock()
                .map_err(|_| "Clipboard history unavailable.")?;
            h.enabled = true;
            h.changed();
        }
        match Monitor::start(app.clone()) {
            Ok(worker) => *monitor = Some(worker),
            Err(reason) => {
                let mut h = history().lock().unwrap_or_else(|e| e.into_inner());
                h.disable();
                h.error = Some(reason);
            }
        }
    }
    if stopping() {
        history()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .disable();
        monitor.take();
        return Err("Bloom is shutting down.".into());
    }
    drop(monitor);
    publish(app);
    Ok(history()
        .lock()
        .map_err(|_| "Clipboard history unavailable.")?
        .status())
}
pub fn shutdown() {
    STOPPING.store(true, Ordering::Release);
    if let Some(h) = HISTORY.get() {
        h.lock().unwrap_or_else(|e| e.into_inner()).disable();
    }
    MONITOR.lock().unwrap_or_else(|e| e.into_inner()).take();
    GENERATION.fetch_add(1, Ordering::AcqRel);
}
pub struct ShutdownGuard;
impl Drop for ShutdownGuard {
    fn drop(&mut self) {
        shutdown();
    }
}

#[tauri::command(async)]
pub fn clipboard_status(window: WebviewWindow) -> Result<Status, String> {
    authorize(&window, "settings")?;
    Ok(history()
        .lock()
        .map_err(|_| "Clipboard history unavailable.")?
        .status())
}
#[tauri::command(async)]
pub fn clipboard_configure(
    app: AppHandle,
    window: WebviewWindow,
    enabled: bool,
) -> Result<Status, String> {
    authorize(&window, "settings")?;
    configure(&app, enabled)
}
#[tauri::command(async)]
pub fn clipboard_snapshot(window: WebviewWindow, generation: u64) -> Result<Snapshot, String> {
    let _panel = PANEL.lock().map_err(|_| "Clipboard window unavailable.")?;
    session(&window, generation)?;
    Ok(history()
        .lock()
        .map_err(|_| "Clipboard history unavailable.")?
        .snapshot())
}
#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    Copy { id: u64 },
    Pin { id: u64 },
    Delete { id: u64 },
    Undo,
    Clear { confirmed: bool, revision: u64 },
}
#[tauri::command(async)]
pub fn clipboard_action(
    app: AppHandle,
    window: WebviewWindow,
    generation: u64,
    action: Action,
) -> Result<Snapshot, String> {
    let _panel = PANEL.lock().map_err(|_| "Clipboard window unavailable.")?;
    session(&window, generation)?;
    // Same lock order as enable/disable; no mutation can cross a clear/disable.
    let mut monitor = MONITOR
        .lock()
        .map_err(|_| "Clipboard service unavailable.")?;
    let mut h = history()
        .lock()
        .map_err(|_| "Clipboard history unavailable.")?;
    match action {
        Action::Copy { id } => {
            h.copy(id, |text| clipboard_native::write_text(&app, text))?;
            h.skip_sequence = clipboard_native::sequence();
        }
        Action::Pin { id } => h.pin(id)?,
        Action::Delete { id } => h.delete(id)?,
        Action::Undo => h.undo()?,
        Action::Clear {
            confirmed,
            revision,
        } => {
            h.clear(confirmed, revision)?;
            drop(h);
            monitor.take();
            h = history()
                .lock()
                .map_err(|_| "Clipboard history unavailable.")?;
        }
    }
    let snapshot = h.snapshot();
    drop(h);
    drop(monitor);
    publish(&app);
    Ok(snapshot)
}
#[tauri::command(async)]
pub fn clipboard_open(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    authorize(&window, "settings")?;
    let _panel = PANEL.lock().map_err(|_| "Clipboard window unavailable.")?;
    if let Some(panel) = app.get_webview_window("clipboard") {
        panel.show().map_err(|_| "Could not show Clipboard.")?;
        return panel
            .set_focus()
            .map_err(|_| "Could not focus Clipboard.".into());
    }
    let generation = GENERATION.fetch_add(1, Ordering::AcqRel) + 1;
    let mut config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "clipboard")
        .ok_or("Clipboard template missing.")?
        .clone();
    config.url = tauri::WebviewUrl::App(format!("clipboard.html?generation={generation}").into());
    let panel = tauri::WebviewWindowBuilder::from_config(&app, &config)
        .map_err(|_| "Clipboard configuration invalid.")?
        .on_navigation(|url| {
            url.path() == "/clipboard.html"
                && [
                    "tauri://localhost",
                    "http://tauri.localhost",
                    "https://tauri.localhost",
                    "http://localhost:1430",
                    "http://127.0.0.1:1430",
                ]
                .contains(&url.origin().ascii_serialization().as_str())
        })
        .build()
        .map_err(|_| "Could not create Clipboard window.")?;
    let owner = app.clone();
    panel.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let owner = owner.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let _ = close(&owner, generation);
            });
        }
    });
    if stopping() || generation != GENERATION.load(Ordering::Acquire) {
        let _ = panel.destroy();
        return Err("Bloom is shutting down.".into());
    }
    Ok(()) // The hidden renderer calls ready after wiring its subscriptions.
}
fn close(app: &AppHandle, generation: u64) -> Result<(), String> {
    let _panel = PANEL.lock().map_err(|_| "Clipboard window unavailable.")?;
    if generation != GENERATION.load(Ordering::Acquire) {
        return Ok(());
    }
    GENERATION.fetch_add(1, Ordering::AcqRel);
    if let Some(window) = app.get_webview_window("clipboard") {
        let _ = window.hide();
        window.destroy().map_err(|_| "Could not close Clipboard.")?;
        let began = std::time::Instant::now();
        while app.get_webview_window("clipboard").is_some() {
            if began.elapsed() > std::time::Duration::from_secs(5) {
                return Err("Clipboard is still closing. Try again shortly.".into());
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
    }
    Ok(())
}
#[tauri::command(async)]
pub fn clipboard_close(
    app: AppHandle,
    window: WebviewWindow,
    generation: u64,
) -> Result<(), String> {
    authorize(&window, "clipboard")?;
    close(&app, generation)
}
#[tauri::command(async)]
pub fn clipboard_ready(window: WebviewWindow, generation: u64) -> Result<(), String> {
    let _panel = PANEL.lock().map_err(|_| "Clipboard window unavailable.")?;
    session(&window, generation)?;
    window.center().map_err(|_| "Could not place Clipboard.")?;
    window.show().map_err(|_| "Could not show Clipboard.")?;
    window
        .set_focus()
        .map_err(|_| "Could not focus Clipboard.".into())
}
pub fn allowed(label: &str, command: &str) -> bool {
    if label == "clipboard" {
        return matches!(
            command,
            "clipboard_snapshot"
                | "clipboard_action"
                | "clipboard_close"
                | "clipboard_ready"
                | "plugin:event|listen"
                | "plugin:event|unlisten"
        );
    }
    if command.starts_with("clipboard_") {
        return label == "settings"
            && matches!(
                command,
                "clipboard_status" | "clipboard_configure" | "clipboard_open"
            );
    }
    true
}
pub fn handle<R: tauri::Runtime>(
    invoke: tauri::ipc::Invoke<R>,
    handler: impl FnOnce(tauri::ipc::Invoke<R>) -> bool,
) -> bool {
    if allowed(
        invoke.message.webview_ref().label(),
        invoke.message.command(),
    ) {
        crate::launcher_ipc::handle(invoke, handler)
    } else {
        invoke.resolver.reject("Clipboard command not permitted.");
        true
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn clipboard_is_private_to_its_window_and_enable_only_settings() {
        for label in ["main", "dock", "launcher", "overlay", "other"] {
            for command in [
                "clipboard_configure",
                "clipboard_snapshot",
                "clipboard_action",
                "clipboard_open",
            ] {
                assert!(!allowed(label, command));
            }
        }
        assert!(allowed("settings", "clipboard_configure"));
        assert!(!allowed("settings", "clipboard_snapshot"));
        for command in [
            "save_setting",
            "load_settings",
            "open_app",
            "plugin:clipboard-manager|read_text",
            "plugin:event|emit",
            "clipboard_configure",
        ] {
            assert!(!allowed("clipboard", command));
        }
        assert!(allowed("clipboard", "clipboard_action"));
        assert!(allowed("clipboard", "plugin:event|listen"));
        assert!(allowed("dock", "open_app"));
    }
    #[test]
    fn actions_reject_extra_fields_and_unknown_operations() {
        for text in [
            r#"{"kind":"copy","id":1,"text":"injected"}"#,
            r#"{"kind":"clear","confirmed":true}"#,
            r#"{"kind":"paste"}"#,
        ] {
            assert!(serde_json::from_str::<Action>(text).is_err());
        }
    }
    #[test]
    fn disabled_update_does_not_call_native_reader() {
        // The test adapter panics on read: early privacy gate must return first.
        let mut h = History::default();
        h.update(1, clipboard_native::read_text);
        assert!(h.snapshot().items.is_empty());
    }
}
