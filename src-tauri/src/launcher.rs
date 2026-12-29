//! On-demand launcher in the existing notch webview. The shortcut thread sleeps
//! in GetMessageW; it never samples keys or maintains another app/icon catalog.
use std::sync::{atomic::{AtomicIsize, AtomicU32, Ordering}, mpsc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Listener, Manager, WebviewWindow};
use windows::Win32::{Foundation::{HWND, LPARAM, WPARAM}, System::Threading::GetCurrentThreadId,
    UI::{Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_NOREPEAT},
        WindowsAndMessaging::*}};

const KEY: &str = "bloom-launcher-shortcut";
const DEFAULT: &str = "Ctrl+Shift+Space";
const CONFIGURE: u32 = WM_APP + 71;
static THREAD: AtomicU32 = AtomicU32::new(0);
static ACTIVE: AtomicIsize = AtomicIsize::new(0);
static PREVIOUS: AtomicIsize = AtomicIsize::new(0);
static SENDER: OnceLock<mpsc::Sender<Request>> = OnceLock::new();
static STATUS: Mutex<Option<ShortcutStatus>> = Mutex::new(None);

#[derive(Clone, serde::Serialize)]
pub struct ShortcutStatus { shortcut: String, registered: bool, error: Option<String>, open: bool }
#[derive(Clone, Debug, PartialEq)]
struct Shortcut { text: String, modifiers: u32, key: u32 }

fn parse(value: &str) -> Result<Option<Shortcut>, String> {
    if value == "Disabled" { return Ok(None); }
    let parts: Vec<_> = value.split('+').collect();
    if parts.len() < 2 || parts.len() > 4 { return Err("Choose Ctrl, Alt or Shift plus one key.".into()); }
    let mut modifiers = 0;
    for part in &parts[..parts.len()-1] {
        let flag = match *part { "Ctrl" => 2, "Alt" => 1, "Shift" => 4, _ => return Err("Unsupported modifier.".into()) };
        if modifiers & flag != 0 { return Err("Duplicate modifier.".into()); }
        modifiers |= flag;
    }
    let last = parts[parts.len()-1];
    let key = match last {
        "Space" => 0x20,
        _ if last.len() == 1 && last.as_bytes()[0].is_ascii_alphanumeric() => last.as_bytes()[0].to_ascii_uppercase() as u32,
        _ => last.strip_prefix('F').and_then(|s| s.parse::<u32>().ok()).filter(|n| (1..=11).contains(n)).map(|n| 0x6F+n)
            .ok_or_else(|| "Use Space, A–Z, 0–9 or F1–F11.".to_string())?,
    };
    let mut names = Vec::new();
    for (flag, name) in [(2,"Ctrl"),(1,"Alt"),(4,"Shift")] { if modifiers & flag != 0 { names.push(name.to_string()); } }
    names.push(if key == 0x20 { "Space".into() } else if key >= 0x70 { format!("F{}",key-0x6F) } else { (key as u8 as char).to_string() });
    Ok(Some(Shortcut { text: names.join("+"), modifiers, key }))
}

trait Registrar {
    fn register(&mut self, id: i32, shortcut: &Shortcut) -> Result<(), String>;
    fn unregister(&mut self, id: i32);
}
struct NativeRegistrar;
impl Registrar for NativeRegistrar {
    fn register(&mut self, id: i32, shortcut: &Shortcut) -> Result<(), String> {
        unsafe { RegisterHotKey(None, id, HOT_KEY_MODIFIERS(shortcut.modifiers) | MOD_NOREPEAT, shortcut.key) }
            .map_err(|e| format!("Shortcut unavailable. Choose another combination. ({e})"))
    }
    fn unregister(&mut self, id: i32) { unsafe { let _ = UnregisterHotKey(None, id); } }
}

// Register the replacement before persisting/releasing the old key. A conflict
// or write error leaves the previous working shortcut and setting intact.
fn replace(registrar: &mut impl Registrar, current: &mut Option<(Shortcut,i32)>, desired: Option<Shortcut>, save: impl FnOnce() -> Result<(),String>) -> Result<(),String> {
    if current.as_ref().map(|(key,_)| key) == desired.as_ref() { return save(); }
    let id = if current.as_ref().is_some_and(|(_,id)| *id == 1) { 2 } else { 1 };
    if let Some(key) = &desired { registrar.register(id,key)?; }
    if let Err(error) = save() {
        if desired.is_some() { registrar.unregister(id); }
        return Err(error);
    }
    if let Some((_,old)) = current.take() { registrar.unregister(old); }
    *current = desired.map(|key| (key,id));
    Ok(())
}

type Reply = mpsc::Sender<Result<ShortcutStatus,String>>;
struct Request { shortcut: String, persist: bool, reply: Option<Reply> }
fn publish(app: &AppHandle, shortcut: String, registered: bool, error: Option<String>) -> ShortcutStatus {
    let status = ShortcutStatus { shortcut, registered, error, open: ACTIVE.load(Ordering::SeqCst) != 0 };
    if let Ok(mut stored) = STATUS.lock() { *stored = Some(status.clone()); }
    let _ = app.emit("launcher-shortcut-status", &status);
    status
}
fn enqueue(request: Request) -> Result<(),String> {
    let thread = THREAD.load(Ordering::Acquire);
    if thread == 0 { return Err("Shortcut worker is not available.".into()); }
    SENDER.get().ok_or("Shortcut worker is not available.")?.send(request).map_err(|e| e.to_string())?;
    unsafe { PostThreadMessageW(thread, CONFIGURE, WPARAM(0), LPARAM(0)) }.map_err(|e| e.to_string())
}

pub fn setup(app: AppHandle) {
    let (tx, rx) = mpsc::channel::<Request>();
    if SENDER.set(tx).is_err() { return; }
    let (ready_tx, ready_rx) = mpsc::channel();
    let worker_app = app.clone();
    std::thread::spawn(move || {
        let mut message = MSG::default();
        unsafe { let _ = PeekMessageW(&mut message,None,0,0,PM_NOREMOVE); }
        THREAD.store(unsafe { GetCurrentThreadId() },Ordering::Release);
        let mut registrar = NativeRegistrar;
        let mut current = None;
        let desired = crate::utils::get_setting_str(&worker_app,KEY).unwrap_or_else(|| DEFAULT.into());
        let initial = parse(&desired).and_then(|key| replace(&mut registrar,&mut current,key,|| Ok(())));
        publish(&worker_app,desired,current.is_some(),initial.err());
        let _ = ready_tx.send(());
        while unsafe { GetMessageW(&mut message,None,0,0) }.0 > 0 {
            if message.message == WM_HOTKEY && current.as_ref().is_some_and(|(_,id)| *id as usize == message.wParam.0) {
                let handle = worker_app.clone();
                let _ = worker_app.run_on_main_thread(move || {
                    if ACTIVE.load(Ordering::SeqCst) != 0 { close(&handle,true); } else { let _ = open(&handle); }
                });
            } else if message.message == CONFIGURE {
                while let Ok(request) = rx.try_recv() {
                    let result = parse(&request.shortcut).and_then(|desired| {
                        let canonical = desired.as_ref().map(|s| s.text.clone()).unwrap_or_else(|| "Disabled".into());
                        replace(&mut registrar,&mut current,desired,|| {
                            if request.persist { crate::commands::save_setting(worker_app.clone(),KEY.into(),serde_json::Value::String(canonical.clone())) } else { Ok(()) }
                        })?;
                        Ok(publish(&worker_app,canonical,current.is_some(),None))
                    });
                    if let Err(error) = &result {
                        // An external edit cannot be rolled back here; report the
                        // failure while retaining the previous live registration.
                        let live = current.as_ref().map(|(s,_)| s.text.clone()).unwrap_or_else(|| "Disabled".into());
                        publish(&worker_app,live,current.is_some(),Some(error.clone()));
                    }
                    if let Some(reply) = request.reply { let _ = reply.send(result); }
                }
            }
        }
        if let Some((_,id)) = current { registrar.unregister(id); }
        THREAD.store(0,Ordering::Release);
    });
    let _ = ready_rx.recv_timeout(std::time::Duration::from_secs(3));
    // Saving emits while holding the settings lock. Queue only; never wait in
    // these callbacks or the shortcut transaction would deadlock on itself.
    for event in ["settings-changed","settings-external-changed"] {
        let handle = app.clone();
        app.listen(event,move |_| {
            let shortcut = crate::utils::get_setting_str(&handle,KEY).unwrap_or_else(|| DEFAULT.into());
            // Skip unrelated saves and our own already registered value.
            let same = STATUS.lock().ok().and_then(|s| s.as_ref().map(|s| s.shortcut == shortcut)).unwrap_or(false);
            if !same { let _ = enqueue(Request { shortcut,persist:false,reply:None }); }
        });
    }
}
pub fn shutdown() {
    let id = THREAD.load(Ordering::Acquire);
    if id != 0 { unsafe { let _ = PostThreadMessageW(id,WM_QUIT,WPARAM(0),LPARAM(0)); } }
}
pub fn active_for(hwnd: HWND) -> bool { ACTIVE.load(Ordering::SeqCst) == hwnd.0 as isize && !hwnd.0.is_null() }
fn authorize(window: &WebviewWindow, settings: bool) -> Result<(),String> {
    if window.label() == "main" || (settings && window.label() == "settings") { Ok(()) } else { Err("Launcher is only available in the primary window.".into()) }
}

fn focus(app: &AppHandle) -> Result<(),String> {
    let window = app.get_webview_window("main").ok_or("Primary window unavailable.")?;
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    if !active_for(hwnd) { return Err("Launcher is closed.".into()); }
    let _ = window.show();
    crate::utils::re_assert_topmost(hwnd);
    crate::utils::set_click_through(hwnd,false);
    window.set_focus().map_err(|e| e.to_string())?;
    unsafe { let _ = SetForegroundWindow(hwnd); }
    Ok(())
}
fn open(app: &AppHandle) -> Result<(),String> {
    if crate::state::CAPTURE_UI_ACTIVE.load(Ordering::Relaxed) { return Err("Close screen capture first.".into()); }
    let window = app.get_webview_window("main").ok_or("Primary window unavailable.")?;
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    if ACTIVE.swap(hwnd.0 as isize,Ordering::SeqCst) == 0 { PREVIOUS.store(unsafe { GetForegroundWindow() }.0 as isize,Ordering::SeqCst); }
    if let Err(error) = app.emit_to("main","launcher-open",()) { close(app,true); return Err(error.to_string()); }
    // The mounted input requests focus after its window region is updated.
    Ok(())
}
pub fn close(app: &AppHandle, restore: bool) {
    let raw = ACTIVE.swap(0,Ordering::SeqCst);
    if raw == 0 { return; }
    let hwnd = HWND(raw as *mut _);
    let previous = HWND(PREVIOUS.swap(0,Ordering::SeqCst) as *mut _);
    unsafe {
        if restore && GetForegroundWindow() == hwnd && IsWindow(Some(previous)).as_bool() { let _ = SetForegroundWindow(previous); }
    }
    crate::utils::re_assert_topmost(hwnd);
    crate::utils::set_click_through(hwnd,true);
    let _ = app.emit_to("main","launcher-close",());
}

#[tauri::command]
pub fn launcher_status(window: WebviewWindow) -> Result<ShortcutStatus,String> {
    authorize(&window,true)?;
    let mut status = STATUS.lock().map_err(|e| e.to_string())?.clone().unwrap_or(ShortcutStatus { shortcut:DEFAULT.into(),registered:false,error:Some("Shortcut worker is starting.".into()),open:false });
    status.open = ACTIVE.load(Ordering::SeqCst) != 0;
    Ok(status)
}
#[tauri::command]
pub async fn launcher_set_shortcut(window: WebviewWindow, shortcut: String) -> Result<ShortcutStatus,String> {
    authorize(&window,true)?;
    parse(&shortcut)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (tx,rx) = mpsc::channel();
        enqueue(Request { shortcut,persist:true,reply:Some(tx) })?;
        rx.recv().map_err(|e| e.to_string())?
    }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn launcher_open(app: AppHandle, window: WebviewWindow) -> Result<(),String> { authorize(&window,true)?; open(&app) }
#[tauri::command]
pub fn launcher_focus(app: AppHandle, window: WebviewWindow) -> Result<(),String> { authorize(&window,false)?; focus(&app) }
#[tauri::command]
pub fn launcher_close(app: AppHandle, window: WebviewWindow, restore_focus: bool) -> Result<(),String> { authorize(&window,false)?; close(&app,restore_focus); Ok(()) }
#[tauri::command]
pub async fn launcher_catalog(window: WebviewWindow, refresh: bool) -> Result<Vec<crate::types::AppInfo>,String> {
    authorize(&window,false)?;
    if refresh { crate::services::trigger_app_scan(); }
    let mut apps = crate::commands::get_installed_apps().await;
    for app in &mut apps { app.icon = None; }
    Ok(apps)
}
#[tauri::command]
pub async fn launcher_activate(app: AppHandle, window: WebviewWindow, path: String) -> Result<(),String> {
    authorize(&window,false)?;
    if !ACTIVE.load(Ordering::SeqCst).ne(&0) { return Err("Launcher is closed.".into()); }
    let valid = crate::state::INSTALLED_APPS_CACHE.get().and_then(|c| c.lock().ok()).is_some_and(|apps| apps.iter().any(|a| a.path == path));
    if !valid { return Err("Program is no longer in the installed catalog. Refresh the list.".into()); }
    // Exact shell/executable identity only. Shortcuts retain arguments through
    // ShellExecute; matching a PWA by browser executable would open the wrong app.
    let running = crate::commands::get_active_windows().await;
    if let Some(hwnd) = running.iter().find(|a| a.path.eq_ignore_ascii_case(&path)).and_then(|a| a.hwnd) {
        if crate::commands::focus_window(app.clone(),hwnd,None).await { return Ok(()); }
    }
    crate::commands::open_app_checked(app,path).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[derive(Default)] struct Fake { registered: Vec<i32>, fail: bool }
    impl Registrar for Fake {
        fn register(&mut self,id:i32,_:&Shortcut)->Result<(),String> { if self.fail { Err("in use".into()) } else { self.registered.push(id); Ok(()) } }
        fn unregister(&mut self,id:i32) { self.registered.retain(|value| *value != id); }
    }
    #[test] fn parses_and_canonicalizes_only_supported_keys() {
        assert_eq!(parse("Shift+Ctrl+a").unwrap().unwrap().text,"Ctrl+Shift+A");
        assert!(parse("Disabled").unwrap().is_none());
        assert_eq!(parse("Alt+F11").unwrap().unwrap().key,0x7A);
        for value in ["Space","Win+Space","Ctrl+F12","Ctrl+Ctrl+A","Ctrl+Alt+Delete","Ctrl++","Ctrl+F0","Ctrl+F99"] { assert!(parse(value).is_err(),"{value}"); }
    }
    #[test] fn failed_registration_does_not_save_or_release_old_shortcut() {
        let mut fake = Fake::default(); let mut current = None;
        replace(&mut fake,&mut current,parse(DEFAULT).unwrap(),||Ok(())).unwrap();
        fake.fail = true;
        assert!(replace(&mut fake,&mut current,parse("Alt+A").unwrap(),||panic!("must not save")).is_err());
        assert_eq!(current.unwrap().0.text,DEFAULT); assert_eq!(fake.registered,vec![1]);
    }
    #[test] fn failed_persistence_rolls_back_new_registration_and_disable() {
        let mut fake = Fake::default(); let mut current = None;
        replace(&mut fake,&mut current,parse(DEFAULT).unwrap(),||Ok(())).unwrap();
        assert!(replace(&mut fake,&mut current,parse("Alt+A").unwrap(),||Err("disk".into())).is_err());
        assert_eq!(fake.registered,vec![1]); assert_eq!(current.as_ref().unwrap().0.text,DEFAULT);
        assert!(replace(&mut fake,&mut current,None,||Err("disk".into())).is_err());
        assert_eq!(fake.registered,vec![1]);
        replace(&mut fake,&mut current,parse("Alt+A").unwrap(),||Ok(())).unwrap();
        assert_eq!(fake.registered,vec![2]);
        replace(&mut fake,&mut current,None,||Ok(())).unwrap();
        assert!(fake.registered.is_empty()); assert!(current.is_none());
    }
}
