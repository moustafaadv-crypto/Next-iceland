//! Files dragged from another app onto the Dock.
//!
//! Holding a file over a running app brings its window forward so the drag can
//! go on inside it; dropping on the icon opens the files with that app. The
//! Dock webview decides what is under the pointer and when a hold completes.
//! File paths stay in this module: the webview only learns that files are held.
//!
//! OLE calls the target on the UI thread, so its methods only read the drag,
//! store it and emit. Window and Shell work runs on other threads.

use std::cell::Cell;
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use windows::core::{implement, Ref, BOOL, HSTRING, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, POINT, POINTL, S_OK};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::System::Com::{
    CoInitializeEx, CoTaskMemFree, CoUninitialize, IDataObject, COINIT_APARTMENTTHREADED,
    DVASPECT_CONTENT, FORMATETC, TYMED_HGLOBAL,
};
use windows::Win32::System::Ole::{
    IDropTarget, IDropTarget_Impl, RegisterDragDrop, ReleaseStgMedium, RevokeDragDrop, CF_HDROP,
    DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_NONE,
};
use windows::Win32::System::SystemServices::MODIFIERKEYS_FLAGS;
use windows::Win32::UI::Shell::{
    BHID_DataObject, DragQueryFileW, IAssocHandler, SHAssocEnumHandlers,
    SHCreateShellItemArrayFromIDLists, SHParseDisplayName, ASSOC_FILTER_NONE, HDROP,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumChildWindows, GetForegroundWindow, GetWindow, GetWindowLongW, GetWindowThreadProcessId,
    IsHungAppWindow, IsIconic, IsWindow, IsWindowVisible, SetForegroundWindow, SetWindowPos,
    ShowWindowAsync, GWL_EXSTYLE, GW_HWNDPREV, HWND_NOTOPMOST, HWND_TOPMOST, SWP_ASYNCWINDOWPOS,
    SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_RESTORE, SW_SHOWMINNOACTIVE, WS_EX_TOPMOST,
};

/// More files than this in one drag are not opened from an icon.
const MAX_FILES: usize = 200;
/// Distinct file types checked against an app in one drag.
const MAX_TYPES: usize = 8;
const MOVE_INTERVAL: Duration = Duration::from_millis(16);
const WATCH_INTERVAL: Duration = Duration::from_millis(15);
const WATCH_LIMIT: Duration = Duration::from_secs(120);

struct TargetStore(#[allow(dead_code)] Vec<IDropTarget>);
unsafe impl Send for TargetStore {}

/// Registered targets per Dock window, alive for as long as OLE holds them.
static TARGETS: Mutex<Option<HashMap<String, TargetStore>>> = Mutex::new(None);
/// The files of the current or just finished drag, with its id.
static FILES: Mutex<(u64, Vec<String>)> = Mutex::new((0, Vec::new()));
static NEXT_DRAG: AtomicU64 = AtomicU64::new(1);
/// Whether what is under the pointer takes the drop.
static ACCEPTS: AtomicBool = AtomicBool::new(false);
/// Windows this drag brought forward, oldest first.
static RAISED: Mutex<Vec<Raised>> = Mutex::new(Vec::new());
static WATCHING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Copy)]
pub(crate) struct Raised {
    window: isize,
    previous_foreground: isize,
    above: isize,
    was_minimized: bool,
}

#[derive(Clone, Serialize)]
struct DragEvent {
    phase: &'static str,
    drag: u64,
    /// Physical pixels inside the Dock window.
    x: i32,
    y: i32,
}

#[implement(IDropTarget)]
struct DockDropTarget {
    app: AppHandle,
    label: String,
    /// The Dock's toplevel window: positions are reported relative to it.
    host: HWND,
    drag: Cell<u64>,
    last_point: Cell<(i32, i32)>,
    last_move: Cell<Option<Instant>>,
}

impl DockDropTarget {
    fn emit(&self, phase: &'static str, pt: Option<&POINTL>) {
        if let Some(pt) = pt {
            let mut point = POINT { x: pt.x, y: pt.y };
            let _ = unsafe { ScreenToClient(self.host, &mut point) };
            self.last_point.set((point.x, point.y));
        }
        let (x, y) = self.last_point.get();
        let _ = self.app.emit_to(
            self.label.as_str(),
            "dock-file-drag",
            DragEvent {
                phase,
                drag: self.drag.get(),
                x,
                y,
            },
        );
    }

    /// The source says what it allows; a drop here never moves its files.
    fn effect(allowed: DROPEFFECT) -> DROPEFFECT {
        if !ACCEPTS.load(Ordering::Relaxed) {
            DROPEFFECT_NONE
        } else if allowed.0 & DROPEFFECT_COPY.0 != 0 {
            DROPEFFECT_COPY
        } else if allowed.0 & DROPEFFECT_LINK.0 != 0 {
            DROPEFFECT_LINK
        } else {
            DROPEFFECT_NONE
        }
    }
}

/// Reads the dragged file paths. Empty when the drag carries no files.
fn dragged_files(data: &IDataObject) -> Vec<String> {
    let format = FORMATETC {
        cfFormat: CF_HDROP.0,
        ptd: std::ptr::null_mut(),
        dwAspect: DVASPECT_CONTENT.0,
        lindex: -1,
        tymed: TYMED_HGLOBAL.0 as u32,
    };
    unsafe {
        let Ok(mut medium) = data.GetData(&format) else {
            return Vec::new();
        };
        let drop = HDROP(medium.u.hGlobal.0 as _);
        let count = DragQueryFileW(drop, u32::MAX, None).min(MAX_FILES as u32 + 1);
        let files = (0..count)
            .map(|index| {
                let length = DragQueryFileW(drop, index, None) as usize;
                let mut buffer = vec![0u16; length + 1];
                DragQueryFileW(drop, index, Some(&mut buffer));
                String::from_utf16_lossy(&buffer[..length])
            })
            .collect();
        ReleaseStgMedium(&mut medium);
        files
    }
}

#[allow(non_snake_case)]
impl IDropTarget_Impl for DockDropTarget_Impl {
    fn DragEnter(
        &self,
        data: Ref<'_, IDataObject>,
        _keys: MODIFIERKEYS_FLAGS,
        pt: &POINTL,
        effect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        let files = data.as_ref().map(dragged_files).unwrap_or_default();
        ACCEPTS.store(false, Ordering::Relaxed);
        unsafe { *effect = DROPEFFECT_NONE };
        if files.is_empty() {
            self.drag.set(0);
            return Ok(());
        }
        let id = NEXT_DRAG.fetch_add(1, Ordering::Relaxed);
        self.drag.set(id);
        if let Ok(mut held) = FILES.lock() {
            *held = (id, files);
        }
        self.last_move.set(None);
        self.emit("enter", Some(pt));
        Ok(())
    }

    fn DragOver(
        &self,
        _keys: MODIFIERKEYS_FLAGS,
        pt: &POINTL,
        effect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        if self.drag.get() == 0 {
            unsafe { *effect = DROPEFFECT_NONE };
            return Ok(());
        }
        // OLE repeats this call while the pointer rests, so a skipped position
        // is reported by the next one.
        let due = self
            .last_move
            .get()
            .is_none_or(|at| at.elapsed() >= MOVE_INTERVAL);
        if due {
            let before = self.last_point.get();
            let mut point = POINT { x: pt.x, y: pt.y };
            let _ = unsafe { ScreenToClient(self.host, &mut point) };
            if before != (point.x, point.y) {
                self.last_move.set(Some(Instant::now()));
                self.emit("move", Some(pt));
            }
        }
        unsafe { *effect = DockDropTarget::effect(*effect) };
        Ok(())
    }

    fn DragLeave(&self) -> windows::core::Result<()> {
        if self.drag.get() != 0 {
            self.emit("leave", None);
            self.drag.set(0);
        }
        Ok(())
    }

    fn Drop(
        &self,
        _data: Ref<'_, IDataObject>,
        _keys: MODIFIERKEYS_FLAGS,
        pt: &POINTL,
        effect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        unsafe { *effect = DockDropTarget::effect(*effect) };
        if self.drag.get() != 0 {
            self.emit("drop", Some(pt));
            self.drag.set(0);
        }
        Ok(())
    }
}

/// (Re)registers the drop target on a Dock window and its current descendants.
/// Runs on the UI thread, like the Shelf's (see shelf.rs for why both levels).
fn register(window: &WebviewWindow) {
    let Ok(host) = window.hwnd() else {
        return;
    };
    struct Context {
        app: AppHandle,
        label: String,
        host: HWND,
        targets: Vec<IDropTarget>,
    }
    unsafe fn attach(hwnd: HWND, context: &mut Context) {
        let target: IDropTarget = DockDropTarget {
            app: context.app.clone(),
            label: context.label.clone(),
            host: context.host,
            drag: Cell::new(0),
            last_point: Cell::new((0, 0)),
            last_move: Cell::new(None),
        }
        .into();
        let _ = unsafe { RevokeDragDrop(hwnd) };
        if unsafe { RegisterDragDrop(hwnd, &target) }.is_ok() {
            context.targets.push(target);
        }
    }
    unsafe extern "system" fn child(hwnd: HWND, context: LPARAM) -> BOOL {
        unsafe { attach(hwnd, &mut *(context.0 as *mut Context)) };
        BOOL(1)
    }
    let mut context = Context {
        app: window.app_handle().clone(),
        label: window.label().to_owned(),
        host,
        targets: Vec::new(),
    };
    unsafe {
        attach(host, &mut context);
        let _ = EnumChildWindows(
            Some(host),
            Some(child),
            LPARAM(&mut context as *mut Context as isize),
        );
    }
    // The replaced targets are released after the lock.
    let previous = TARGETS.lock().ok().and_then(|mut targets| {
        targets
            .get_or_insert_default()
            .insert(context.label, TargetStore(context.targets))
    });
    drop(previous);
}

pub(crate) fn is_dock(window: &WebviewWindow) -> bool {
    crate::activation::surface(window.label()) == Some("dock")
}

#[tauri::command]
pub fn setup_dock_drop(app: AppHandle, window: WebviewWindow) {
    if !is_dock(&window) {
        return;
    }
    let first = window.clone();
    let _ = app.run_on_main_thread(move || register(&first));
    // WebView2 can recreate its render child after first paint.
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        let _ = app.run_on_main_thread(move || register(&window));
    });
}

/// Tells OLE whether the item under the pointer takes the files.
#[tauri::command]
pub fn dock_drop_accept(window: WebviewWindow, accept: bool) {
    if is_dock(&window) {
        ACCEPTS.store(accept, Ordering::Relaxed);
    }
}

/// The app under the pointer, as the Dock knows it.
#[derive(serde::Deserialize)]
pub struct DropApp {
    name: String,
    path: String,
    icon_path: Option<String>,
    executable: Option<String>,
    hwnd: Option<isize>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DropSupport {
    /// Registered with Windows for every held file type.
    Open,
    /// Only bringing its window forward makes sense.
    Hold,
    /// Runs as administrator: Windows blocks drops from normal apps into it.
    Elevated,
}

fn base_name(value: &str) -> &str {
    value.rsplit(['\\', '/']).next().unwrap_or(value)
}

/// Whether a registered handler is the app the icon stands for. Desktop
/// handlers are named by executable path, packaged ones by application id.
fn handler_matches(handler: &str, app: &DropApp) -> bool {
    let handler = handler.trim().trim_matches('"').to_lowercase();
    let file = base_name(&handler);
    if handler.is_empty() || file == "applicationframehost.exe" {
        return false;
    }
    // Web apps run inside a browser's executable but don't open its files.
    let browser = match file {
        "msedge.exe" => Some("edge"),
        "chrome.exe" => Some("chrome"),
        "brave.exe" => Some("brave"),
        _ => None,
    };
    if browser.is_some_and(|browser| !app.name.to_lowercase().contains(browser)) {
        return false;
    }
    [
        Some(&app.path),
        app.icon_path.as_ref(),
        app.executable.as_ref(),
    ]
    .into_iter()
    .flatten()
    .any(|candidate| {
        let candidate = candidate.to_lowercase();
        candidate == handler || base_name(&candidate) == file
    })
}

/// The distinct types of the held files. `None` when one of them is a folder,
/// has no type, or there are too many to check while dragging.
fn file_types(files: &[String]) -> Option<Vec<String>> {
    if files.is_empty() || files.len() > MAX_FILES {
        return None;
    }
    let mut types = Vec::new();
    for file in files {
        let kind = Path::new(file).extension()?.to_str()?.to_lowercase();
        if !types.contains(&kind) {
            types.push(kind);
        }
        if types.len() > MAX_TYPES {
            return None;
        }
    }
    files
        .iter()
        .all(|file| Path::new(file).is_file())
        .then_some(types)
}

fn take_string(value: windows::core::Result<PWSTR>) -> Option<String> {
    let value = value.ok()?;
    let text = unsafe { value.to_string() }.ok();
    unsafe { CoTaskMemFree(Some(value.0 as _)) };
    text
}

/// Types an app that opens one of them can be expected to open as well.
const FAMILIES: [&[&str]; 5] = [
    &[
        "psd", "png", "jpg", "jpeg", "webp", "tif", "tiff", "bmp", "gif", "psb", "heic", "avif",
    ],
    &["ai", "psd", "eps", "pdf"],
    &[
        "txt", "md", "json", "csv", "log", "xml", "html", "css", "js", "ts",
    ],
    &["mp4", "mov", "mkv", "avi", "webm", "m4v", "wmv"],
    &["mp3", "wav", "m4a", "flac", "aac", "ogg", "wma"],
];

/// The app's handler for one type, and whether the app claims that type itself.
/// Windows also lists apps that never named it, so being listed proves little.
fn listed_handler(kind: &str, app: &DropApp) -> Option<(IAssocHandler, bool)> {
    let mut listed = None;
    unsafe {
        let handlers =
            SHAssocEnumHandlers(&HSTRING::from(format!(".{kind}")), ASSOC_FILTER_NONE).ok()?;
        loop {
            let mut next = [None];
            let mut fetched = 0;
            if handlers.Next(&mut next, Some(&mut fetched)).is_err() || fetched == 0 {
                return listed;
            }
            let Some(handler) = next[0].take() else {
                return listed;
            };
            if take_string(handler.GetName()).is_some_and(|name| handler_matches(&name, app)) {
                let claims = handler.IsRecommended() == S_OK;
                if claims {
                    return Some((handler, true));
                }
                listed.get_or_insert((handler, false));
            }
        }
    }
}

/// The handler to open one type with: the app claims the type, or one of the
/// same family. Photoshop claims `.psd` and `.png`, for
/// example, but not `.jpg`; it is also listed for `.txt`, which it can't open.
/// Needs COM on this thread.
fn handler_for(kind: &str, app: &DropApp) -> Option<IAssocHandler> {
    let (handler, claims) = listed_handler(kind, app)?;
    let related = || {
        FAMILIES
            .iter()
            .filter(|family| family.contains(&kind))
            .flat_map(|family| family.iter())
            .any(|other| *other != kind && listed_handler(other, app).is_some_and(|(_, yes)| yes))
    };
    (claims || related()).then_some(handler)
}

/// Runs Shell work on its own single-threaded apartment.
fn with_shell<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    std::thread::Builder::new()
        .name("dock-drop-shell".into())
        .spawn(move || {
            let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
            let result = work();
            if initialized {
                unsafe { CoUninitialize() };
            }
            result
        })
        .ok()?
        .join()
        .ok()
}

/// A process we may not even query the token of runs above our own level.
pub(crate) fn is_elevated(hwnd: isize) -> bool {
    use windows::Win32::Foundation::{ERROR_ACCESS_DENIED, HANDLE};
    use windows::Win32::Security::{
        GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(HWND(hwnd as *mut _), Some(&mut pid));
        if pid == 0 {
            return false;
        }
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return false;
        };
        let mut token = HANDLE::default();
        let opened = OpenProcessToken(process, TOKEN_QUERY, &mut token);
        let elevated = match opened {
            Ok(()) => {
                let mut value = TOKEN_ELEVATION::default();
                let mut size = 0;
                let read = GetTokenInformation(
                    token,
                    TokenElevation,
                    Some(&mut value as *mut _ as _),
                    std::mem::size_of::<TOKEN_ELEVATION>() as u32,
                    &mut size,
                );
                let _ = CloseHandle(token);
                read.is_ok() && value.TokenIsElevated != 0
            }
            Err(error) => error.code() == ERROR_ACCESS_DENIED.to_hresult(),
        };
        let _ = CloseHandle(process);
        elevated
    }
}

fn held_files(drag: u64) -> Option<Vec<String>> {
    let held = FILES.lock().ok()?;
    (held.0 == drag && drag != 0).then(|| held.1.clone())
}

/// What the app under the pointer can do with the held files.
#[tauri::command]
pub async fn dock_drop_support(window: WebviewWindow, drag: u64, target: DropApp) -> DropSupport {
    if !is_dock(&window) {
        return DropSupport::Hold;
    }
    tauri::async_runtime::spawn_blocking(move || {
        if target.hwnd.is_some_and(is_elevated) {
            return DropSupport::Elevated;
        }
        let Some(types) = held_files(drag).and_then(|files| file_types(&files)) else {
            return DropSupport::Hold;
        };
        let opens = with_shell(move || {
            types
                .iter()
                .all(|kind| handler_for(kind, &target).is_some())
        });
        if opens == Some(true) {
            DropSupport::Open
        } else {
            DropSupport::Hold
        }
    })
    .await
    .unwrap_or(DropSupport::Hold)
}

pub(crate) fn data_object(files: &[String]) -> windows::core::Result<IDataObject> {
    unsafe {
        let mut ids = Vec::with_capacity(files.len());
        let mut failed = None;
        for file in files {
            let mut id = std::ptr::null_mut();
            match SHParseDisplayName(&HSTRING::from(file.as_str()), None, &mut id, 0, None) {
                Ok(()) => ids.push(id as *const _),
                Err(error) => {
                    failed = Some(error);
                    break;
                }
            }
        }
        let result = match failed {
            Some(error) => Err(error),
            None => SHCreateShellItemArrayFromIDLists(&ids)
                .and_then(|items| items.BindToHandler(None, &BHID_DataObject)),
        };
        for id in ids {
            CoTaskMemFree(Some(id as _));
        }
        result
    }
}

/// Opens the dropped files with the app they were dropped on.
#[tauri::command]
pub async fn dock_drop_open(
    window: WebviewWindow,
    drag: u64,
    target: DropApp,
) -> Result<(), String> {
    if !is_dock(&window) {
        return Err("Files can only be dropped on the Dock.".into());
    }
    let failure = format!("{} can't open these files.", target.name);
    let Some(files) = held_files(drag) else {
        return Err(failure);
    };
    let running = target.hwnd;
    let opened = tauri::async_runtime::spawn_blocking(move || {
        with_shell(move || {
            let types = file_types(&files)?;
            // One handler takes the whole drop; the others only prove support.
            let handlers: Option<Vec<_>> = types
                .iter()
                .map(|kind| handler_for(kind, &target))
                .collect();
            let handler = handlers?.into_iter().next()?;
            let data = data_object(&files).ok()?;
            unsafe { handler.Invoke(&data) }.ok()
        })
        .flatten()
        .is_some()
    })
    .await
    .unwrap_or(false);
    if !opened {
        return Err(failure);
    }
    if let Some(hwnd) = running {
        tauri::async_runtime::spawn_blocking(move || raise(hwnd));
    }
    Ok(())
}

pub(crate) fn valid(hwnd: isize) -> Option<HWND> {
    let window = HWND(hwnd as *mut _);
    (hwnd != 0 && unsafe { IsWindow(Some(window)) }.as_bool()).then_some(window)
}

/// The nearest ordinary window of another process stacked above this one.
unsafe fn window_above(hwnd: HWND) -> isize {
    let mut own = 0;
    GetWindowThreadProcessId(hwnd, Some(&mut own));
    let mut next = GetWindow(hwnd, GW_HWNDPREV);
    // Bounded: the order can change while it is walked.
    for _ in 0..2000 {
        let Ok(window) = next else {
            return 0;
        };
        let mut pid = 0;
        GetWindowThreadProcessId(window, Some(&mut pid));
        if pid != own
            && IsWindowVisible(window).as_bool()
            && !IsIconic(window).as_bool()
            && GetWindowLongW(window, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 == 0
        {
            return window.0 as isize;
        }
        next = GetWindow(window, GW_HWNDPREV);
    }
    0
}

/// Brings a window forward without ever minimizing it. `None` when it is gone
/// or not responding.
pub(crate) fn raise(hwnd: isize) -> Option<Raised> {
    let window = valid(hwnd)?;
    let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
    unsafe {
        if IsHungAppWindow(window).as_bool() {
            return None;
        }
        let raised = Raised {
            window: hwnd,
            previous_foreground: GetForegroundWindow().0 as isize,
            above: window_above(window),
            was_minimized: IsIconic(window).as_bool(),
        };
        if raised.was_minimized {
            let _ = ShowWindowAsync(window, SW_RESTORE);
            let started = Instant::now();
            while IsIconic(window).as_bool() && started.elapsed() < Duration::from_millis(600) {
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        if !(SetForegroundWindow(window).as_bool() && GetForegroundWindow() == window) {
            // Windows can refuse the focus. The drag only needs the window to
            // be uncovered, so put it on top of the others without focus.
            let topmost = GetWindowLongW(window, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0;
            SetWindowPos(window, Some(HWND_TOPMOST), 0, 0, 0, 0, flags).ok()?;
            if !topmost {
                let _ = SetWindowPos(window, Some(HWND_NOTOPMOST), 0, 0, 0, 0, flags);
            }
        }
        Some(raised)
    }
}

/// Puts back the windows this drag brought forward, newest first.
fn restore_raised() {
    let raised = RAISED
        .lock()
        .map(|mut windows| std::mem::take(&mut *windows))
        .unwrap_or_default();
    let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
    for entry in raised.into_iter().rev() {
        let Some(window) = valid(entry.window) else {
            continue;
        };
        unsafe {
            if GetForegroundWindow() == window {
                if let Some(previous) = valid(entry.previous_foreground) {
                    let _ = SetForegroundWindow(previous);
                }
            }
            if entry.was_minimized {
                let _ = ShowWindowAsync(window, SW_SHOWMINNOACTIVE);
            } else if let Some(above) = valid(entry.above) {
                let _ = SetWindowPos(window, Some(above), 0, 0, 0, 0, flags);
            }
        }
    }
}

/// Once the drag has left the Dock, OLE no longer tells us how it ends. Watch
/// the button: Escape while it is held cancels the drag, releasing it ends it.
fn watch_drag() {
    if WATCHING.swap(true, Ordering::AcqRel) {
        return;
    }
    let started = std::thread::Builder::new()
        .name("dock-drop-watch".into())
        .spawn(|| {
            use windows::Win32::UI::Input::KeyboardAndMouse::{
                GetAsyncKeyState, VK_ESCAPE, VK_LBUTTON, VK_RBUTTON,
            };
            let down = |key: u16| unsafe { GetAsyncKeyState(key.into()) as u16 & 0x8000 != 0 };
            // The low bit reports a press since the last call; clear an old one.
            let _ = unsafe { GetAsyncKeyState(VK_ESCAPE.0.into()) };
            let started = Instant::now();
            while started.elapsed() < WATCH_LIMIT {
                if unsafe { GetAsyncKeyState(VK_ESCAPE.0.into()) as u16 & 0x8001 != 0 } {
                    restore_raised();
                    break;
                }
                if !down(VK_LBUTTON.0) && !down(VK_RBUTTON.0) {
                    break;
                }
                std::thread::sleep(WATCH_INTERVAL);
            }
            // A drop on the empty Dock may still restore these; the next drag
            // that raises a window starts a new list.
            WATCHING.store(false, Ordering::Release);
        });
    if started.is_err() {
        WATCHING.store(false, Ordering::Release);
    }
}

/// Brings one window forward while the files stay in hand.
#[tauri::command]
pub async fn dock_drop_raise(window: WebviewWindow, hwnd: isize) -> bool {
    if !is_dock(&window) {
        return false;
    }
    tauri::async_runtime::spawn_blocking(move || {
        if !WATCHING.load(Ordering::Acquire) {
            if let Ok(mut windows) = RAISED.lock() {
                windows.clear();
            }
        }
        let Some(raised) = raise(hwnd) else {
            return false;
        };
        if let Ok(mut windows) = RAISED.lock() {
            windows.push(raised);
        }
        watch_drag();
        true
    })
    .await
    .unwrap_or(false)
}

/// The files were let go on nothing: the windows go back where they were.
#[tauri::command]
pub async fn dock_drop_cancel(window: WebviewWindow) {
    if is_dock(&window) {
        let _ = tauri::async_runtime::spawn_blocking(restore_raised).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn app(name: &str, path: &str, executable: Option<&str>) -> DropApp {
        DropApp {
            name: name.into(),
            path: path.into(),
            icon_path: None,
            executable: executable.map(Into::into),
            hwnd: None,
        }
    }

    #[test]
    fn handlers_match_the_app_behind_the_icon() {
        let handler = r"C:\Program Files\Adobe\Photoshop.exe";
        assert!(handler_matches(
            handler,
            &app("Photoshop", r"c:\program files\adobe\photoshop.exe", None)
        ));
        assert!(handler_matches(
            handler,
            &app("Photoshop", r"C:\Menu\Photoshop.lnk", Some("photoshop.exe"))
        ));
        assert!(!handler_matches(
            handler,
            &app(
                "Illustrator",
                r"C:\Program Files\Adobe\Illustrator.exe",
                None
            )
        ));
        assert!(!handler_matches("", &app("", "", None)));
    }

    #[test]
    fn web_apps_do_not_inherit_their_browsers_file_types() {
        let edge = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe";
        assert!(handler_matches(edge, &app("Microsoft Edge", edge, None)));
        assert!(!handler_matches(edge, &app("Pinterest", edge, None)));
        let frame = r"C:\Windows\System32\ApplicationFrameHost.exe";
        assert!(!handler_matches(frame, &app("Any", frame, None)));
    }

    #[test]
    fn only_real_files_with_a_type_can_be_opened_from_an_icon() {
        let dir = std::env::temp_dir().join(format!("bloom-dock-drop-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("folder.png")).unwrap();
        let file = |name: &str| {
            let path = dir.join(name);
            std::fs::write(&path, b"x").unwrap();
            path.to_string_lossy().into_owned()
        };
        let (a, b, bare) = (file("a.PNG"), file("b.png"), file("bare"));
        assert_eq!(file_types(&[a.clone(), b]), Some(vec!["png".to_owned()]));
        assert_eq!(file_types(&[a.clone(), bare]), None);
        assert_eq!(file_types(&[]), None);
        assert_eq!(file_types(&vec![a; MAX_FILES + 1]), None);
        let folder = dir.join("folder.png").to_string_lossy().into_owned();
        assert_eq!(file_types(&[folder]), None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_drop_never_offers_to_move_the_files() {
        use windows::Win32::System::Ole::DROPEFFECT_MOVE;
        let all = DROPEFFECT(DROPEFFECT_COPY.0 | DROPEFFECT_MOVE.0 | DROPEFFECT_LINK.0);
        ACCEPTS.store(true, Ordering::Relaxed);
        assert_eq!(DockDropTarget::effect(all), DROPEFFECT_COPY);
        assert_eq!(DockDropTarget::effect(DROPEFFECT_LINK), DROPEFFECT_LINK);
        assert_eq!(DockDropTarget::effect(DROPEFFECT_MOVE), DROPEFFECT_NONE);
        ACCEPTS.store(false, Ordering::Relaxed);
        assert_eq!(DockDropTarget::effect(all), DROPEFFECT_NONE);
    }

    #[test]
    fn files_are_only_given_to_the_drag_that_holds_them() {
        *FILES.lock().unwrap() = (7, vec!["C:/a.png".into()]);
        assert!(held_files(7).is_some());
        assert!(held_files(6).is_none());
        *FILES.lock().unwrap() = (0, vec!["C:/a.png".into()]);
        assert!(held_files(0).is_none());
        *FILES.lock().unwrap() = (0, Vec::new());
    }

    /// Reads this PC's registrations, to check the rule by eye. Opens nothing.
    #[test]
    #[ignore]
    fn print_what_common_apps_open() {
        with_shell(|| {
            for exe in [
                "photoshop",
                "illustrator",
                "figma",
                "msedge",
                "notepad",
                "cursor",
                "whatsapp",
                "mspaint",
                "wmplayer",
            ] {
                let name = if exe == "msedge" {
                    "Microsoft Edge"
                } else {
                    exe
                };
                let target = app(name, &format!("{exe}.exe"), None);
                let started = Instant::now();
                let opens: Vec<_> = [
                    "jpg", "png", "psd", "ai", "svg", "pdf", "txt", "mp4", "docx", "zip",
                ]
                .into_iter()
                .filter(|kind| handler_for(kind, &target).is_some())
                .collect();
                println!("{exe}: {opens:?} in {:?}", started.elapsed());
            }
            let path = std::env::current_exe().unwrap();
            assert!(data_object(&[path.to_string_lossy().into_owned()]).is_ok());
        })
        .unwrap();
    }
}
