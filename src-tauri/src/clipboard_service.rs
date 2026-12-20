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
static READY_GENERATION: AtomicU64 = AtomicU64::new(0);
static GENERATION: AtomicU64 = AtomicU64::new(0);
static CONFIGURED: AtomicBool = AtomicBool::new(false);
static STOPPING: AtomicBool = AtomicBool::new(false);
static SAVE_PENDING: AtomicBool = AtomicBool::new(false);
struct SaveGuard;
impl Drop for SaveGuard {
    fn drop(&mut self) {
        SAVE_PENDING.store(false, Ordering::Release);
    }
}
static UNDO_TASK: Mutex<Option<tauri::async_runtime::JoinHandle<()>>> = Mutex::new(None);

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
// One coalescing metadata slot: no image bytes or unbounded tasks in the listener.
#[cfg(not(test))]
static CAPTURE_QUEUE: Mutex<(bool, Option<(u32, u64)>)> = Mutex::new((false, None));
#[cfg(not(test))]
pub fn capture(app: &AppHandle, sequence: u32) -> bool {
    // Never wait on an explicit native copy/save commit from the listener thread.
    // Reuse the existing bounded native retry timer for short lock contention.
    let h = match history().try_lock() {
        Ok(h) => h,
        Err(std::sync::TryLockError::WouldBlock) => return true,
        Err(std::sync::TryLockError::Poisoned(e)) => e.into_inner(),
    };
    if stopping() || !h.enabled || sequence == h.skip_sequence {
        return false;
    }
    let epoch = h.capture_epoch;
    drop(h);
    let mut queue = CAPTURE_QUEUE.lock().unwrap_or_else(|e| e.into_inner());
    queue.1 = Some((sequence, epoch));
    if !queue.0 {
        queue.0 = true;
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || loop {
            let next = {
                let mut q = CAPTURE_QUEUE.lock().unwrap_or_else(|e| e.into_inner());
                match q.1.take() {
                    Some(v) => v,
                    None => {
                        q.0 = false;
                        break;
                    }
                }
            };
            let _lane = crate::clipboard_image::PROCESSING
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            for attempt in 0..=3 {
                if !capture_once(&app, next.0, next.1) || attempt == 3 {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(60));
            }
        });
    }
    false // Busy retries belong to the finite worker, never block the listener.
}
#[cfg(not(test))]
fn capture_once(app: &AppHandle, sequence: u32, epoch: u64) -> bool {
    let h = history().lock().unwrap_or_else(|e| e.into_inner());
    if stopping()
        || !h.accepts_capture(epoch)
        || sequence == h.skip_sequence
        || clipboard_native::sequence() != sequence
    {
        return false;
    }
    let images = h.image_capture;
    drop(h);
    // No HISTORY/PANEL lock during codec work. Consent epochs reject late results.
    let result = if images {
        match clipboard_native::read_image(app) {
            Ok(Some((rgba, w, height))) => {
                crate::clipboard_image::prepare(rgba, w, height).map(Some)
            }
            Ok(None) => Ok(None),
            Err(e) => Err(e),
        }
    } else {
        Ok(None)
    };
    let text = if matches!(result, Ok(None)) {
        Some(clipboard_native::read_text())
    } else {
        None
    };
    let mut h = history().lock().unwrap_or_else(|e| e.into_inner());
    if stopping()
        || !h.accepts_capture(epoch)
        || clipboard_native::sequence() != sequence
        || sequence == h.skip_sequence
    {
        return false;
    }
    let before = h.revision;
    let retry = match result {
        Ok(Some((data, info))) if h.enabled && h.image_capture => {
            if let Err(e) = h.capture_prepared_image(data, info) {
                h.error = Some(e);
                h.changed();
            }
            false
        }
        Ok(Some(_)) => false,
        Ok(None) => h.update(sequence, || text.unwrap()),
        Err(e) => {
            h.error = Some(e);
            h.changed();
            e == "Clipboard is busy. Copy again to retry."
        }
    };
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
fn save_preference(app: &AppHandle, enabled: bool, remember: bool) -> Result<(), String> {
    let path = app
        .path()
        .app_config_dir()
        .map_err(|_| "Settings unavailable.")?
        .join("settings.json");
    let guard = crate::state::SETTINGS_FILE_LOCK
        .lock()
        .map_err(|_| "Settings unavailable.")?;
    let mut settings = crate::utils::read_settings_file(&path)
        .map_err(|_| "Could not read monitoring preference.")?;
    crate::clipboard_preferences::patch(&mut settings, enabled, remember);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|_| "Could not save monitoring preference.")?;
    }
    crate::utils::write_settings_file(&path, &settings)
        .map_err(|_| "Could not save monitoring preference.")?;
    crate::utils::replace_settings_cache(settings.clone());
    drop(guard);
    for key in [
        crate::clipboard_preferences::REMEMBER_KEY,
        crate::clipboard_preferences::ENABLED_KEY,
    ] {
        let _ = app.emit(
            "settings-changed",
            serde_json::json!({"key":key,"value":settings[key]}),
        );
    }
    Ok(())
}
// Called once after the existing settings cache is loaded; no renderer is created.
pub fn initialize(app: AppHandle) {
    crate::clipboard_paste::initialize();
    let prefs = crate::state::SETTINGS_CACHE
        .get()
        .and_then(|c| {
            c.lock()
                .ok()
                .map(|s| crate::clipboard_preferences::startup(&s))
        })
        .unwrap_or((false, false));
    if prefs.1 {
        tauri::async_runtime::spawn_blocking(move || {
            let _ = configure(&app, prefs.0, prefs.1, false);
        });
    }
}
fn configure(
    app: &AppHandle,
    enabled: bool,
    remember: bool,
    persist: bool,
) -> Result<Status, String> {
    let mut monitor = MONITOR
        .lock()
        .map_err(|_| "Clipboard service unavailable.")?;
    if stopping() {
        return Err("Bloom is shutting down.".into());
    }
    if !persist && CONFIGURED.swap(true, Ordering::AcqRel) {
        return Ok(history()
            .lock()
            .map_err(|_| "Clipboard history unavailable.")?
            .status());
    }
    CONFIGURED.store(true, Ordering::Release);
    let mut h = history()
        .lock()
        .map_err(|_| "Clipboard history unavailable.")?;
    if persist {
        // Commit both boolean values atomically through the shared Settings lock.
        // If persistence fails, a manual stop still stops this session and reports failure.
        if save_preference(app, enabled, remember).is_err() {
            if !enabled {
                h.disable();
                drop(h);
                monitor.take();
                drop(monitor);
                publish(app);
            }
            return Err("Could not save monitoring preference. This session was stopped if requested; check the saved preference before restarting.".into());
        }
    }
    h.remember_monitoring = remember;
    h.changed();
    if enabled && h.enabled {
        drop(h);
        drop(monitor);
        publish(app);
        return Ok(history()
            .lock()
            .map_err(|_| "Clipboard history unavailable.")?
            .status());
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
    remember: bool,
) -> Result<Status, String> {
    authorize(&window, "settings")?;
    configure(&app, enabled, remember, true)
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
    Paste { id: u64 },
    Save { id: u64 },
    Pin { id: u64 },
    Delete { id: u64 },
    Undo { id: u64 },
    DismissUndo { id: u64 },
    Clear { confirmed: bool, revision: u64 },
    ClearAndStop { confirmed: bool, revision: u64 },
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
    if let Action::Save { id } = action {
        if SAVE_PENDING.swap(true, Ordering::AcqRel) {
            return Err("A Save As dialog is already open.".into());
        }
        let _save = SaveGuard;
        drop(_panel);
        let image = history()
            .lock()
            .map_err(|_| "Clipboard unavailable.")?
            .image_data(id)?;
        // Native dialog is explicitly user invoked; no path is supplied by the renderer.
        use tauri_plugin_dialog::DialogExt;
        if let Some(path) = app
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Save clipboard image")
            .set_file_name("Clipboard.png")
            .add_filter("PNG", &["png"])
            .blocking_save_file()
        {
            session(&window, generation)?;
            let path = path.into_path().map_err(|_| "Invalid image destination.")?;
            // Stored PNG is already bounded and lossless; no decode or extra full image.
            let save_guard = history().lock().map_err(|_| "Clipboard unavailable.")?;
            save_guard.image_data(id)?;
            crate::utils::atomic_write_file(&path, image.png.as_slice())
                .map_err(|_| "Could not save image.")?;
            drop(save_guard);
        }

        session(&window, generation)?;
        return Ok(history()
            .lock()
            .map_err(|_| "Clipboard unavailable.")?
            .snapshot());
    }
    let _lane = if matches!(action, Action::Copy { .. } | Action::Paste { .. }) {
        Some(
            crate::clipboard_image::PROCESSING
                .try_lock()
                .map_err(|_| "Image processing is busy. Try this action again.")?,
        )
    } else {
        None
    };
    // Same lock order as enable/disable; no mutation can cross a clear/disable.
    let mut monitor = MONITOR
        .lock()
        .map_err(|_| "Clipboard service unavailable.")?;
    let mut h = history()
        .lock()
        .map_err(|_| "Clipboard history unavailable.")?;
    match action {
        Action::Copy { id } | Action::Paste { id } => {
            if let Ok(image) = h.image_data(id) {
                let epoch = h.capture_epoch;
                drop(h);
                drop(monitor);
                let pixels = crate::clipboard_image::decode(&image)?;
                monitor = MONITOR
                    .lock()
                    .map_err(|_| "Clipboard service unavailable.")?;
                h = history().lock().map_err(|_| "Clipboard unavailable.")?;
                session(&window, generation)?;
                if h.capture_epoch != epoch || h.image_data(id).is_err() {
                    return Err(
                        "Image changed or monitoring stopped. Copy again explicitly.".into(),
                    );
                }
                clipboard_native::write_pixels(&app, pixels, image.info.width, image.info.height)?;
            } else {
                h.copy(id, |text| clipboard_native::write_text(&app, text))?;
            }
            h.skip_sequence = clipboard_native::sequence();
            h.error = None;
            if matches!(action, Action::Paste { .. }) {
                h.error=match crate::clipboard_paste::paste(&window,h.image_data(id).is_ok()) {
                    crate::clipboard_paste::PasteOutcome::Requested=>None, // Delivery request, never proof of insertion.
                    crate::clipboard_paste::PasteOutcome::CopyOnly=>Some("Copied only: destination, focus, desktop or released keys could not be verified. Paste manually if appropriate."),
                    crate::clipboard_paste::PasteOutcome::Uncertain=>Some("Paste delivery is uncertain. Content is copied; no retry was attempted. Check the destination before pasting manually."),
                };
            }
            h.changed();
        }
        Action::Save { .. } => unreachable!(),
        Action::Pin { id } => h.pin(id)?,
        Action::Delete { id } => {
            h.delete(id)?;
            let token = h.status().undo_id.unwrap();
            let owner = app.clone();
            let task = tauri::async_runtime::spawn(async move {
                tokio::time::sleep(crate::clipboard::UNDO_DURATION).await;
                let mut history = history().lock().unwrap_or_else(|e| e.into_inner());
                history.dismiss_undo(token);
                drop(history);
                publish(&owner);
            });
            let mut previous = UNDO_TASK.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(old) = previous.replace(task) {
                old.abort();
            }
        }
        Action::Undo { id } => h.undo(id)?,
        Action::DismissUndo { id } => h.dismiss_undo(id),
        Action::Clear {
            confirmed,
            revision,
        } => {
            h.clear(confirmed, revision, false)?;
            // Ignore notifications already pending at the clear boundary, not future copies.
            h.skip_sequence = clipboard_native::sequence();
        }
        Action::ClearAndStop {
            confirmed,
            revision,
        } => {
            CONFIGURED.store(true, Ordering::Release);
            // Validate before persisting or changing the native monitor.
            if !confirmed || revision != h.revision {
                return Err("History changed. Review and confirm again.".into());
            }
            let saved = save_preference(&app, false, h.remember_monitoring).is_ok();
            h.clear(confirmed, revision, true)?;
            if !saved {
                h.error = Some("Monitoring stopped for this session, but the restart preference could not be saved. Check Settings before restarting.");
            }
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
    if !can_open_panel(window.label()) || stopping() {
        return Err("Clipboard operation unavailable.".into());
    }
    crate::clipboard_paste::capture();
    open_panel(&app)
}
fn can_open_panel(label: &str) -> bool {
    matches!(label, "settings" | "main")
}
// The existing PANEL gate also serializes close/ready. Keep discovery and creation
// inside it: concurrent Settings/Launcher/Notch requests must reuse one window.
fn open_panel_serialized<T>(
    gate: &Mutex<()>,
    stopped: impl FnOnce() -> bool,
    existing: impl FnOnce() -> Option<(T, bool)>,
    focus: impl FnOnce(T) -> Result<(), String>,
    create: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    let _panel = gate.lock().map_err(|_| "Clipboard window unavailable.")?;
    if stopped() {
        return Err("Bloom is shutting down.".into());
    }
    match existing() {
        Some((panel, true)) => focus(panel),
        Some((_, false)) => Ok(()), // The hidden renderer will show/focus on ready.
        None => create(),
    }
}
fn open_panel(app: &AppHandle) -> Result<(), String> {
    if READY_GENERATION.load(Ordering::Acquire) != 0 {
        if let Some(panel) = app.get_webview_window("clipboard") {
            if crate::clipboard_paste::off_desktop(&panel)? {
                close(app, GENERATION.load(Ordering::Acquire))?;
            }
        }
    }
    open_panel_serialized(
        &PANEL,
        stopping,
        || {
            app.get_webview_window("clipboard").map(|panel| {
                (
                    panel,
                    READY_GENERATION.load(Ordering::Acquire) == GENERATION.load(Ordering::Acquire),
                )
            })
        },
        |panel| {
            if !crate::clipboard_paste::may_open() {
                return Err("Foreground context changed. Open Clipboard again.".into());
            }
            crate::clipboard_paste::place(&panel)?;
            let _ = panel.emit("clipboard-opened", GENERATION.load(Ordering::Acquire));
            panel.show().map_err(|_| "Could not show Clipboard.")?;
            panel
                .set_focus()
                .map_err(|_| "Could not focus Clipboard.".into())
        },
        || {
            let generation = GENERATION.fetch_add(1, Ordering::AcqRel) + 1;
            let mut config = app
                .config()
                .app
                .windows
                .iter()
                .find(|w| w.label == "clipboard")
                .ok_or("Clipboard template missing.")?
                .clone();
            config.url =
                tauri::WebviewUrl::App(format!("clipboard.html?generation={generation}").into());
            let panel = tauri::WebviewWindowBuilder::from_config(app, &config)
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
                if matches!(event, tauri::WindowEvent::Focused(false))
                    && generation == GENERATION.load(Ordering::Acquire)
                {
                    crate::clipboard_paste::invalidate();
                }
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
        },
    )
}
fn close(app: &AppHandle, generation: u64) -> Result<(), String> {
    let _panel = PANEL.lock().map_err(|_| "Clipboard window unavailable.")?;
    if generation != GENERATION.load(Ordering::Acquire) {
        return Ok(());
    }
    READY_GENERATION.store(0, Ordering::Release);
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
    if !crate::clipboard_paste::may_open() {
        READY_GENERATION.store(0, Ordering::Release);
        GENERATION.fetch_add(1, Ordering::AcqRel);
        let _ = window.destroy();
        return Err("Foreground context changed. Open Clipboard again.".into());
    }
    crate::clipboard_paste::place(&window)?;
    READY_GENERATION.store(generation, Ordering::Release);
    window.show().map_err(|_| "Could not show Clipboard.")?;
    window
        .set_focus()
        .map_err(|_| "Could not focus Clipboard.".into())
}
#[tauri::command(async)]
pub fn launcher_open_clipboard(
    app: AppHandle,
    window: WebviewWindow,
    generation: u64,
) -> Result<(), String> {
    crate::launcher_window::dismiss_for_clipboard(&window, generation)?;
    open_panel(&app)
}
#[tauri::command(async)]
pub fn clipboard_theme(
    window: WebviewWindow,
) -> Result<std::collections::HashMap<String, String>, String> {
    authorize(&window, "clipboard")?;
    let app = window.app_handle();
    Ok([
        "bloom-theme-mode",
        "bloom-theme-color",
        "bloom-theme-opacity",
        "bloom-theme-saturation",
        "bloom-theme-brightness",
    ]
    .into_iter()
    .filter_map(|key| crate::utils::get_setting_str(app, key).map(|value| (key.into(), value)))
    .collect())
}
pub fn allowed(label: &str, command: &str) -> bool {
    if label == "clipboard" {
        return matches!(
            command,
            "clipboard_theme"
                | "frost_material"
                | "get_system_accent_color"
                | "clipboard_snapshot"
                | "clipboard_action"
                | "clipboard_close"
                | "clipboard_ready"
                | "clipboard_image"
                | "clipboard_open_launcher"
                | "plugin:event|listen"
                | "plugin:event|unlisten"
        );
    }
    if command == "launcher_open_clipboard" {
        return label == "launcher";
    }
    if command == "clipboard_open" {
        return can_open_panel(label);
    }
    if command.starts_with("clipboard_") {
        return label == "settings"
            && matches!(
                command,
                "clipboard_status"
                    | "clipboard_configure"
                    | "clipboard_images_configure"
                    | "clipboard_hotkey_status"
                    | "clipboard_hotkey_configure"
                    | "clipboard_paste_status"
                    | "clipboard_paste_configure"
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
    fn concurrent_open_requests_create_one_panel_then_focus_without_mutating_session() {
        use std::sync::{Arc, Barrier};
        let gate = Arc::new(Mutex::new(()));
        // Synthetic window operations only; no WebView, monitor or host clipboard.
        let state = Arc::new(Mutex::new((false, 0, 0, "synthetic search", true)));
        let start = Arc::new(Barrier::new(16));
        std::thread::scope(|scope| {
            for _ in 0..16 {
                let (gate, state, start) = (gate.clone(), state.clone(), start.clone());
                scope.spawn(move || {
                    start.wait();
                    open_panel_serialized(
                        &gate,
                        || false,
                        || state.lock().unwrap().0.then_some(((), true)),
                        |()| {
                            state.lock().unwrap().2 += 1;
                            Ok(())
                        },
                        || {
                            let mut s = state.lock().unwrap();
                            s.0 = true;
                            s.1 += 1;
                            Ok(())
                        },
                    )
                    .unwrap();
                });
            }
        });
        assert_eq!(
            *state.lock().unwrap(),
            (true, 1, 15, "synthetic search", true)
        );
    }
    #[test]
    fn pending_panel_shutdown_and_focus_failure_never_create_a_replacement() {
        let gate = Mutex::new(());
        assert!(open_panel_serialized(
            &gate,
            || false,
            || Some(((), false)),
            |()| panic!("Pending renderer owns its ready/focus transition"),
            || panic!("Existing panel must not be duplicated"),
        )
        .is_ok());
        assert!(open_panel_serialized(
            &gate,
            || true,
            || -> Option<((), bool)> { panic!("Shutdown") },
            |()| panic!("Shutdown"),
            || panic!("Shutdown"),
        )
        .is_err());
        assert_eq!(
            open_panel_serialized(
                &gate,
                || false,
                || Some(((), true)),
                |()| Err("Focus unavailable".into()),
                || panic!("Focus errors must not create another panel"),
            ),
            Err("Focus unavailable".into())
        );
        // An unsuccessful creation releases the same gate for a later retry.
        assert!(open_panel_serialized(
            &gate,
            || false,
            || None::<((), bool)>,
            |()| unreachable!(),
            || Err("Create unavailable".into()),
        )
        .is_err());
        assert!(open_panel_serialized(
            &gate,
            || false,
            || None::<((), bool)>,
            |()| unreachable!(),
            || Ok(()),
        )
        .is_ok());
    }
    #[test]
    fn explicit_destination_dismissal_preserves_normal_m2_state_machine() {
        use crate::launcher_lifecycle::{Effect, Event, FocusTarget, Model, Phase};
        let mut model = Model::default();
        model.event(Event::Enabled(true));
        model.event(Event::Activate(FocusTarget::default()));
        let generation = model.generation;
        model.event(Event::Created(generation));
        model.event(Event::Ready(generation));
        model.event(Event::Shown(generation));
        assert!(model.launch.destination_available());
        assert_eq!(
            model.event(Event::Dismiss(generation, false)),
            [Effect::Destroy(generation)]
        );
        assert!(!model.restore);
        assert_eq!(model.phase, Phase::Closing);
        assert!(model.event(Event::Dismiss(generation, false)).is_empty());
        model.event(Event::Destroyed(generation));
        assert_eq!(model.phase, Phase::Closed);
        assert!(model.event(Event::Dismiss(generation, false)).is_empty());
    }
    #[test]
    fn clipboard_is_private_to_its_window_and_enable_only_settings() {
        for label in ["main", "dock", "launcher", "overlay", "other"] {
            for command in [
                "clipboard_configure",
                "clipboard_status",
                "clipboard_theme",
                "clipboard_snapshot",
                "clipboard_action",
                "clipboard_close",
                "clipboard_ready",
            ] {
                assert!(!allowed(label, command));
            }
        }
        assert!(allowed("settings", "clipboard_configure"));
        assert!(allowed("settings", "clipboard_open"));
        assert!(allowed("main", "clipboard_open"));
        for label in [
            "main-secondary",
            "main-display-1",
            "dock",
            "launcher",
            "overlay",
            "other",
        ] {
            assert!(!allowed(label, "clipboard_open"));
        }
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
        assert!(allowed("clipboard", "clipboard_theme"));
        assert!(!allowed("clipboard", "load_settings"));
        assert!(crate::launcher_ipc::allowed(
            "launcher",
            "launcher_open_clipboard"
        ));
        assert!(allowed("launcher", "launcher_open_clipboard"));
        for label in ["main", "settings", "clipboard", "dock", "other"] {
            assert!(!allowed(label, "launcher_open_clipboard"));
        }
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

#[tauri::command(async)]
pub fn clipboard_images_configure(
    app: AppHandle,
    window: WebviewWindow,
    enabled: bool,
) -> Result<Status, String> {
    authorize(&window, "settings")?;
    let mut h = history().lock().map_err(|_| "Clipboard unavailable.")?;
    h.configure_images(enabled);
    let status = h.status();
    drop(h);
    publish(&app);
    Ok(status)
}
#[tauri::command(async)]
pub fn clipboard_image(window: WebviewWindow, generation: u64, id: u64) -> Result<String, String> {
    let _lane = crate::clipboard_image::PROCESSING
        .try_lock()
        .map_err(|_| "Image processing is busy. Retry preview.")?;
    session(&window, generation)?;
    let data = history()
        .lock()
        .map_err(|_| "Clipboard unavailable.")?
        .image_data(id)?;
    use base64::Engine;
    let encoded = base64::engine::general_purpose::STANDARD.encode(data.png.as_slice());
    session(&window, generation)?;
    history()
        .lock()
        .map_err(|_| "Clipboard unavailable.")?
        .image_data(id)?;
    Ok(format!("data:image/png;base64,{encoded}"))
}

pub fn open_from_hotkey(app: &AppHandle) -> Result<(), String> {
    open_panel(app)
}

#[tauri::command(async)]
pub fn clipboard_open_launcher(
    app: AppHandle,
    window: WebviewWindow,
    generation: u64,
) -> Result<(), String> {
    session(&window, generation)?;
    close(&app, generation)?;
    crate::launcher_window::open_from_clipboard()
}
