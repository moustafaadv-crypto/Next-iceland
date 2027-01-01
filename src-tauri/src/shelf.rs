//! OS drop target for the notch (files and selected text).
//!
//! Tauri/wry registers its own drop targets on the WebView2 child windows that
//! exist when the webview is built. The notch window is created hidden and
//! WebView2 creates/recreates its render child later, so those targets can be
//! stale — and OLE does not fall back to ancestors, so a drag over the notch
//! finds nothing. This module revokes any existing target and registers ours on
//! the toplevel and every current descendant, after the webview has painted.
//! Every Notch window has its own, and a drag is told only to the one under it.

use std::cell::UnsafeCell;
use std::collections::HashMap;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};
use windows::core::{implement, Ref, BOOL};
use windows::Win32::Foundation::{HWND, LPARAM, POINT, POINTL};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::System::Com::{
    CoInitializeEx, IDataObject, COINIT_APARTMENTTHREADED, DVASPECT_CONTENT, FORMATETC,
    TYMED_HGLOBAL,
};
use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
use windows::Win32::System::Ole::{
    IDropTarget, IDropTarget_Impl, RegisterDragDrop, ReleaseStgMedium, RevokeDragDrop, CF_HDROP,
    CF_UNICODETEXT, DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_NONE,
};
use windows::Win32::System::SystemServices::MODIFIERKEYS_FLAGS;
use windows::Win32::UI::Shell::{DragFinish, DragQueryFileW, HDROP};
use windows::Win32::UI::WindowsAndMessaging::EnumChildWindows;

/// Upper bound on accepted text drops (~128k UTF-16 units). Anything larger is
/// treated as unsupported rather than truncated.
const MAX_TEXT_UNITS: usize = 1 << 17;

/// Keeps every registered target alive for as long as OLE holds it, by Notch
/// window. The COM pointers are only ever used by OLE, which marshals calls
/// itself.
struct TargetStore(#[allow(dead_code)] HashMap<String, Vec<IDropTarget>>);
unsafe impl Send for TargetStore {}

static SHELF_DROP_TARGETS: Mutex<Option<TargetStore>> = Mutex::new(None);

/// What a drag carries that we accept.
enum DragPayload {
    Files(Vec<String>, HDROP),
    Text(String),
}

#[implement(IDropTarget)]
struct ShelfDropTarget {
    app: AppHandle,
    /// The Notch window it belongs to, the only one told.
    label: String,
    hwnd: HWND,
    enter_valid: UnsafeCell<bool>,
    cursor_effect: UnsafeCell<DROPEFFECT>,
}

impl ShelfDropTarget {
    /// Files first (CF_HDROP), then selected text (CF_UNICODETEXT). `None` when
    /// the drag carries neither.
    unsafe fn extract(data: &IDataObject) -> Option<DragPayload> {
        if let Some((paths, hdrop)) = unsafe { Self::extract_files(data) } {
            return Some(DragPayload::Files(paths, hdrop));
        }
        unsafe { Self::extract_text(data) }.map(DragPayload::Text)
    }

    /// Reads CF_HDROP from the drag data. `None` when the drag carries no files.
    unsafe fn extract_files(data: &IDataObject) -> Option<(Vec<String>, HDROP)> {
        let format = FORMATETC {
            cfFormat: CF_HDROP.0,
            ptd: std::ptr::null_mut(),
            dwAspect: DVASPECT_CONTENT.0,
            lindex: -1,
            tymed: TYMED_HGLOBAL.0 as u32,
        };
        let medium = data.GetData(&format).ok()?;
        let hdrop = HDROP(medium.u.hGlobal.0 as _);
        let count = DragQueryFileW(hdrop, 0xFFFFFFFF, None);
        if count == 0 {
            unsafe { DragFinish(hdrop) };
            return None;
        }
        let mut paths = Vec::with_capacity(count as usize);
        for i in 0..count {
            let len = DragQueryFileW(hdrop, i, None) as usize;
            let mut buf = vec![0u16; len + 1];
            DragQueryFileW(hdrop, i, Some(&mut buf));
            paths.push(String::from_utf16_lossy(&buf[..len]));
        }
        Some((paths, hdrop))
    }

    /// Reads CF_UNICODETEXT (selected text dragged from another app). `None`
    /// when absent, empty, or unreasonably large.
    unsafe fn extract_text(data: &IDataObject) -> Option<String> {
        let format = FORMATETC {
            cfFormat: CF_UNICODETEXT.0,
            ptd: std::ptr::null_mut(),
            dwAspect: DVASPECT_CONTENT.0,
            lindex: -1,
            tymed: TYMED_HGLOBAL.0 as u32,
        };
        let mut medium = data.GetData(&format).ok()?;
        let ptr = GlobalLock(medium.u.hGlobal) as *const u16;
        if ptr.is_null() {
            ReleaseStgMedium(&mut medium);
            return None;
        }

        // Bound the scan by the allocation: a malformed data object could
        // offer a buffer without a terminator.
        let alloc_units = (GlobalSize(medium.u.hGlobal) / 2) as usize;
        let max_units = alloc_units.min(MAX_TEXT_UNITS);
        let mut len = 0usize;
        while len < max_units && *ptr.add(len) != 0 {
            len += 1;
        }
        let text = if len >= MAX_TEXT_UNITS || len >= max_units {
            None
        } else {
            Some(String::from_utf16_lossy(std::slice::from_raw_parts(
                ptr, len,
            )))
        };
        let _ = GlobalUnlock(medium.u.hGlobal);
        ReleaseStgMedium(&mut medium);

        match text {
            Some(t) if !t.trim().is_empty() => Some(t),
            _ => None,
        }
    }

    fn tell(&self, event: &str, payload: serde_json::Value) {
        let _ = self.app.emit_to(self.label.as_str(), event, payload);
    }

    unsafe fn client_point(&self, pt: &POINTL) -> POINT {
        let mut point = POINT { x: pt.x, y: pt.y };
        let _ = ScreenToClient(self.hwnd, &mut point);
        point
    }
}

#[allow(non_snake_case)]
impl IDropTarget_Impl for ShelfDropTarget_Impl {
    fn DragEnter(
        &self,
        pdata: Ref<'_, IDataObject>,
        _keys: MODIFIERKEYS_FLAGS,
        pt: &POINTL,
        effect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        let payload = pdata
            .as_ref()
            .and_then(|data| unsafe { ShelfDropTarget::extract(data) });
        let Some(payload) = payload else {
            unsafe {
                *self.enter_valid.get() = false;
                *self.cursor_effect.get() = DROPEFFECT_NONE;
                *effect = DROPEFFECT_NONE;
            }
            return Ok(());
        };

        unsafe {
            *self.enter_valid.get() = true;
            *self.cursor_effect.get() = DROPEFFECT_COPY;
            *effect = DROPEFFECT_COPY;
        }

        let point = unsafe { self.client_point(pt) };
        match payload {
            DragPayload::Files(paths, hdrop) => {
                self.tell(
                    "shelf-drag-enter",
                    serde_json::json!({ "paths": paths, "position": { "x": point.x, "y": point.y } }),
                );
                unsafe { DragFinish(hdrop) };
            }
            DragPayload::Text(text) => {
                self.tell(
                    "shelf-drag-enter",
                    serde_json::json!({ "text": text, "position": { "x": point.x, "y": point.y } }),
                );
            }
        }
        Ok(())
    }

    fn DragOver(
        &self,
        _keys: MODIFIERKEYS_FLAGS,
        _pt: &POINTL,
        effect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        unsafe { *effect = *self.cursor_effect.get() };
        Ok(())
    }

    fn DragLeave(&self) -> windows::core::Result<()> {
        if unsafe { *self.enter_valid.get() } {
            unsafe { *self.enter_valid.get() = false };
            self.tell("shelf-drag-leave", serde_json::Value::Null);
        }
        Ok(())
    }

    fn Drop(
        &self,
        pdata: Ref<'_, IDataObject>,
        _keys: MODIFIERKEYS_FLAGS,
        _pt: &POINTL,
        effect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        // `effect` arrives holding everything the source allows, moving
        // included. Left as it is, the source is told its files were moved
        // and may delete the originals.
        unsafe { *effect = DROPEFFECT_NONE };
        if unsafe { *self.enter_valid.get() } {
            unsafe { *self.enter_valid.get() = false };
            let payload = pdata
                .as_ref()
                .and_then(|data| unsafe { ShelfDropTarget::extract(data) });
            if payload.is_some() {
                unsafe { *effect = DROPEFFECT_COPY };
            }
            match payload {
                Some(DragPayload::Files(paths, hdrop)) => {
                    self.tell("shelf-drag-drop", serde_json::json!({ "paths": paths }));
                    unsafe { DragFinish(hdrop) };
                }
                Some(DragPayload::Text(text)) => {
                    self.tell("shelf-drag-drop", serde_json::json!({ "text": text }));
                }
                None => {}
            }
        }
        Ok(())
    }
}

/// The display of a Notch window, or `None` for any other window.
fn notch_display(label: &str) -> Option<usize> {
    if crate::activation::surface(label) != Some("main") {
        return None;
    }
    match label {
        "main" => Some(1),
        "main-secondary" => Some(2),
        other => other.strip_prefix("main-display-")?.parse().ok(),
    }
}

/// The Notch that speaks for all: the lowest selected display with a window.
/// `main` always exists, so it is the answer when there is no other. The same
/// rule as `leadDisplay` in src/hooks/useLeadNotch.ts.
fn lead_of(labels: impl Iterator<Item = String>, selected: impl Fn(usize) -> bool) -> String {
    labels
        .filter_map(|label| Some((notch_display(&label)?, label)))
        .filter(|(display, _)| selected(*display))
        .min()
        .map_or_else(|| "main".into(), |(_, label)| label)
}

/// Reads the cached settings and the window list only; never waits on the UI.
pub fn lead_notch(app: &AppHandle) -> String {
    lead_of(app.webview_windows().into_keys(), |display| {
        crate::multi_monitor::selected(app, "notch", display)
    })
}

/// (Re)registers the shelf drop target on every Notch window and all its
/// current descendants. Safe to call repeatedly: existing registrations are
/// replaced, and those of a window that is gone are let go.
pub fn setup(app: &AppHandle) {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
    }
    let mut targets = HashMap::new();
    for (label, window) in app.webview_windows() {
        if notch_display(&label).is_none() {
            continue;
        }
        // A window closing with its display has no handle left.
        if let Ok(hwnd) = window.hwnd() {
            let own = register(app, &label, hwnd);
            targets.insert(label, own);
        }
    }
    // The targets before are let go after the lock: OLE no longer has them.
    let before = SHELF_DROP_TARGETS
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .replace(TargetStore(targets));
    drop(before);
}

fn register(app: &AppHandle, label: &str, hwnd: HWND) -> Vec<IDropTarget> {
    struct Ctx<'a> {
        app: &'a AppHandle,
        label: &'a str,
        targets: Vec<IDropTarget>,
    }

    unsafe extern "system" fn child_proc(child: HWND, lparam: LPARAM) -> BOOL {
        let ctx = unsafe { &mut *(lparam.0 as *mut Ctx) };
        unsafe { inject(child, ctx.app, ctx.label, &mut ctx.targets) };
        BOOL(1)
    }

    let mut ctx = Ctx {
        app,
        label,
        targets: Vec::new(),
    };
    unsafe {
        inject(hwnd, app, label, &mut ctx.targets);
        let _ = EnumChildWindows(
            Some(hwnd),
            Some(child_proc),
            LPARAM(&mut ctx as *mut Ctx as isize),
        );
    }
    ctx.targets
}

unsafe fn inject(hwnd: HWND, app: &AppHandle, label: &str, out: &mut Vec<IDropTarget>) {
    let target: IDropTarget = ShelfDropTarget {
        app: app.clone(),
        label: label.to_string(),
        hwnd,
        enter_valid: UnsafeCell::new(false),
        cursor_effect: UnsafeCell::new(DROPEFFECT_NONE),
    }
    .into();
    let _ = unsafe { RevokeDragDrop(hwnd) };
    if unsafe { RegisterDragDrop(hwnd, &target) }.is_ok() {
        out.push(target);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_lowest_selected_notch_with_a_window_leads() {
        let all = [
            "dock",
            "main-display-3",
            "main-secondary",
            "main",
            "settings",
        ];
        let lead = |labels: &[&str], on: &[usize]| {
            lead_of(labels.iter().map(|label| label.to_string()), |display| {
                on.contains(&display)
            })
        };
        assert_eq!(lead(&all, &[1, 2, 3]), "main");
        assert_eq!(lead(&all, &[2, 3]), "main-secondary");
        assert_eq!(lead(&all, &[3]), "main-display-3");
        // Its display was unplugged, or nothing is selected.
        assert_eq!(lead(&["main", "dock"], &[2]), "main");
        assert_eq!(lead(&all, &[]), "main");
    }

    #[test]
    fn only_notch_windows_have_a_display() {
        assert_eq!(notch_display("main"), Some(1));
        assert_eq!(notch_display("main-secondary"), Some(2));
        assert_eq!(notch_display("main-display-4"), Some(4));
        for label in ["dock", "dock-secondary", "main-display-1", "launcher"] {
            assert_eq!(notch_display(label), None);
        }
    }
}
