//! Clips a Bloom window to the parts of the screen its UI actually draws on.
//!
//! Bloom's windows are large transparent rectangles (the notch window spans
//! the whole top band of the screen). Wherever such a window catches input,
//! it swallows clicks meant for the apps underneath, even where it draws
//! nothing. A window region (`SetWindowRgn`) limits both drawing and hit
//! testing to the given rectangles, so outside them the window doesn't exist
//! for input at all. Each webview reports the rectangles it needs, in its own
//! CSS pixels, whenever they change.

use tauri::Window;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    CombineRgn, CreateRectRgn, DeleteObject, SetWindowRgn, RGN_OR,
};
use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{WM_NCACTIVATE, WM_NCDESTROY, WM_NCPAINT};

use crate::types::IntRect;

const FRAME_SUBCLASS: usize = 0x424C_4652;
// Undocumented theme messages that also paint a caption.
const WM_NCUAHDRAWCAPTION: u32 = 0x00AE;
const WM_NCUAHDRAWFRAME: u32 = 0x00AF;

/// Stops Windows painting a title bar on a Bloom window.
///
/// Tauri's undecorated windows keep WS_CAPTION and only hide it by giving the
/// client area the whole window. A window region turns off the compositor's
/// own frame, so Windows falls back to painting the old caption directly,
/// over the client area, whenever the window's active state changes: light
/// strips beside the notch.
unsafe extern "system" fn frameless_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    match message {
        WM_NCPAINT | WM_NCUAHDRAWCAPTION | WM_NCUAHDRAWFRAME => LRESULT(0),
        // -1 asks for the change without the painting. Tauri still sees the
        // message, which is how it follows the window's focus.
        WM_NCACTIVATE => DefSubclassProc(hwnd, message, wparam, LPARAM(-1)),
        WM_NCDESTROY => {
            let _ = RemoveWindowSubclass(hwnd, Some(frameless_proc), FRAME_SUBCLASS);
            DefSubclassProc(hwnd, message, wparam, lparam)
        }
        _ => DefSubclassProc(hwnd, message, wparam, lparam),
    }
}

/// Must run on the window's own thread, as Tauri's synchronous commands do.
/// Repeating it for the same window changes nothing.
fn suppress_frame(hwnd: HWND) -> bool {
    unsafe { SetWindowSubclass(hwnd, Some(frameless_proc), FRAME_SUBCLASS, 0) }.as_bool()
}

/// The rectangles in physical window pixels: scaled by the window's DPI scale,
/// rounded outwards so nothing drawn at a fractional edge is clipped, and with
/// empty ones dropped.
fn physical_rects(rects: &[IntRect], scale: f64) -> Vec<RECT> {
    rects
        .iter()
        .filter(|r| r.width > 0 && r.height > 0)
        .map(|r| RECT {
            left: (r.x as f64 * scale).floor() as i32,
            top: (r.y as f64 * scale).floor() as i32,
            right: ((r.x + r.width) as f64 * scale).ceil() as i32,
            bottom: ((r.y + r.height) as f64 * scale).ceil() as i32,
        })
        .collect()
}

/// Sets the calling window's region to the union of `rects` (CSS pixels of
/// the window). An empty list leaves the window with an empty region: it draws
/// nothing and takes no input until the next call.
#[tauri::command]
pub fn set_window_region(window: Window, rects: Vec<IntRect>) {
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let scale = window.scale_factor().unwrap_or(1.0);
    // A region on a window that isn't layered turns its transparent pixels
    // opaque (see set_click_through). Make sure it's layered before the region
    // lands, keeping whatever click-through state it has.
    let click_through = unsafe {
        use windows::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, GWL_EXSTYLE, WS_EX_TRANSPARENT,
        };
        GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TRANSPARENT.0 != 0
    };
    crate::utils::set_click_through(hwnd, click_through);
    if !suppress_frame(hwnd) {
        eprintln!("[Bloom] Could not suppress the native window frame");
    }
    unsafe {
        let region = CreateRectRgn(0, 0, 0, 0);
        for rect in physical_rects(&rects, scale) {
            let part = CreateRectRgn(rect.left, rect.top, rect.right, rect.bottom);
            CombineRgn(Some(region), Some(region), Some(part), RGN_OR);
            let _ = DeleteObject(part.into());
        }
        // The system owns the region from here on, so it isn't deleted on
        // success. Redraw so the newly uncovered parts paint.
        if SetWindowRgn(hwnd, Some(region), true) == 0 {
            let _ = DeleteObject(region.into());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: i32, y: i32, width: i32, height: i32) -> IntRect {
        IntRect {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn scales_and_rounds_outwards() {
        let scaled = physical_rects(&[rect(10, 0, 101, 45)], 1.25);
        assert_eq!(
            scaled,
            vec![RECT {
                left: 12,
                top: 0,
                right: 139,
                bottom: 57
            }]
        );
    }

    unsafe extern "system" fn undecorated_proc(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        use windows::Win32::UI::WindowsAndMessaging::{DefWindowProcW, WM_NCCALCSIZE};
        // As Tauri does without decorations: the client area takes it all.
        if message == WM_NCCALCSIZE && wparam.0 != 0 {
            return LRESULT(0);
        }
        DefWindowProcW(hwnd, message, wparam, lparam)
    }

    /// Pixels Windows paints on a black, captioned, region-clipped window when
    /// its active state changes. The window sits outside every display.
    fn caption_pixels(suppressed: bool) -> usize {
        use windows::core::w;
        use windows::Win32::Graphics::Gdi::{
            FillRect, GetPixel, GetStockObject, GetWindowDC, ReleaseDC, BLACK_BRUSH, HBRUSH,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, DispatchMessageW, PeekMessageW, RegisterClassW,
            SendMessageW, SetWindowPos, MSG, PM_REMOVE, SWP_FRAMECHANGED, SWP_NOACTIVATE,
            SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW, WNDCLASSW, WS_CAPTION,
            WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_SYSMENU,
        };
        unsafe {
            RegisterClassW(&WNDCLASSW {
                lpfnWndProc: Some(undecorated_proc),
                lpszClassName: w!("BloomFramelessTest"),
                ..Default::default()
            });
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED,
                w!("BloomFramelessTest"),
                w!("Bloom"),
                WS_CAPTION | WS_SYSMENU,
                -20000,
                -20000,
                400,
                100,
                None,
                None,
                None,
                None,
            )
            .unwrap();
            windows::Win32::UI::WindowsAndMessaging::SetLayeredWindowAttributes(
                hwnd,
                windows::Win32::Foundation::COLORREF(0),
                255,
                windows::Win32::UI::WindowsAndMessaging::LWA_ALPHA,
            )
            .unwrap();
            if suppressed {
                assert!(suppress_frame(hwnd));
                assert!(suppress_frame(hwnd), "repeating it must be harmless");
            }
            SetWindowRgn(hwnd, Some(CreateRectRgn(50, 0, 350, 60)), true);
            SetWindowPos(
                hwnd,
                None,
                0,
                0,
                0,
                0,
                SWP_NOMOVE
                    | SWP_NOSIZE
                    | SWP_NOZORDER
                    | SWP_NOACTIVATE
                    | SWP_FRAMECHANGED
                    | SWP_SHOWWINDOW,
            )
            .unwrap();
            let mut message = MSG::default();
            while PeekMessageW(&mut message, Some(hwnd), 0, 0, PM_REMOVE).as_bool() {
                DispatchMessageW(&message);
            }
            let dc = GetWindowDC(Some(hwnd));
            let all = RECT {
                left: 0,
                top: 0,
                right: 400,
                bottom: 100,
            };
            FillRect(dc, &all, HBRUSH(GetStockObject(BLACK_BRUSH).0));
            for active in [1, 0] {
                SendMessageW(hwnd, WM_NCACTIVATE, Some(WPARAM(active)), Some(LPARAM(0)));
            }
            let painted = (0..60)
                .step_by(2)
                .flat_map(|y| (50..350).step_by(4).map(move |x| (x, y)))
                .filter(|&(x, y)| GetPixel(dc, x, y).0 != 0)
                .count();
            ReleaseDC(Some(hwnd), dc);
            DestroyWindow(hwnd).unwrap();
            painted
        }
    }

    #[test]
    #[ignore = "shows real windows outside the displays; run explicitly"]
    fn no_title_bar_is_painted_on_a_clipped_window() {
        assert!(caption_pixels(false) > 0, "the fault must be reproduced");
        assert_eq!(caption_pixels(true), 0);
    }

    #[test]
    fn drops_empty_rectangles() {
        let scaled = physical_rects(&[rect(0, -100, 140, 0), rect(5, 5, 0, 10)], 2.0);
        assert!(scaled.is_empty());
    }
}
