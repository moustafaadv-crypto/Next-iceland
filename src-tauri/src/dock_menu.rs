//! Which Dock has a menu open, and closing it on a press elsewhere.
//!
//! The main Dock's menu lives in MENU_IS_OPEN and MENU_RECT: the pointer code
//! makes the window clickable over that rectangle, and the mouse hook closes
//! the menu on an outside press. Docks on other displays are always clickable,
//! so they must never write there: each report of theirs ("no menu here")
//! used to turn the main Dock's open menu click-through.

use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use std::time::Duration;

use tauri::{Emitter, Window};
use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::Graphics::Gdi::{CreateRectRgn, DeleteObject, GetWindowRgn, PtInRegion};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetWindowRect};

use crate::state::{MENU_IS_OPEN, MENU_RECT};
use crate::types::IntRect;

/// Open menus of the other displays' Docks, each with its opening number.
static OTHERS: Mutex<Option<(u64, HashMap<String, u64>)>> = Mutex::new(None);

/// Records a Dock's report. Returns the opening number when a Dock on another
/// display has just opened a menu and needs watching.
fn report(label: &str, open: bool, rect: Option<IntRect>) -> Option<u64> {
    if label == "dock" {
        MENU_IS_OPEN.store(open, Ordering::Relaxed);
        if let Ok(mut current) = MENU_RECT.lock() {
            *current = rect;
        }
        return None;
    }
    let mut others = OTHERS.lock().ok()?;
    let (count, menus) = others.get_or_insert_default();
    if !open {
        menus.remove(label);
        return None;
    }
    if menus.contains_key(label) {
        return None;
    }
    *count += 1;
    menus.insert(label.to_owned(), *count);
    Some(*count)
}

fn still_open(label: &str, opening: u64) -> bool {
    OTHERS.lock().is_ok_and(|others| {
        others
            .as_ref()
            .is_some_and(|(_, menus)| menus.get(label) == Some(&opening))
    })
}

/// Whether the window draws at `point`. None once the window is gone.
fn covers(hwnd: HWND, point: POINT) -> Option<bool> {
    unsafe {
        let mut bounds = RECT::default();
        GetWindowRect(hwnd, &mut bounds).ok()?;
        let (x, y) = (point.x - bounds.left, point.y - bounds.top);
        let region = CreateRectRgn(0, 0, 0, 0);
        // No region yet means the whole window.
        let inside = if GetWindowRgn(hwnd, region).0 == 0 {
            x >= 0 && y >= 0 && point.x < bounds.right && point.y < bounds.bottom
        } else {
            PtInRegion(region, x, y).as_bool()
        };
        let _ = DeleteObject(region.into());
        Some(inside)
    }
}

/// Pressed now, or pressed and let go since the last look.
fn pressed() -> bool {
    let left = unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) };
    let right = unsafe { GetAsyncKeyState(VK_RBUTTON.0 as i32) };
    left != 0 || right != 0
}

/// Waits on its own thread, only while the menu is open.
fn watch(window: Window, opening: u64) {
    let Ok(hwnd) = window.hwnd().map(|hwnd| hwnd.0 as isize) else {
        return;
    };
    std::thread::spawn(move || {
        pressed();
        while still_open(window.label(), opening) {
            std::thread::sleep(Duration::from_millis(25));
            if !pressed() {
                continue;
            }
            let mut point = POINT::default();
            if unsafe { GetCursorPos(&mut point) }.is_err() {
                continue;
            }
            if covers(HWND(hwnd as *mut _), point) == Some(true) {
                continue;
            }
            if still_open(window.label(), opening) {
                report(window.label(), false, None);
                let _ = window.emit_to(window.label(), "dock-dismiss-menu", ());
            }
            return;
        }
    });
}

#[tauri::command]
pub async fn set_menu_open(window: Window, open: bool, rect: Option<IntRect>) {
    if crate::activation::surface(window.label()) != Some("dock") {
        return;
    }
    if let Some(opening) = report(window.label(), open, rect) {
        watch(window, opening);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn another_displays_dock_never_closes_the_main_docks_menu() {
        let rect = IntRect {
            x: 10,
            y: 20,
            width: 216,
            height: 240,
        };
        report("dock", true, Some(rect));
        assert_eq!(report("dock-secondary", false, None), None);
        assert!(MENU_IS_OPEN.load(Ordering::Relaxed));
        assert_eq!(MENU_RECT.lock().unwrap().map(|r| r.width), Some(216));

        // Its own menu is watched once, however often it reports.
        let first = report("dock-secondary", true, Some(rect)).unwrap();
        assert_eq!(report("dock-secondary", true, Some(rect)), None);
        assert!(still_open("dock-secondary", first));
        report("dock-secondary", false, None);
        assert!(!still_open("dock-secondary", first));
        let second = report("dock-secondary", true, Some(rect)).unwrap();
        assert!(second != first && !still_open("dock-secondary", first));

        report("dock-secondary", false, None);
        report("dock", false, None);
        assert!(!MENU_IS_OPEN.load(Ordering::Relaxed));
    }
}
