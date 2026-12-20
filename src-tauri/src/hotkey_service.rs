//! One message-driven Windows owner thread. M1 only counts/emits presses.
use crate::hotkey::{
    Config, Engine, RawConfig, Registrar, Shortcut, Status, Store, ENABLED_KEY, SHORTCUT_KEY,
};
use std::collections::VecDeque;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::sync::{
    atomic::{AtomicBool, AtomicUsize, Ordering},
    mpsc, Arc, Mutex,
};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Listener, Manager, WebviewWindow};
use windows::Win32::Foundation::{HANDLE, WAIT_FAILED};
use windows::Win32::System::Threading::{CreateEventW, SetEvent, INFINITE};
use windows::Win32::UI::WindowsAndMessaging::{
    MsgWaitForMultipleObjects, PeekMessageW, MSG, PM_NOREMOVE, PM_REMOVE, QS_ALLINPUT, WM_HOTKEY,
    WM_QUIT,
};

pub const STATUS_EVENT: &str = "launcher-hotkey-status";
pub const PRESSED_EVENT: &str = "launcher-hotkey-pressed";
static SERVICE: Mutex<Option<Arc<Service>>> = Mutex::new(None);

struct NativeRegistrar;
impl Registrar for NativeRegistrar {
    fn register(&mut self, id: i32, shortcut: &Shortcut) -> Result<(), String> {
        #[cfg(not(test))]
        {
            use windows::Win32::UI::Input::KeyboardAndMouse::{
                RegisterHotKey, HOT_KEY_MODIFIERS, MOD_NOREPEAT,
            };
            unsafe {
                RegisterHotKey(
                    None,
                    id,
                    HOT_KEY_MODIFIERS(shortcut.modifiers) | MOD_NOREPEAT,
                    shortcut.key,
                )
            }
            .map_err(|error| format!("Shortcut unavailable; choose another combination. ({error})"))
        }
        #[cfg(test)]
        {
            let _ = (id, shortcut);
            Err("Native hotkeys are disabled in test builds.".into())
        }
    }
    fn unregister(&mut self, id: i32) -> Result<(), String> {
        #[cfg(not(test))]
        {
            unsafe { windows::Win32::UI::Input::KeyboardAndMouse::UnregisterHotKey(None, id) }
                .map_err(|error| error.to_string())
        }
        #[cfg(test)]
        {
            let _ = id;
            Err("Native hotkeys are disabled in test builds.".into())
        }
    }
}

struct SettingsStore(Arc<Service>);
impl Store for SettingsStore {
    fn read(&self) -> Result<RawConfig, String> {
        let cache = crate::state::SETTINGS_CACHE
            .get()
            .ok_or("Settings are not initialized.")?
            .lock()
            .map_err(|error| error.to_string())?;
        Ok(RawConfig::from_settings(&cache))
    }
    fn commit(&mut self, expected: &RawConfig, next: &RawConfig) -> Result<(), String> {
        let path = self
            .0
            .app
            .path()
            .app_config_dir()
            .map_err(|error| error.to_string())?
            .join("settings.json");
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        let guard = crate::state::SETTINGS_FILE_LOCK
            .lock()
            .map_err(|error| error.to_string())?;
        let mut settings = crate::utils::read_settings_file(&path)?;
        if RawConfig::from_settings(&settings) != *expected {
            return Err(
                "Shortcut settings changed concurrently. Refresh the status and retry.".into(),
            );
        }
        next.patch(&mut settings);
        crate::utils::write_settings_file(&path, &settings)?;
        crate::utils::replace_settings_cache(settings);
        drop(guard);
        // Existing consumers mirror the committed string values. Never wait in
        // these listeners: our own observer queues a coalesced reconciliation.
        for (key, value) in [(ENABLED_KEY, &next.enabled), (SHORTCUT_KEY, &next.shortcut)] {
            if self.0.is_stopping() {
                break;
            }
            let _ = self.0.app.emit(
                "settings-changed",
                serde_json::json!({"key":key,"value":value}),
            );
        }
        Ok(())
    }
}

#[derive(PartialEq, Eq)]
enum Phase {
    Queued,
    Executing,
    Cancelled,
}
impl Phase {
    fn begin(&mut self, deadline: Option<Instant>, now: Instant) -> bool {
        if *self != Self::Queued || deadline.is_some_and(|deadline| now >= deadline) {
            if *self == Self::Queued {
                *self = Self::Cancelled;
            }
            false
        } else {
            *self = Self::Executing;
            true
        }
    }
    fn cancel_if_queued(&mut self) -> bool {
        if *self == Self::Queued {
            *self = Self::Cancelled;
            true
        } else {
            false
        }
    }
}
enum Action {
    Apply(Config),
    Clipboard(Config),
    Reconcile,
}
struct Request {
    action: Action,
    reply: Option<mpsc::Sender<Result<Status, String>>>,
    phase: Arc<Mutex<Phase>>,
    deadline: Option<Instant>,
}

struct Service {
    app: AppHandle,
    wake: OwnedHandle,
    queue: Mutex<VecDeque<Request>>,
    pending: AtomicUsize,
    external_queued: AtomicBool,
    stopping: AtomicBool,
    status: Mutex<Status>,
    join: Mutex<Option<JoinHandle<()>>>,
    listeners: Mutex<Vec<tauri::EventId>>,
}

impl Service {
    fn is_stopping(&self) -> bool {
        self.stopping.load(Ordering::Acquire) || crate::state::SHUTTING_DOWN.load(Ordering::Relaxed)
    }
    fn snapshot(&self) -> Status {
        self.status
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
    }
    fn publish(&self, mut next: Status) -> Status {
        let mut status = self
            .status
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        next.pending = self.pending.load(Ordering::Acquire) != 0;
        next.revision = status.revision.saturating_add(1);
        *status = next.clone();
        drop(status);
        if !self.is_stopping() {
            let _ = self.app.emit_to("settings", STATUS_EVENT, &next);
            // Rust-only lifecycle observer; no registration-policy change.
            let _ = self
                .app
                .emit_to(tauri::EventTarget::App, STATUS_EVENT, &next);
        }
        next
    }
    fn notify_pending(&self) {
        let mut status = self
            .status
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        status.pending = self.pending.load(Ordering::Acquire) != 0;
        status.revision = status.revision.saturating_add(1);
        let next = status.clone();
        drop(status);
        if !self.is_stopping() {
            let _ = self.app.emit_to("settings", STATUS_EVENT, next);
        }
    }
    fn enqueue(&self, request: Request) -> Result<(), String> {
        let mut queue = self.queue.lock().map_err(|error| error.to_string())?;
        if self.is_stopping() {
            return Err("Hotkey service is stopping.".into());
        }
        // Reserve room for the single coalesced external-settings update.
        if queue.len() >= 32 && !matches!(&request.action, Action::Reconcile) {
            return Err("Too many shortcut requests. Wait for the current change.".into());
        }
        queue.push_back(request);
        self.pending.fetch_add(1, Ordering::AcqRel);
        if let Err(error) = unsafe { SetEvent(HANDLE(self.wake.as_raw_handle())) } {
            queue.pop_back();
            self.pending.fetch_sub(1, Ordering::AcqRel);
            return Err(error.to_string());
        }
        drop(queue);
        self.notify_pending();
        Ok(())
    }
    fn reconcile(&self) {
        if self.external_queued.swap(true, Ordering::AcqRel) {
            return;
        }
        let request = Request {
            action: Action::Reconcile,
            reply: None,
            phase: Arc::new(Mutex::new(Phase::Queued)),
            deadline: None,
        };
        if let Err(error) = self.enqueue(request) {
            self.external_queued.store(false, Ordering::Release);
            let mut status = self.snapshot();
            status.error = Some(error);
            self.publish(status);
        }
    }
    fn apply(&self, config: Config) -> Result<Status, String> {
        self.apply_action(Action::Apply(config))
    }
    fn apply_action(&self, action: Action) -> Result<Status, String> {
        let (tx, rx) = mpsc::channel();
        let phase = Arc::new(Mutex::new(Phase::Queued));
        self.enqueue(Request {
            action,
            reply: Some(tx),
            phase: phase.clone(),
            deadline: Some(Instant::now() + Duration::from_secs(5)),
        })?;
        match rx.recv_timeout(Duration::from_secs(5)) {
            Ok(result) => result,
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                Err("Hotkey worker exited. Restart Bloom Next.".into())
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                let mut phase = phase.lock().map_err(|error| error.to_string())?;
                if phase.cancel_if_queued() {
                    Err("Request cancelled before execution. Refresh the status.".into())
                } else {
                    // An atomic file write already in progress cannot be rolled
                    // back by timing out an IPC caller. Final status is emitted.
                    Err("Shortcut change is still processing. Wait for the final status; do not assume it was rolled back.".into())
                }
            }
        }
    }
}

struct Worker {
    service: Arc<Service>,
    engine: Engine,
    registrar: NativeRegistrar,
}
impl Drop for Worker {
    fn drop(&mut self) {
        self.service.stopping.store(true, Ordering::Release);
        crate::clipboard_hotkey::shutdown();
        self.engine.shutdown(&mut self.registrar);
        let mut queue = self
            .service
            .queue
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let requests: Vec<_> = queue.drain(..).collect();
        self.service.pending.store(0, Ordering::Release);
        drop(queue);
        self.engine.status.running = false;
        self.service.publish(self.engine.status.clone());
        for request in requests {
            *request
                .phase
                .lock()
                .unwrap_or_else(|error| error.into_inner()) = Phase::Cancelled;
            if let Some(reply) = request.reply {
                let _ = reply.send(Err(
                    "Hotkey service stopped before the request was executed.".into(),
                ));
            }
        }
    }
}

fn run(service: Arc<Service>) {
    let mut worker = Worker {
        service: service.clone(),
        engine: Engine::default(),
        registrar: NativeRegistrar,
    };
    let mut message = MSG::default();
    // Force a message queue before registering thread-owned hotkeys.
    unsafe {
        let _ = PeekMessageW(&mut message, None, 0, 0, PM_NOREMOVE);
    }
    let mut store = SettingsStore(service.clone());
    worker.engine.status.running = true;
    if !service.is_stopping() {
        worker.engine.apply(&mut worker.registrar, &mut store, None);
        service.publish(worker.engine.status.clone());
    }
    crate::clipboard_hotkey::restore(&service.app);
    while !service.is_stopping() {
        loop {
            if service.is_stopping() {
                break;
            }
            let request = service
                .queue
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .pop_front();
            let Some(request) = request else {
                break;
            };
            if matches!(&request.action, Action::Reconcile) {
                service.external_queued.store(false, Ordering::Release);
            }
            let execute = {
                let mut phase = request
                    .phase
                    .lock()
                    .unwrap_or_else(|error| error.into_inner());
                phase.begin(request.deadline, Instant::now())
            };
            let mut operation_error = None;
            if execute {
                if let Action::Clipboard(config) = request.action {
                    operation_error =
                        crate::clipboard_hotkey::apply(&service.app, config, true).err();
                } else {
                    worker.engine.apply(
                        &mut worker.registrar,
                        &mut store,
                        match request.action {
                            Action::Apply(config) => Some(config),
                            Action::Reconcile => None,
                            Action::Clipboard(_) => unreachable!(),
                        },
                    );
                }
            }
            service.pending.fetch_sub(1, Ordering::AcqRel);
            if service.is_stopping() {
                worker.engine.shutdown(&mut worker.registrar);
                worker.engine.status.running = false;
            }
            let status = service.publish(worker.engine.status.clone());
            if let Some(reply) = request.reply {
                let result = if let Some(error) = operation_error {
                    Err(error)
                } else if !execute {
                    Err("Shortcut request expired or was cancelled before execution.".into())
                } else if service.is_stopping() {
                    Err("Service is stopping. Configuration may have been saved; check the status after restarting.".into())
                } else {
                    Ok(status)
                };
                let _ = reply.send(result);
            }
        }
        while !service.is_stopping()
            && unsafe { PeekMessageW(&mut message, None, 0, 0, PM_REMOVE) }.as_bool()
        {
            if message.message == WM_QUIT {
                service.stopping.store(true, Ordering::Release);
                break;
            }
            if message.message == WM_HOTKEY
                && crate::clipboard_hotkey::pressed(
                    message.wParam.0 as i32,
                    (message.lParam.0 as u32) & 0x000f,
                    ((message.lParam.0 as u32) >> 16) & 0xffff,
                )
            {
                crate::clipboard_paste::capture();
                let app = service.app.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    let _ = crate::clipboard_service::open_from_hotkey(&app);
                });
                continue;
            }
            if message.message == WM_HOTKEY
                && worker.engine.pressed(
                    message.wParam.0 as i32,
                    (message.lParam.0 as u32) & 0x000f,
                    ((message.lParam.0 as u32) >> 16) & 0xffff,
                )
            {
                if service.is_stopping() {
                    break;
                }
                // Publish the counted press before the M2 observer validates it.
                service.publish(worker.engine.status.clone());
                let _ = service.app.emit(
                    PRESSED_EVENT,
                    serde_json::json!({
                        "sequence":worker.engine.status.activations,
                        "shortcut":worker.engine.status.active_shortcut,
                        "registration_id":message.wParam.0,
                    }),
                );
            }
        }
        if service.is_stopping() {
            break;
        }
        let handles = [HANDLE(service.wake.as_raw_handle())];
        if unsafe { MsgWaitForMultipleObjects(Some(&handles), false, INFINITE, QS_ALLINPUT) }
            == WAIT_FAILED
        {
            worker.engine.status.error =
                Some("Hotkey message wait failed. Restart Bloom Next.".into());
            break;
        }
    }
}

pub fn initialize(app: AppHandle) -> Result<(), String> {
    let mut global = SERVICE.lock().map_err(|error| error.to_string())?;
    if global.is_some() {
        return Err("Hotkey service already initialized.".into());
    }
    let wake =
        unsafe { CreateEventW(None, false, false, None) }.map_err(|error| error.to_string())?;
    let service = Arc::new(Service {
        app: app.clone(),
        wake: unsafe { OwnedHandle::from_raw_handle(wake.0) },
        queue: Mutex::new(VecDeque::new()),
        pending: AtomicUsize::new(0),
        external_queued: AtomicBool::new(false),
        stopping: AtomicBool::new(false),
        status: Mutex::new(Status::default()),
        join: Mutex::new(None),
        listeners: Mutex::new(Vec::new()),
    });
    for event in ["settings-changed", "settings-external-changed"] {
        let weak = Arc::downgrade(&service);
        let id = app.listen(event, move |event| {
            let relevant = serde_json::from_str::<serde_json::Value>(event.payload())
                .ok()
                .and_then(|value| {
                    value
                        .get("key")
                        .and_then(|key| key.as_str())
                        .map(|key| key == ENABLED_KEY || key == SHORTCUT_KEY)
                })
                .unwrap_or(false);
            if relevant {
                if let Some(service) = weak.upgrade() {
                    service.reconcile();
                }
            }
        });
        service.listeners.lock().unwrap().push(id);
    }
    let worker = service.clone();
    match std::thread::Builder::new()
        .name("bloom-launcher-hotkey".into())
        .spawn(move || run(worker))
    {
        Ok(join) => *service.join.lock().unwrap() = Some(join),
        Err(error) => {
            for id in service.listeners.lock().unwrap().drain(..) {
                app.unlisten(id);
            }
            return Err(error.to_string());
        }
    }
    *global = Some(service);
    Ok(())
}

pub fn shutdown() {
    let service = SERVICE
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .take();
    if let Some(service) = service {
        service.stopping.store(true, Ordering::Release);
        for id in service
            .listeners
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .drain(..)
        {
            service.app.unlisten(id);
        }
        unsafe {
            let _ = SetEvent(HANDLE(service.wake.as_raw_handle()));
        }
        // The owner thread does UnregisterHotKey before a restart releases M0's
        // desktop reservation. No worker calls run_on_main_thread or waits on UI.
        if let Some(join) = service
            .join
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .take()
        {
            if join.join().is_err() {
                crate::diagnostics::record(
                    "hotkey_worker_failed",
                    "worker panicked during cleanup",
                );
            }
        }
    }
}

pub struct ShutdownGuard;
impl Drop for ShutdownGuard {
    fn drop(&mut self) {
        shutdown();
    }
}

pub fn internal_status() -> Option<Status> {
    SERVICE
        .lock()
        .ok()?
        .as_ref()
        .map(|service| service.snapshot())
}

fn service() -> Result<Arc<Service>, String> {
    SERVICE
        .lock()
        .map_err(|error| error.to_string())?
        .clone()
        .ok_or("Hotkey service is not available.".into())
}
fn authorize(label: &str) -> Result<(), String> {
    if label == "settings" {
        Ok(())
    } else {
        Err("Only Settings may configure the launcher hotkey.".into())
    }
}

#[tauri::command]
pub fn hotkey_status(window: WebviewWindow) -> Result<Status, String> {
    authorize(window.label())?;
    Ok(service()?.snapshot())
}
#[tauri::command]
pub async fn hotkey_configure(window: WebviewWindow, config: Config) -> Result<Status, String> {
    authorize(window.label())?;
    let service = service()?;
    tauri::async_runtime::spawn_blocking(move || service.apply(config))
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cancelled_or_expired_queued_requests_never_begin_later() {
        let mut cancelled = Phase::Queued;
        assert!(cancelled.cancel_if_queued());
        assert!(!cancelled.begin(None, Instant::now()));
        let mut expired = Phase::Queued;
        assert!(!expired.begin(
            Some(Instant::now() - Duration::from_secs(1)),
            Instant::now()
        ));
        assert!(!expired.begin(None, Instant::now()));
    }
    #[test]
    fn an_executing_write_cannot_be_reported_as_cancelled_by_a_timeout() {
        let mut phase = Phase::Queued;
        assert!(phase.begin(None, Instant::now()));
        assert!(!phase.cancel_if_queued());
        assert!(!phase.begin(None, Instant::now()));
    }
    #[test]
    fn queued_requests_begin_exactly_once_before_their_deadline() {
        let mut phase = Phase::Queued;
        assert!(phase.begin(
            Some(Instant::now() + Duration::from_secs(1)),
            Instant::now()
        ));
        assert!(!phase.begin(None, Instant::now()));
    }
    #[test]
    fn only_settings_can_query_or_configure() {
        assert!(authorize("settings").is_ok());
        for label in ["main", "dock", "overlay", "main-secondary", "launcher", ""] {
            assert!(authorize(label).is_err());
        }
    }
    #[test]
    fn native_registration_is_impossible_in_unit_tests() {
        let mut registrar = NativeRegistrar;
        assert!(registrar
            .register(
                1,
                &crate::hotkey::parse(crate::hotkey::DEFAULT_SHORTCUT).unwrap()
            )
            .is_err());
        assert!(registrar.unregister(1).is_err());
    }
}

pub async fn apply_clipboard(config: Config) -> Result<(), String> {
    let service = service()?;
    tauri::async_runtime::spawn_blocking(move || service.apply_action(Action::Clipboard(config)))
        .await
        .map_err(|_| "Could not configure Clipboard shortcut.")??;
    Ok(())
}
