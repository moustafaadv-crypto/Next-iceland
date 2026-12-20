//! Explicit, session-scoped paste destination. Never bypass UIPI or attach input queues.
use crate::launcher_lifecycle::FocusTarget;
use std::sync::Mutex;
static TARGET: Mutex<FocusTarget> = Mutex::new(FocusTarget { hwnd: 0, pid: 0 });
static OPENING: Mutex<FocusTarget> = Mutex::new(FocusTarget { hwnd: 0, pid: 0 });
pub fn may_open() -> bool {
    let current = crate::launcher_native::foreground();
    OPENING
        .lock()
        .is_ok_and(|opening| current == *opening || current.pid == std::process::id())
}
pub fn remember(target: FocusTarget) {
    if let Ok(mut opening) = OPENING.lock() {
        *opening = target;
    }
    if let Ok(mut value) = TARGET.lock() {
        *value = if target.pid != std::process::id() {
            target
        } else {
            FocusTarget::default()
        };
    }
}
pub fn invalidate() {
    if let Ok(mut target) = TARGET.lock() {
        *target = FocusTarget::default();
    }
}
pub fn capture() {
    remember(crate::launcher_native::foreground());
}
pub fn eligible(target: FocusTarget, current: FocusTarget, clipboard: FocusTarget) -> bool {
    target.hwnd != 0
        && target.pid != 0
        && target.pid != std::process::id()
        && current == clipboard
        && clipboard.pid == std::process::id()
}
// OFF unless the exact persisted preference is explicitly true. No content is persisted.
use std::sync::atomic::{AtomicBool, Ordering};
static EXTENDED: AtomicBool = AtomicBool::new(false);
const EXTENDED_KEY: &str = "bloom-clipboard-extended-paste";
pub fn initialize() {
    let enabled = crate::state::SETTINGS_CACHE
        .get()
        .and_then(|s| {
            s.lock()
                .ok()
                .map(|s| s.get(EXTENDED_KEY).and_then(serde_json::Value::as_str) == Some("true"))
        })
        .unwrap_or(false);
    EXTENDED.store(enabled, Ordering::Release);
}
#[tauri::command]
pub fn clipboard_paste_status(window: tauri::WebviewWindow) -> Result<bool, String> {
    if window.label() != "settings" {
        return Err("Paste preference unavailable.".into());
    }
    Ok(EXTENDED.load(Ordering::Acquire))
}
#[tauri::command(async)]
pub fn clipboard_paste_configure(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    enabled: bool,
) -> Result<bool, String> {
    use tauri::Manager;
    if window.label() != "settings" || crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
        return Err("Paste preference unavailable.".into());
    }
    let _guard = crate::state::SETTINGS_FILE_LOCK
        .lock()
        .map_err(|_| "Settings unavailable.")?;
    let path = app
        .path()
        .app_config_dir()
        .map_err(|_| "Settings unavailable.")?
        .join("settings.json");
    let mut settings = crate::utils::read_settings_file(&path)?;
    settings.insert(EXTENDED_KEY.into(), enabled.to_string().into());
    crate::utils::write_settings_file(&path, &settings)?;
    crate::utils::replace_settings_cache(settings);
    EXTENDED.store(enabled, Ordering::Release);
    Ok(enabled)
}
#[derive(Clone, Copy, Debug, PartialEq)]
enum Transport {
    Native,
    Keyboard,
}
fn transport(extended: bool, native: bool, image: bool, read_only: bool) -> Option<Transport> {
    if read_only {
        return None;
    }
    if native && !image {
        Some(Transport::Native)
    } else if extended {
        Some(Transport::Keyboard)
    } else {
        None
    }
}
fn partial_cleanup(inserted: u32) -> (bool, bool) {
    (inserted == 2, inserted > 0 && inserted < 4)
}
trait PasteHost {
    fn in_clipboard(&self) -> bool;
    fn target_valid(&self) -> bool;
    fn modifiers_released(&self) -> bool;
    fn restore(&mut self) -> bool;
    fn target_focused(&self) -> bool;
    fn send(&mut self, transport: Transport) -> bool;
}
// One attempt only, no fallback retry once a delivery may have happened.
#[derive(Debug, PartialEq)]
pub enum PasteOutcome {
    Requested,
    CopyOnly,
    Uncertain,
}
fn deliver(host: &mut impl PasteHost, mode: Option<Transport>) -> PasteOutcome {
    let Some(mode) = mode else {
        return PasteOutcome::CopyOnly;
    };
    if !host.in_clipboard() || !host.target_valid() || !host.modifiers_released() {
        return PasteOutcome::CopyOnly;
    }
    if !host.restore() {
        return PasteOutcome::CopyOnly;
    }
    if !host.target_valid() || !host.target_focused() || !host.modifiers_released() {
        return PasteOutcome::CopyOnly;
    }
    if host.send(mode) {
        PasteOutcome::Requested
    } else {
        PasteOutcome::Uncertain
    }
}
#[cfg(test)]
pub fn paste(_: &tauri::WebviewWindow, _: bool) -> PasteOutcome {
    PasteOutcome::CopyOnly
}
#[cfg(not(test))]
pub fn paste(window: &tauri::WebviewWindow, image: bool) -> PasteOutcome {
    use native::*;
    let Ok(target) = TARGET.lock().map(|t| *t) else {
        return PasteOutcome::CopyOnly;
    };
    let Ok(hwnd) = window.hwnd() else {
        return PasteOutcome::CopyOnly;
    };
    let own = FocusTarget {
        hwnd: hwnd.0 as isize,
        pid: std::process::id(),
    };
    if !eligible(target, crate::launcher_native::foreground(), own) {
        return PasteOutcome::CopyOnly;
    }
    let Some((child, standard, read_only)) = focused_control(target) else {
        return PasteOutcome::CopyOnly;
    };
    let mode = transport(EXTENDED.load(Ordering::Acquire), standard, image, read_only);
    let mut host = NativeHost {
        window,
        target,
        own,
        child,
    };
    let delivered = deliver(&mut host, mode);
    if delivered != PasteOutcome::Requested {
        let _ = window.show();
    }
    delivered
}
#[cfg(not(test))]
mod native {
    use super::*;
    use windows::Win32::{
        Foundation::{CloseHandle, HANDLE, HWND},
        Graphics::Dwm::*,
        Security::*,
        System::{StationsAndDesktops::*, Threading::*},
        UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
    };
    fn hwnd(t: FocusTarget) -> HWND {
        HWND(t.hwnd as *mut _)
    }
    unsafe fn integrity(process: HANDLE) -> Option<u32> {
        let mut token = HANDLE::default();
        OpenProcessToken(process, TOKEN_QUERY, &mut token).ok()?;
        struct Token(HANDLE);
        impl Drop for Token {
            fn drop(&mut self) {
                unsafe {
                    let _ = CloseHandle(self.0);
                }
            }
        }
        let token = Token(token);
        let mut size = 0;
        let _ = GetTokenInformation(token.0, TokenIntegrityLevel, None, 0, &mut size);
        if size == 0 || size > 4096 {
            return None;
        }
        let mut aligned = vec![
            0usize;
            (size as usize + std::mem::size_of::<usize>() - 1)
                / std::mem::size_of::<usize>()
        ];
        GetTokenInformation(
            token.0,
            TokenIntegrityLevel,
            Some(aligned.as_mut_ptr() as *mut _),
            size,
            &mut size,
        )
        .ok()?;
        let label = &*(aligned.as_ptr() as *const TOKEN_MANDATORY_LABEL);
        let count = *GetSidSubAuthorityCount(label.Label.Sid);
        if count == 0 {
            return None;
        }
        Some(*GetSidSubAuthority(label.Label.Sid, u32::from(count - 1)))
    }
    unsafe fn same_desktop(thread: u32) -> bool {
        // Secure/input desktop changes are rejected; these APIs never switch desktops.
        let Ok(input) = OpenInputDesktop(DESKTOP_CONTROL_FLAGS(0), false, DESKTOP_READOBJECTS)
        else {
            return false;
        };
        struct Desktop(HDESK);
        impl Drop for Desktop {
            fn drop(&mut self) {
                unsafe {
                    let _ = CloseDesktop(self.0);
                }
            }
        }
        let input = Desktop(input);
        let Ok(target) = GetThreadDesktop(thread) else {
            return false;
        };
        fn name(desktop: HDESK) -> Option<Vec<u16>> {
            unsafe {
                let mut buffer = [0u16; 256];
                let mut len = 0;
                GetUserObjectInformationW(
                    HANDLE(desktop.0),
                    UOI_NAME,
                    Some(buffer.as_mut_ptr() as *mut _),
                    (buffer.len() * 2) as u32,
                    Some(&mut len),
                )
                .ok()?;
                if len as usize > buffer.len() * 2 {
                    return None;
                }
                Some(buffer[..len as usize / 2].to_vec())
            }
        }
        matches!((name(input.0),name(target)),(Some(a),Some(b)) if a==b)
    }
    pub fn valid(target: FocusTarget) -> bool {
        unsafe {
            let window = hwnd(target);
            let mut pid = 0;
            let thread = GetWindowThreadProcessId(window, Some(&mut pid));
            if thread == 0
                || pid != target.pid
                || !IsWindow(Some(window)).as_bool()
                || !IsWindowVisible(window).as_bool()
                || !IsWindowEnabled(window).as_bool()
                || IsIconic(window).as_bool()
            {
                return false;
            }
            let mut cloaked = 1u32;
            if DwmGetWindowAttribute(window, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut _, 4)
                .is_err()
                || cloaked != 0
                || !same_desktop(thread)
            {
                return false;
            }
            let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                return false;
            };
            let target_level = integrity(process);
            let own_level = integrity(GetCurrentProcess());
            let _ = CloseHandle(process);
            matches!((target_level,own_level),(Some(a),Some(b)) if a<=b)
        }
    }
    pub fn focused_control(target: FocusTarget) -> Option<(isize, bool, bool)> {
        unsafe {
            if !valid(target) {
                return None;
            }
            let thread = GetWindowThreadProcessId(hwnd(target), None);
            let mut info = GUITHREADINFO {
                cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
                ..Default::default()
            };
            GetGUIThreadInfo(thread, &mut info).ok()?;
            let child = if info.hwndFocus.0.is_null() {
                hwnd(target)
            } else {
                info.hwndFocus
            };
            if child != hwnd(target) && !IsChild(hwnd(target), child).as_bool() {
                return None;
            }
            let mut pid = 0;
            GetWindowThreadProcessId(child, Some(&mut pid));
            if pid != target.pid || !IsWindowEnabled(child).as_bool() {
                return None;
            }
            let mut class = [0u16; 128];
            let n = GetClassNameW(child, &mut class);
            let class = String::from_utf16_lossy(&class[..n.max(0) as usize]).to_ascii_lowercase();
            let standard = class == "edit" || class.starts_with("richedit");
            let read_only = standard && (GetWindowLongW(child, GWL_STYLE) as u32 & 0x0800) != 0;
            Some((child.0 as isize, standard, read_only))
        }
    }
    pub struct NativeHost<'a> {
        pub window: &'a tauri::WebviewWindow,
        pub target: FocusTarget,
        pub own: FocusTarget,
        pub child: isize,
    }
    impl PasteHost for NativeHost<'_> {
        fn in_clipboard(&self) -> bool {
            crate::launcher_native::foreground() == self.own
        }
        fn target_valid(&self) -> bool {
            valid(self.target)
                && focused_control(self.target).is_some_and(|(c, _, ro)| c == self.child && !ro)
        }
        fn modifiers_released(&self) -> bool {
            unsafe {
                [VK_CONTROL, VK_SHIFT, VK_MENU, VK_LWIN, VK_RWIN, VK_RETURN]
                    .iter()
                    .all(|key| GetAsyncKeyState(key.0 as i32) & i16::MIN == 0)
            }
        }
        fn restore(&mut self) -> bool {
            self.window.hide().is_ok()
                && unsafe { SetForegroundWindow(hwnd(self.target)).as_bool() }
        }
        fn target_focused(&self) -> bool {
            crate::launcher_native::foreground() == self.target
        }
        fn send(&mut self, transport: Transport) -> bool {
            unsafe {
                // Last boundary revalidation; synthesized input still has a residual focus race.
                if !self.target_valid() || !self.target_focused() || !self.modifiers_released() {
                    return false;
                }
                match transport {
                    Transport::Native => {
                        let mut result = 0usize;
                        SendMessageTimeoutW(
                            HWND(self.child as *mut _),
                            WM_PASTE,
                            windows::Win32::Foundation::WPARAM(0),
                            windows::Win32::Foundation::LPARAM(0),
                            SMTO_ABORTIFHUNG | SMTO_BLOCK,
                            250,
                            Some(&mut result),
                        )
                        .0 != 0
                    }
                    Transport::Keyboard => {
                        let key = |vk, up| INPUT {
                            r#type: INPUT_KEYBOARD,
                            Anonymous: INPUT_0 {
                                ki: KEYBDINPUT {
                                    wVk: vk,
                                    dwFlags: if up {
                                        KEYEVENTF_KEYUP
                                    } else {
                                        Default::default()
                                    },
                                    ..Default::default()
                                },
                            },
                        };
                        let inputs = [
                            key(VK_CONTROL, false),
                            key(VIRTUAL_KEY(0x56), false),
                            key(VIRTUAL_KEY(0x56), true),
                            key(VK_CONTROL, true),
                        ];
                        // No automatic retry, including partial insertion. No elevated helper.
                        let inserted = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
                        let (release_v, release_ctrl) = partial_cleanup(inserted);
                        if release_ctrl {
                            let mut cleanup = Vec::new();
                            if release_v {
                                cleanup.push(key(VIRTUAL_KEY(0x56), true));
                            }
                            cleanup.push(key(VK_CONTROL, true));
                            // Key-up cleanup only; no second V-down or delivery retry.
                            let _ = SendInput(&cleanup, std::mem::size_of::<INPUT>() as i32);
                        }
                        inserted == inputs.len() as u32
                    }
                }
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn destination_requires_the_exact_clipboard_context() {
        let target = FocusTarget {
            hwnd: 99,
            pid: std::process::id() + 1,
        };
        let own = FocusTarget {
            hwnd: 5,
            pid: std::process::id(),
        };
        assert!(eligible(target, own, own));
        assert!(!eligible(target, target, own));
        assert!(!eligible(FocusTarget::default(), own, own));
        assert!(!eligible(own, own, own));
    }
}

#[cfg(test)]
pub fn place(_: &tauri::WebviewWindow) -> Result<(), String> {
    Ok(())
}
#[cfg(test)]
pub fn off_desktop(_: &tauri::WebviewWindow) -> Result<bool, String> {
    Ok(false)
}
#[cfg(not(test))]
pub fn off_desktop(window: &tauri::WebviewWindow) -> Result<bool, String> {
    use windows::Win32::Graphics::Dwm::*;
    let hwnd = window.hwnd().map_err(|_| "Clipboard window unavailable.")?;
    let mut cloaked = 0u32;
    unsafe { DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut _, 4) }
        .map_err(|_| "Could not verify the active desktop.")?;
    Ok(cloaked != 0)
}
#[cfg(not(test))]
pub fn place(window: &tauri::WebviewWindow) -> Result<(), String> {
    use windows::Win32::{
        Foundation::{HWND, POINT},
        Graphics::Gdi::*,
        UI::WindowsAndMessaging::*,
    };
    let target = TARGET.lock().map(|t| *t).unwrap_or_default();
    let mut cursor = POINT::default();
    unsafe {
        let monitor = if target.hwnd != 0 && IsWindow(Some(HWND(target.hwnd as *mut _))).as_bool() {
            MonitorFromWindow(HWND(target.hwnd as *mut _), MONITOR_DEFAULTTONEAREST)
        } else {
            GetCursorPos(&mut cursor).map_err(|_| "Could not locate the active monitor.")?;
            MonitorFromPoint(cursor, MONITOR_DEFAULTTONEAREST)
        };
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(monitor, &mut info).as_bool() {
            return Err("Could not read monitor work area.".into());
        }
        let work = info.rcWork;
        let width = work.right - work.left;
        let height = work.bottom - work.top;
        if width < 100 || height < 100 {
            return Err("No usable monitor work area.".into());
        }
        let size = window
            .outer_size()
            .map_err(|_| "Clipboard size unavailable.")?;
        let w = size.width.min((width - 16) as u32);
        let h = size.height.min((height - 16) as u32);
        window
            .set_size(tauri::PhysicalSize::new(w, h))
            .map_err(|_| "Could not fit Clipboard on this monitor.")?;
        window
            .set_position(tauri::PhysicalPosition::new(
                work.left + (width - w as i32) / 2,
                work.top + (height - h as i32) / 2,
            ))
            .map_err(|_| "Could not position Clipboard.".into())
    }
}

#[cfg(test)]
mod extended_tests {
    use super::*;
    use std::cell::Cell;
    struct Fake {
        checks: Cell<usize>,
        valid_checks: usize,
        own: bool,
        modifiers: bool,
        changed_after_focus: bool,
        held_after_focus: bool,
        focus: bool,
        restored: bool,
        sends: Vec<Transport>,
        accept: bool,
    }
    impl Default for Fake {
        fn default() -> Self {
            Self {
                checks: Cell::new(0),
                valid_checks: usize::MAX,
                own: true,
                modifiers: true,
                changed_after_focus: false,
                held_after_focus: false,
                focus: true,
                restored: false,
                sends: Vec::new(),
                accept: true,
            }
        }
    }
    impl PasteHost for Fake {
        fn in_clipboard(&self) -> bool {
            self.own
        }
        fn target_valid(&self) -> bool {
            let n = self.checks.get() + 1;
            self.checks.set(n);
            n <= self.valid_checks
        }
        fn modifiers_released(&self) -> bool {
            self.modifiers && !(self.restored && self.held_after_focus)
        }
        fn restore(&mut self) -> bool {
            self.restored = true;
            self.focus
        }
        fn target_focused(&self) -> bool {
            self.focus && !self.changed_after_focus
        }
        fn send(&mut self, t: Transport) -> bool {
            self.sends.push(t);
            self.accept
        }
    }
    #[test]
    fn safe_is_default_and_readonly_never_gets_extended() {
        assert_eq!(transport(false, false, false, false), None);
        assert_eq!(
            transport(false, true, false, false),
            Some(Transport::Native)
        );
        assert_eq!(transport(false, true, true, false), None);
        assert_eq!(
            transport(true, false, true, false),
            Some(Transport::Keyboard)
        );
        assert_eq!(transport(true, true, false, false), Some(Transport::Native));
        assert_eq!(transport(true, true, true, true), None);
    }
    #[test]
    fn explicit_extended_delivers_once_only_after_validation() {
        let mut h = Fake::default();
        assert_eq!(
            deliver(&mut h, transport(true, false, false, false)),
            PasteOutcome::Requested
        );
        assert!(h.restored);
        assert_eq!(h.sends, [Transport::Keyboard]);
    }
    #[test]
    fn target_desktop_changes_and_failed_focus_cancel_delivery() {
        for checks in [0, 1] {
            let mut h = Fake {
                valid_checks: checks,
                ..Default::default()
            };
            assert_eq!(
                deliver(&mut h, Some(Transport::Keyboard)),
                PasteOutcome::CopyOnly
            );
            assert!(h.sends.is_empty());
        }
        let mut h = Fake {
            focus: false,
            ..Default::default()
        };
        assert_eq!(
            deliver(&mut h, Some(Transport::Keyboard)),
            PasteOutcome::CopyOnly
        );
        assert!(h.sends.is_empty());
    }
    #[test]
    fn held_modifiers_and_external_foreground_never_deliver() {
        for (own, modifiers) in [(true, false), (false, true)] {
            let mut h = Fake {
                own,
                modifiers,
                ..Default::default()
            };
            assert_eq!(
                deliver(&mut h, Some(Transport::Keyboard)),
                PasteOutcome::CopyOnly
            );
            assert!(!h.restored);
            assert!(h.sends.is_empty());
        }
    }
    #[test]
    fn uncertain_native_or_keyboard_delivery_is_not_retried() {
        for mode in [Transport::Native, Transport::Keyboard] {
            let mut h = Fake {
                accept: false,
                ..Default::default()
            };
            assert_eq!(deliver(&mut h, Some(mode)), PasteOutcome::Uncertain);
            assert_eq!(h.sends, [mode]);
        }
    }

    #[test]
    fn modifier_press_or_foreground_change_after_restore_cancels() {
        for (changed_after_focus, held_after_focus) in [(true, false), (false, true)] {
            let mut h = Fake {
                changed_after_focus,
                held_after_focus,
                ..Default::default()
            };
            assert_eq!(
                deliver(&mut h, Some(Transport::Keyboard)),
                PasteOutcome::CopyOnly
            );
            assert!(h.restored && h.sends.is_empty());
        }
    }
    #[test]
    fn partial_delivery_only_releases_owned_keys_and_never_retries_v_down() {
        assert_eq!(partial_cleanup(0), (false, false));
        assert_eq!(partial_cleanup(1), (false, true));
        assert_eq!(partial_cleanup(2), (true, true));
        assert_eq!(partial_cleanup(3), (false, true));
        assert_eq!(partial_cleanup(4), (false, false));
    }
}
