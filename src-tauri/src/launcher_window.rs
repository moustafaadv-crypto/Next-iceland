//! M2 coordinator. Effects are serialized off the Windows UI thread.
use crate::launcher_lifecycle::{
    valid_session, ActivationGate, CommandView, Effect, Event, Model, Phase,
};
use std::sync::{
    atomic::{AtomicBool, AtomicU8, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Listener, Manager, WebviewWindow};

const LABEL: &str = "launcher";
static COORDINATOR: Mutex<Option<Arc<Coordinator>>> = Mutex::new(None);

pub(super) struct Coordinator {
    pub app: AppHandle,
    pub model: Mutex<Model>,
    operations: Mutex<()>,
    listeners: Mutex<Vec<tauri::EventId>>,
    stopping: AtomicBool,
    last_press: Mutex<ActivationGate>,
    timings: Mutex<Option<(u64, Instant)>>,
    deadline: Mutex<Option<tokio::sync::oneshot::Sender<()>>>,
    visible_rows: AtomicU8,
    launch_worker: crate::launcher_launch::WorkerSlot,
}

impl Coordinator {
    pub fn commit_launch(
        &self,
        request: &crate::launcher_launch::Request,
    ) -> crate::app_launch::Result<()> {
        use crate::app_launch::{Code, LaunchError};
        let mut model = self
            .model
            .lock()
            .map_err(|_| LaunchError::new(Code::SessionClosed))?;
        let open = model.current(request.generation, Phase::Open) && !self.stopping();
        model.launch.commit(request.request_id, open)
    }
    #[cfg(not(test))]
    pub fn rows(&self) -> u8 {
        self.visible_rows.load(Ordering::Relaxed)
    }
    pub fn dispatch(self: &Arc<Self>, event: Event) {
        let (effects, creating) = {
            let mut model = self.model.lock().unwrap_or_else(|e| e.into_inner());
            let effects = model.event(event);
            (effects, model.waiting_for_input(model.generation))
        };
        if !creating {
            self.deadline
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .take();
        }
        for effect in effects {
            let coordinator = self.clone();
            tauri::async_runtime::spawn_blocking(move || coordinator.effect(effect));
        }
    }
    pub fn stopping(&self) -> bool {
        self.stopping.load(Ordering::Acquire) || crate::state::SHUTTING_DOWN.load(Ordering::Relaxed)
    }
    pub fn current(&self, generation: u64, phase: Phase) -> bool {
        !self.stopping()
            && self
                .model
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .current(generation, phase)
    }
    pub fn metric(&self, generation: u64, event: &str) {
        let elapsed = self
            .timings
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .filter(|(id, _)| *id == generation)
            .map(|(_, time)| time.elapsed().as_millis());
        crate::diagnostics::record(
            event,
            &format!("generation={generation} elapsed_ms={elapsed:?}"),
        );
    }
    fn effect(self: Arc<Self>, effect: Effect) {
        let _stage = crate::diagnostics::stage("command_effect");
        // Never hold the model lock across WebView2 creation/destruction.
        let _operation = self.operations.lock().unwrap_or_else(|e| e.into_inner());
        match effect {
            Effect::Navigate(generation, view) => {
                if (self.current(generation, Phase::Open)
                    || self.current(generation, Phase::Creating))
                    && self.model.lock().is_ok_and(|model| model.view == view)
                {
                    // Before the renderer can draw clipboard contents.
                    if view == CommandView::Clipboard {
                        limit_capture(&self.app, view);
                    }
                    let _ = self.app.emit_to(
                        LABEL,
                        "command-view-changed",
                        serde_json::json!({"generation": generation, "view": view}),
                    );
                }
            }
            Effect::Create(generation) => {
                if !self.current(generation, Phase::Creating) {
                    return;
                }
                self.visible_rows.store(0, Ordering::Relaxed);
                *self.timings.lock().unwrap_or_else(|e| e.into_inner()) =
                    Some((generation, Instant::now()));
                self.metric(generation, "launcher_create_begin");
                let (cancel, cancelled) = tokio::sync::oneshot::channel::<()>();
                *self.deadline.lock().unwrap_or_else(|e| e.into_inner()) = Some(cancel);
                let weak = Arc::downgrade(&self);
                tauri::async_runtime::spawn(async move {
                    if tokio::time::timeout(Duration::from_secs(8), cancelled)
                        .await
                        .is_err()
                    {
                        if let Some(coordinator) = weak.upgrade() {
                            let waiting = {
                                let model =
                                    coordinator.model.lock().unwrap_or_else(|e| e.into_inner());
                                model.waiting_for_input(generation)
                            };
                            if waiting {
                                coordinator
                                    .fail(generation, "Window creation/input readiness timed out.");
                            }
                        }
                    }
                });
                let previous = self
                    .model
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .previous;
                crate::clipboard_paste::remember(previous);
                match crate::launcher_native::create(&self, generation) {
                    Ok(()) => {
                        self.metric(generation, "launcher_created");
                        self.dispatch(Event::Created(generation));
                    }
                    Err(error) => {
                        self.fail(generation, &error);
                        // Even partial creation must pass through teardown.
                        self.dispatch(Event::Dismiss(generation, false));
                    }
                }
            }
            Effect::Show(generation) => {
                if !self.current(generation, Phase::Creating) {
                    return;
                }
                if let Err(error) = crate::launcher_native::show(&self, generation) {
                    self.fail(generation, &error);
                }
            }
            Effect::Destroy(generation) => {
                let (restore, previous) = {
                    let state = self.model.lock().unwrap_or_else(|e| e.into_inner());
                    if state.generation != generation
                        || !matches!(state.phase, Phase::Closing | Phase::Failed)
                    {
                        return;
                    }
                    (state.restore && !self.stopping(), state.previous)
                };
                let started = Instant::now();
                match crate::launcher_native::destroy(&self, generation, restore, previous) {
                    Ok(()) => {
                        let launch_close_us = self
                            .model
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .launch
                            .accepted_elapsed_us();
                        crate::diagnostics::record(
                            "launcher_destroyed",
                            &format!(
                                "generation={generation} teardown_ms={} accepted_to_destroyed_us={launch_close_us:?}",
                                started.elapsed().as_millis()
                            ),
                        );
                        self.dispatch(Event::Destroyed(generation));
                    }
                    Err(error) => {
                        crate::diagnostics::record("launcher_cleanup_failed", &error);
                        self.dispatch(Event::CleanupFailed(generation));
                    }
                }
            }
            Effect::Reposition(generation) => {
                if self.current(generation, Phase::Open) {
                    if let Err(error) = crate::launcher_native::reposition(&self, generation) {
                        self.fail(generation, &error);
                    }
                }
            }
        }
    }
    pub fn fail(self: &Arc<Self>, generation: u64, error: &str) {
        crate::diagnostics::record(
            "launcher_failed",
            &format!("generation={generation} error={error}"),
        );
        self.dispatch(Event::Failed(generation));
    }
    fn press(self: &Arc<Self>, sequence: u64) {
        let Some(status) = crate::hotkey_service::internal_status() else {
            return;
        };
        // Accept only the latest counted native press, once; a JS event alone
        // cannot fabricate an activation when disabled or advance this counter.
        let mut last = self.last_press.lock().unwrap_or_else(|e| e.into_inner());
        if !last.accept(
            sequence,
            status.activations,
            status.registered,
            status.running,
            self.stopping(),
        ) {
            return;
        }
        drop(last);
        let _ = self.request(CommandView::Apps, true);
    }
}
pub(crate) fn reserve_launch(
    window: &WebviewWindow,
    request: &crate::launcher_launch::Request,
) -> crate::app_launch::Result<(Arc<Coordinator>, crate::launcher_launch::WorkerLease)> {
    use crate::app_launch::{Code, LaunchError};
    if window.label() != LABEL {
        return Err(LaunchError::new(Code::Unauthorized));
    }
    let coordinator = coordinator(window, request.generation)
        .map_err(|_| LaunchError::new(Code::SessionClosed))?;
    let lease = {
        let mut model = coordinator
            .model
            .lock()
            .map_err(|_| LaunchError::new(Code::SessionClosed))?;
        let open = model.phase == Phase::Open && !coordinator.stopping();
        let current = model.generation;
        model
            .launch
            .reserve(window.label(), current, open, request)?;
        match coordinator.launch_worker.acquire() {
            Ok(lease) => lease,
            Err(error) => {
                model.launch.finish(request.request_id, false);
                return Err(error);
            }
        }
    };
    Ok((coordinator, lease))
}

pub fn initialize(app: AppHandle) -> Result<(), String> {
    let mut global = COORDINATOR.lock().map_err(|e| e.to_string())?;
    if global.is_some() {
        return Err("Launcher coordinator already initialized.".into());
    }
    let coordinator = Arc::new(Coordinator {
        app: app.clone(),
        model: Mutex::new(Model::default()),
        operations: Mutex::new(()),
        listeners: Mutex::new(vec![]),
        stopping: AtomicBool::new(false),
        last_press: Mutex::new(ActivationGate::default()),
        timings: Mutex::new(None),
        deadline: Mutex::new(None),
        visible_rows: AtomicU8::new(0),
        launch_worker: Default::default(),
    });
    let weak = Arc::downgrade(&coordinator);
    let id = app.listen(crate::hotkey_service::PRESSED_EVENT, move |event| {
        let sequence = serde_json::from_str::<serde_json::Value>(event.payload())
            .ok()
            .and_then(|value| value.get("sequence").and_then(|v| v.as_u64()));
        if let (Some(coordinator), Some(sequence)) = (weak.upgrade(), sequence) {
            coordinator.press(sequence);
        }
    });
    coordinator.listeners.lock().unwrap().push(id);
    let weak = Arc::downgrade(&coordinator);
    let id = app.listen(crate::hotkey_service::STATUS_EVENT, move |_| {
        if let Some(coordinator) = weak.upgrade() {
            let enabled = crate::hotkey_service::internal_status()
                .is_some_and(|status| status.registered && status.running);
            if enabled || !clipboard_active() {
                coordinator.dispatch(Event::Enabled(enabled));
            }
        }
    });
    coordinator.listeners.lock().unwrap().push(id);
    *global = Some(coordinator);
    Ok(())
}

pub fn shutdown() {
    let coordinator = COORDINATOR
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    if let Some(coordinator) = coordinator {
        coordinator.stopping.store(true, Ordering::Release);
        for id in coordinator
            .listeners
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .drain(..)
        {
            coordinator.app.unlisten(id);
        }
        coordinator.dispatch(Event::Shutdown);
        // Do not join a creating WebView on the UI thread. Generation/state
        // cancellation is immediate; Tauri/OS tear down windows at process exit.
        crate::launcher_native::make_inert(&coordinator.app);
    }
}
pub struct ShutdownGuard;
impl Drop for ShutdownGuard {
    fn drop(&mut self) {
        shutdown();
    }
}

/// Leaves the shared window out of screen sharing and screenshots while it
/// shows Clipboard. Windows does the hiding; the person at the PC still sees it.
#[cfg(target_os = "windows")]
pub fn limit_capture(app: &AppHandle, view: CommandView) {
    use tauri::Manager;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE, WDA_NONE,
    };
    let hide = view == CommandView::Clipboard
        && crate::utils::get_setting_str(app, "bloom-clipboard-hide-in-capture").as_deref()
            != Some("false");
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let affinity = if hide {
        WDA_EXCLUDEFROMCAPTURE
    } else {
        WDA_NONE
    };
    if unsafe { SetWindowDisplayAffinity(hwnd, affinity) }.is_err() {
        crate::diagnostics::record("clipboard_capture", &format!("hide={hide} result=failed"));
    }
}

fn coordinator(window: &WebviewWindow, generation: u64) -> Result<Arc<Coordinator>, String> {
    if window.label() != LABEL {
        return Err("Launcher shell commands are restricted to its own window.".into());
    }
    let coordinator = COORDINATOR
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Launcher is unavailable.")?;
    let expected = coordinator
        .model
        .lock()
        .map_err(|e| e.to_string())?
        .generation;
    if !valid_session(window.label(), expected, generation, coordinator.stopping()) {
        return Err("Stale launcher session.".into());
    }
    Ok(coordinator)
}

pub fn authorize_read(window: &WebviewWindow, generation: u64) -> Result<(), String> {
    let coordinator = coordinator(window, generation)?;
    if coordinator.current(generation, Phase::Creating)
        || coordinator.current(generation, Phase::Open)
    {
        Ok(())
    } else {
        Err("Launcher is closing or closed.".into())
    }
}

impl Coordinator {
    fn request(self: &Arc<Self>, view: CommandView, toggle: bool) -> Result<(), String> {
        if self.stopping() {
            return Err("Bloom is shutting down.".into());
        }
        if let Some(window) = self.app.get_webview_window(LABEL) {
            if crate::clipboard_paste::off_desktop(&window)? {
                let generation = self.model.lock().map_err(|e| e.to_string())?.generation;
                self.dispatch(Event::Dismiss(generation, false));
            }
        }
        let previous = crate::launcher_native::invocation_context(self);
        let effects = self
            .model
            .lock()
            .map_err(|e| e.to_string())?
            .request_view(view, previous, toggle);
        for effect in effects {
            let owner = self.clone();
            tauri::async_runtime::spawn_blocking(move || owner.effect(effect));
        }
        if self.model.lock().is_ok_and(|m| m.phase == Phase::Open) {
            crate::launcher_native::activate_existing(self)?;
        }
        Ok(())
    }
}
pub fn open_view(view: CommandView, toggle: bool) -> Result<(), String> {
    let owner = COORDINATOR
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Command window unavailable.")?;
    owner.request(view, toggle)
}
#[tauri::command(async)]
pub fn command_view(
    window: WebviewWindow,
    generation: u64,
    view: Option<CommandView>,
) -> Result<CommandView, String> {
    authorize_read(&window, generation)?;
    let owner = coordinator(&window, generation)?;
    if let Some(view) = view {
        let effects = {
            let mut model = owner.model.lock().map_err(|e| e.to_string())?;
            if !model.launch.destination_available() {
                return Err("An application launch is pending.".into());
            }
            model.navigate_view(generation, view)?
        };
        for effect in effects {
            owner.clone().effect(effect);
        }
    }
    let view = owner.model.lock().map_err(|e| e.to_string())?.view;
    Ok(view)
}
pub fn clipboard_active() -> bool {
    COORDINATOR
        .lock()
        .ok()
        .and_then(|c| c.clone())
        .is_some_and(|c| {
            c.model
                .lock()
                .is_ok_and(|m| m.view == CommandView::Clipboard)
        })
}

#[tauri::command]
pub fn launcher_shell_rows(window: WebviewWindow, generation: u64, rows: u8) -> Result<(), String> {
    authorize_read(&window, generation)?;
    if rows > 7 {
        return Err("Too many visible rows.".into());
    }
    let coordinator = coordinator(&window, generation)?;
    let changed = {
        let model = coordinator.model.lock().map_err(|e| e.to_string())?;
        if !model.current(generation, Phase::Creating) && !model.current(generation, Phase::Open) {
            return Err("Stale launcher layout request.".into());
        }
        coordinator.visible_rows.swap(rows, Ordering::Relaxed) != rows
    };
    let _ = changed; // Compatibility input only; content never changes shared geometry.
    Ok(())
}
#[tauri::command]
pub fn launcher_shell_ready(window: WebviewWindow, generation: u64) -> Result<(), String> {
    let coordinator = coordinator(&window, generation)?;
    coordinator.metric(generation, "launcher_dom_ready");
    coordinator.dispatch(Event::Ready(generation));
    Ok(())
}
#[tauri::command]
pub fn launcher_shell_dismiss(window: WebviewWindow, generation: u64) -> Result<(), String> {
    coordinator(&window, generation)?.dispatch(Event::Dismiss(generation, true));
    Ok(())
}
/// Closes Search and opens Settings at the chosen setting.
#[tauri::command]
pub fn launcher_open_setting(
    app: AppHandle,
    window: WebviewWindow,
    generation: u64,
    id: String,
) -> Result<(), String> {
    let coordinator = coordinator(&window, generation)?;
    if !coordinator.current(generation, Phase::Open) {
        return Err("Launcher is closing or closed.".into());
    }
    crate::commands::open_setting(app, id)?;
    coordinator.dispatch(Event::Dismiss(generation, false));
    Ok(())
}
/// Closes Search and opens the Shelf in the Notch, ready for the keyboard.
#[tauri::command]
pub fn launcher_open_shelf(
    app: AppHandle,
    window: WebviewWindow,
    generation: u64,
) -> Result<(), String> {
    use tauri::Emitter;
    let coordinator = coordinator(&window, generation)?;
    if !coordinator.current(generation, Phase::Open) {
        return Err("Launcher is closing or closed.".into());
    }
    coordinator.dispatch(Event::Dismiss(generation, false));
    app.emit_to(crate::shelf::lead_notch(&app), "shelf-open", ())
        .map_err(|error| error.to_string())
}
#[tauri::command]
pub fn launcher_shell_input_ready(window: WebviewWindow, generation: u64) -> Result<(), String> {
    let coordinator = coordinator(&window, generation)?;
    if coordinator.current(generation, Phase::Open) {
        coordinator.dispatch(Event::InputReady(generation));
        coordinator.metric(generation, "launcher_input_ready");
    }
    Ok(())
}
