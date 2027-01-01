//! Dragging a window out of its Dock preview to a place on any display.
//!
//! The webview only says which card the pointer left with. From then on one
//! thread follows the pointer, shows where the window would land and moves it
//! on release. It polls instead of hooking input, owns the two click-through
//! windows it draws, and never waits on the UI thread or on the dragged window.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde::Deserialize;
use tauri::WebviewWindow;
use windows::core::w;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, SIZE, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Gdi::{
    ClientToScreen, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetMonitorInfoW,
    MonitorFromPoint, MonitorFromRect, SelectObject, AC_SRC_ALPHA, AC_SRC_OVER, BITMAPINFO,
    BITMAPINFOHEADER, BLENDFUNCTION, DIB_RGB_COLORS, HMONITOR, MONITORINFO,
    MONITOR_DEFAULTTONEAREST,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, RegisterHotKey, UnregisterHotKey, MOD_NOREPEAT, VK_ESCAPE, VK_LBUTTON,
    VK_RBUTTON,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetCursorPos,
    GetSystemMetrics, GetWindowLongW, GetWindowPlacement, GetWindowRect, IsHungAppWindow, IsIconic,
    IsZoomed, PeekMessageW, RegisterClassW, SetWindowPlacement, SetWindowPos, ShowWindow,
    ShowWindowAsync, UpdateLayeredWindow, GWL_STYLE, HTTRANSPARENT, HWND_TOPMOST, MSG, PM_REMOVE,
    SM_SWAPBUTTON, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER, SW_HIDE,
    SW_SHOWMAXIMIZED, SW_SHOWMINNOACTIVE, SW_SHOWNOACTIVATE, ULW_ALPHA, WINDOWPLACEMENT,
    WM_DPICHANGED, WM_HOTKEY, WM_NCHITTEST, WNDCLASSW, WPF_ASYNCWINDOWPLACEMENT,
    WPF_RESTORETOMAXIMIZED, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
    WS_EX_TRANSPARENT, WS_POPUP, WS_THICKFRAME,
};

use crate::dock_drop::{is_dock, is_elevated, raise, valid};

const POLL: Duration = Duration::from_millis(8);
const SETTLE: Duration = Duration::from_millis(250);
const ESCAPE_HOTKEY: i32 = 0x0B1D;
static DRAGGING: AtomicBool = AtomicBool::new(false);

/// Physical pixels.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
pub struct Area {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

impl Area {
    fn from_rect(rect: RECT) -> Self {
        Self {
            x: rect.left,
            y: rect.top,
            width: rect.right - rect.left,
            height: rect.bottom - rect.top,
        }
    }
    fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.width && y < self.y + self.height
    }
    fn offset(self, by: POINT) -> Self {
        Self {
            x: self.x + by.x,
            y: self.y + by.y,
            ..self
        }
    }
}

/// Rectangles are relative to the Dock window's client area.
#[derive(Deserialize)]
pub struct DragStart {
    hwnd: isize,
    /// The picture inside the card, which becomes the dragged thumbnail.
    thumbnail: Area,
    /// Where the pointer went down.
    x: i32,
    y: i32,
    bar: Area,
    preview: Area,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Screen {
    monitor: isize,
    work: Area,
    dpi: i32,
}

/// The dragged window as it was when the drag began.
#[derive(Clone, Copy, Debug)]
struct Subject {
    /// Visible size, without the invisible resize borders.
    width: i32,
    height: i32,
    /// Invisible borders: left, top, right, bottom.
    border: [i32; 4],
    maximized: bool,
    resizable: bool,
    dpi: i32,
}

/// Where the window would land for a pointer position.
fn landing(subject: &Subject, x: i32, y: i32, screen: &Screen) -> Area {
    let work = screen.work;
    if subject.maximized {
        return work;
    }
    let px = |value: i32| value * screen.dpi / 96;
    let scaled = |value: i32| (value as i64 * screen.dpi as i64 / subject.dpi.max(1) as i64) as i32;
    let (mut width, mut height) = (scaled(subject.width), scaled(subject.height));
    if subject.resizable {
        width = width.min(work.width - px(24));
        height = height.min(work.height - px(24));
    }
    let fit = |wanted: i32, start: i32, room: i32, size: i32| {
        let first = start + px(4);
        wanted.min(start + room - size - px(4)).max(first)
    };
    Area {
        x: fit(x - width / 2, work.x, work.width, width),
        y: fit(y - px(60), work.y, work.height, height),
        width,
        height,
    }
}

/// Over the Dock there is nothing to land on. The card list counts only until
/// the pointer has left it, because it closes then.
fn over_dock(left_preview: &mut bool, bar: &Area, preview: &Area, x: i32, y: i32) -> bool {
    if bar.contains(x, y) {
        return true;
    }
    if !*left_preview && preview.contains(x, y) {
        return true;
    }
    *left_preview = true;
    false
}

fn outer(visible: Area, border: [i32; 4]) -> Area {
    Area {
        x: visible.x - border[0],
        y: visible.y - border[1],
        width: visible.width + border[0] + border[2],
        height: visible.height + border[1] + border[3],
    }
}

fn screen_of(monitor: HMONITOR) -> Option<Screen> {
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let (mut dpi, mut same) = (96u32, 96u32);
    unsafe {
        GetMonitorInfoW(monitor, &mut info).ok().ok()?;
        let _ = GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi, &mut same);
    }
    Some(Screen {
        monitor: monitor.0 as isize,
        work: Area::from_rect(info.rcWork),
        dpi: dpi.max(96) as i32,
    })
}

fn screen_at(x: i32, y: i32) -> Option<Screen> {
    screen_of(unsafe { MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST) })
}

fn placement(window: HWND) -> Option<WINDOWPLACEMENT> {
    let mut placement = WINDOWPLACEMENT {
        length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    unsafe { GetWindowPlacement(window, &mut placement) }.ok()?;
    Some(placement)
}

/// A saved placement counts from the display's work area, not from the display,
/// so a bar along the top or left edge shifts it.
fn to_placement(area: Area, display: Area, work: Area) -> RECT {
    let (x, y) = (
        area.x - (work.x - display.x),
        area.y - (work.y - display.y),
    );
    RECT {
        left: x,
        top: y,
        right: x + area.width,
        bottom: y + area.height,
    }
}

fn window_rect(window: HWND) -> Option<RECT> {
    let mut rect = RECT::default();
    unsafe { GetWindowRect(window, &mut rect) }.ok()?;
    Some(rect)
}

fn inspect(window: HWND) -> Option<Subject> {
    let state = placement(window)?;
    let minimized = unsafe { IsIconic(window) }.as_bool();
    let maximized = if minimized {
        state.flags.contains(WPF_RESTORETOMAXIMIZED)
    } else {
        unsafe { IsZoomed(window) }.as_bool()
    };
    let rect = if minimized || maximized {
        state.rcNormalPosition
    } else {
        window_rect(window)?
    };
    let mut border = [0; 4];
    if !minimized && !maximized {
        let mut seen = RECT::default();
        let read = unsafe {
            DwmGetWindowAttribute(
                window,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                (&mut seen as *mut RECT).cast(),
                std::mem::size_of::<RECT>() as u32,
            )
        };
        if read.is_ok() {
            border = [
                seen.left - rect.left,
                seen.top - rect.top,
                rect.right - seen.right,
                rect.bottom - seen.bottom,
            ]
            .map(|side| side.clamp(0, 64));
        }
    }
    let monitor = unsafe { MonitorFromRect(&rect, MONITOR_DEFAULTTONEAREST) };
    let size = Area::from_rect(rect);
    Some(Subject {
        width: (size.width - border[0] - border[2]).max(1),
        height: (size.height - border[1] - border[3]).max(1),
        border,
        maximized,
        resizable: unsafe { GetWindowLongW(window, GWL_STYLE) } as u32 & WS_THICKFRAME.0 != 0,
        dpi: screen_of(monitor)?.dpi,
    })
}

/// Moves the window to its landing place and brings it forward. Every request
/// is asynchronous, so a slow app cannot hold this thread.
fn land(hwnd: isize, subject: &Subject, visible: Area, screen: &Screen) -> Result<(), String> {
    let gone = || "This window is no longer open.".to_string();
    let window = valid(hwnd).ok_or_else(gone)?;
    if unsafe { IsHungAppWindow(window) }.as_bool() {
        return Err("This app is not responding.".into());
    }
    let flags = SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
    let sized = if subject.resizable {
        flags
    } else {
        flags | SWP_NOSIZE
    };
    let here = |window: HWND| {
        window_rect(window).is_some_and(|rect| {
            unsafe { MonitorFromRect(&rect, MONITOR_DEFAULTTONEAREST) }.0 as isize == screen.monitor
        })
    };
    // A maximized window keeps a normal size underneath; put that on the new
    // display too, so it maximizes there and later restores there.
    let normal = if subject.maximized {
        let normal = Subject {
            maximized: false,
            ..*subject
        };
        let middle = (
            screen.work.x + screen.work.width / 2,
            screen.work.y + screen.work.height / 4,
        );
        landing(&normal, middle.0, middle.1, screen)
    } else {
        visible
    };
    let target = outer(normal, subject.border);
    let moved = |flags| unsafe {
        SetWindowPos(
            window,
            None,
            target.x,
            target.y,
            target.width,
            target.height,
            flags,
        )
        .map_err(|_| "Windows did not allow moving this window.".to_string())
    };
    if unsafe { IsIconic(window) }.as_bool() {
        // Set the place first, so it does not appear at the old one.
        let mut state = placement(window).ok_or_else(gone)?;
        state.flags |= WPF_ASYNCWINDOWPLACEMENT;
        state.showCmd = SW_SHOWMINNOACTIVE.0 as u32;
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        let known =
            unsafe { GetMonitorInfoW(HMONITOR(screen.monitor as *mut _), &mut info) }.as_bool();
        let display = if known {
            Area::from_rect(info.rcMonitor)
        } else {
            screen.work
        };
        state.rcNormalPosition = to_placement(target, display, screen.work);
        unsafe { SetWindowPlacement(window, &state) }
            .map_err(|_| "Windows did not allow moving this window.".to_string())?;
    } else if !subject.maximized {
        moved(sized)?;
    }
    raise(hwnd).ok_or_else(gone)?;
    if subject.maximized {
        if !here(window) {
            unsafe {
                let _ = ShowWindowAsync(window, SW_SHOWNOACTIVATE);
                moved(sized)?;
                let _ = ShowWindowAsync(window, SW_SHOWMAXIMIZED);
            }
        }
        return Ok(());
    }
    // Crossing to a display with another scale makes apps resize themselves,
    // and a restored window needs its exact place. Correct it, twice at most.
    for _ in 0..2 {
        std::thread::sleep(SETTLE / 2);
        let placed = window_rect(window).map(Area::from_rect);
        if placed.is_none_or(|now| {
            (now.x, now.y) == (target.x, target.y)
                && (!subject.resizable || (now.width, now.height) == (target.width, target.height))
        }) {
            break;
        }
        moved(sized)?;
    }
    Ok(())
}

/// Premultiplied BGRA pixels.
struct Picture {
    width: i32,
    height: i32,
    pixels: Vec<u8>,
}

/// How much of a pixel lies inside a rounded rectangle, 0 to 1.
fn coverage(x: f32, y: f32, width: f32, height: f32, inset: f32, radius: f32) -> f32 {
    let (half_w, half_h) = (width / 2.0, height / 2.0);
    let dx = ((x + 0.5 - half_w).abs() - (half_w - inset - radius)).max(0.0);
    let dy = ((y + 0.5 - half_h).abs() - (half_h - inset - radius)).max(0.0);
    (radius - (dx * dx + dy * dy).sqrt() + 0.5).clamp(0.0, 1.0)
}

/// White outline over a faint fill: the window would land here.
fn frame_picture(width: i32, height: i32, dpi: i32) -> Picture {
    let scale = dpi as f32 / 96.0;
    let (line, radius) = ((2.0 * scale).round(), 8.0 * scale);
    let (w, h) = (width as f32, height as f32);
    let fill = (0.12f32 * 255.0) as u8;
    let mut pixels = vec![fill; (width * height * 4) as usize];
    let edge = (radius + line).ceil() as i32;
    for y in 0..height {
        let near_row = y < edge || y >= height - edge;
        for x in 0..width {
            if !near_row && x >= edge && x < width - edge {
                continue;
            }
            let (x_at, y_at) = (x as f32, y as f32);
            let outside = coverage(x_at, y_at, w, h, 0.0, radius);
            let inside = coverage(x_at, y_at, w, h, line, (radius - line).max(0.0));
            let alpha = (outside - inside).max(0.0) + inside * 0.12;
            let at = ((y * width + x) * 4) as usize;
            pixels[at..at + 4].fill((alpha * 255.0) as u8);
        }
    }
    Picture {
        width,
        height,
        pixels,
    }
}

/// The preview picture, fitted in its card the way the card shows it.
fn thumbnail_picture(hwnd: isize, room: Area, dpi: i32) -> (Picture, POINT) {
    use base64::Engine;
    let decoded = crate::commands::get_cached_window_thumbnail(hwnd)
        .and_then(|(url, _)| {
            let data = url.split_once(',')?.1.to_owned();
            base64::engine::general_purpose::STANDARD.decode(data).ok()
        })
        .and_then(|bytes| image::load_from_memory(&bytes).ok());
    let (room_w, room_h) = (room.width.clamp(16, 1600), room.height.clamp(16, 1200));
    let picture = match decoded {
        Some(image) => image
            .resize(
                room_w as u32,
                room_h as u32,
                image::imageops::FilterType::Triangle,
            )
            .to_rgba8(),
        None => image::RgbaImage::from_pixel(
            room_w as u32,
            room_h as u32,
            image::Rgba([32, 38, 42, 255]),
        ),
    };
    let (width, height) = (picture.width() as i32, picture.height() as i32);
    let radius = 6.0 * dpi as f32 / 96.0;
    let mut pixels = Vec::with_capacity((width * height * 4) as usize);
    for (x, y, pixel) in picture.enumerate_pixels() {
        let shape = coverage(x as f32, y as f32, width as f32, height as f32, 0.0, radius);
        let alpha = pixel[3] as f32 / 255.0 * shape * 0.92;
        let part = |channel: u8| (channel as f32 * alpha) as u8;
        pixels.extend([
            part(pixel[2]),
            part(pixel[1]),
            part(pixel[0]),
            (alpha * 255.0) as u8,
        ]);
    }
    let inside = POINT {
        x: (room_w - width) / 2,
        y: (room_h - height) / 2,
    };
    (
        Picture {
            width,
            height,
            pixels,
        },
        inside,
    )
}

unsafe extern "system" fn overlay_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match message {
        WM_NCHITTEST => LRESULT(HTTRANSPARENT as isize),
        // Pictures are drawn for their display already.
        WM_DPICHANGED => LRESULT(0),
        _ => DefWindowProcW(hwnd, message, wparam, lparam),
    }
}

/// A click-through picture above other windows, destroyed with its thread's
/// drag. It never takes focus.
struct Overlay {
    window: HWND,
    shown: bool,
}

impl Overlay {
    fn new() -> windows::core::Result<Self> {
        unsafe {
            let instance = GetModuleHandleW(None)?.into();
            let class = WNDCLASSW {
                lpfnWndProc: Some(overlay_proc),
                hInstance: instance,
                lpszClassName: w!("BloomNextWindowDrag"),
                ..Default::default()
            };
            // Fails harmlessly when an earlier drag registered it.
            RegisterClassW(&class);
            let window = CreateWindowExW(
                WS_EX_LAYERED
                    | WS_EX_TRANSPARENT
                    | WS_EX_NOACTIVATE
                    | WS_EX_TOOLWINDOW
                    | WS_EX_TOPMOST,
                w!("BloomNextWindowDrag"),
                w!(""),
                WS_POPUP,
                0,
                0,
                0,
                0,
                None,
                None,
                Some(instance),
                None,
            )?;
            Ok(Self {
                window,
                shown: false,
            })
        }
    }

    fn draw(&self, picture: &Picture, x: i32, y: i32) -> windows::core::Result<()> {
        unsafe {
            let info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: picture.width,
                    biHeight: -picture.height,
                    biPlanes: 1,
                    biBitCount: 32,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut bits = std::ptr::null_mut();
            let dc = CreateCompatibleDC(None);
            let bitmap = match CreateDIBSection(Some(dc), &info, DIB_RGB_COLORS, &mut bits, None, 0)
            {
                Ok(bitmap) => bitmap,
                Err(error) => {
                    let _ = DeleteDC(dc);
                    return Err(error);
                }
            };
            std::ptr::copy_nonoverlapping(
                picture.pixels.as_ptr(),
                bits.cast::<u8>(),
                picture.pixels.len(),
            );
            let old = SelectObject(dc, bitmap.into());
            let blend = BLENDFUNCTION {
                BlendOp: AC_SRC_OVER as u8,
                SourceConstantAlpha: 255,
                AlphaFormat: AC_SRC_ALPHA as u8,
                ..Default::default()
            };
            let drawn = UpdateLayeredWindow(
                self.window,
                None,
                Some(&POINT { x, y }),
                Some(&SIZE {
                    cx: picture.width,
                    cy: picture.height,
                }),
                Some(dc),
                Some(&POINT::default()),
                Default::default(),
                Some(&blend),
                ULW_ALPHA,
            );
            SelectObject(dc, old);
            let _ = DeleteObject(bitmap.into());
            let _ = DeleteDC(dc);
            drawn
        }
    }

    fn place(&mut self, x: i32, y: i32) {
        unsafe {
            let _ = SetWindowPos(
                self.window,
                Some(HWND_TOPMOST),
                x,
                y,
                0,
                0,
                SWP_NOSIZE | SWP_NOACTIVATE,
            );
            if !self.shown {
                let _ = ShowWindow(self.window, SW_SHOWNOACTIVATE);
            }
        }
        self.shown = true;
    }

    fn hide(&mut self) {
        if self.shown {
            let _ = unsafe { ShowWindow(self.window, SW_HIDE) };
            self.shown = false;
        }
    }
}

impl Drop for Overlay {
    fn drop(&mut self) {
        let _ = unsafe { DestroyWindow(self.window) };
    }
}

struct EscapeKey(bool);

impl EscapeKey {
    /// Reserves Escape for the drag, so it does not also reach the app behind.
    /// If another app holds it, the key state still reports it.
    fn reserve() -> Self {
        // The low bit reports a press since the last call; clear an old one.
        let _ = unsafe { GetAsyncKeyState(VK_ESCAPE.0.into()) };
        Self(
            unsafe { RegisterHotKey(None, ESCAPE_HOTKEY, MOD_NOREPEAT, VK_ESCAPE.0.into()) }
                .is_ok(),
        )
    }
}

impl Drop for EscapeKey {
    fn drop(&mut self) {
        if self.0 {
            let _ = unsafe { UnregisterHotKey(None, ESCAPE_HOTKEY) };
        }
    }
}

/// Handles this thread's messages; true when Escape was pressed.
fn escape_pressed() -> bool {
    let mut pressed = unsafe { GetAsyncKeyState(VK_ESCAPE.0.into()) } != 0;
    let mut message = MSG::default();
    while unsafe { PeekMessageW(&mut message, None, 0, 0, PM_REMOVE) }.as_bool() {
        pressed |= message.message == WM_HOTKEY;
        unsafe { DispatchMessageW(&message) };
    }
    pressed
}

/// Follows the pointer until release. `true` when the window was moved.
fn follow(start: &DragStart, origin: POINT) -> Result<bool, String> {
    let gone = || "This window is no longer open.".to_string();
    let window = valid(start.hwnd).ok_or_else(gone)?;
    if is_elevated(start.hwnd) {
        return Err("This app runs as administrator, so Bloom can’t move it.".into());
    }
    let subject = inspect(window).ok_or_else(gone)?;
    let held = if unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0 {
        VK_RBUTTON
    } else {
        VK_LBUTTON
    };
    let (bar, preview) = (start.bar.offset(origin), start.preview.offset(origin));
    let card = start.thumbnail.offset(origin);
    let down = POINT {
        x: start.x + origin.x,
        y: start.y + origin.y,
    };
    let dpi = screen_at(down.x, down.y).map_or(96, |screen| screen.dpi);
    let failed = |_| "Could not start moving this window.".to_string();
    let mut frame = Overlay::new().map_err(failed)?;
    let mut ghost = Overlay::new().map_err(failed)?;
    let (picture, inside) = thumbnail_picture(start.hwnd, card, dpi);
    let grab = POINT {
        x: card.x + inside.x - down.x,
        y: card.y + inside.y - down.y,
    };
    ghost.draw(&picture, card.x, card.y).map_err(failed)?;
    let _escape = EscapeKey::reserve();

    let mut left_preview = false;
    let mut drawn = (0, 0, 0);
    let mut last = None;
    let mut target: Option<(Area, Screen)> = None;
    loop {
        let mut at = POINT::default();
        // Fails on the lock and permission screens, where a release is unseen.
        if escape_pressed() || unsafe { GetCursorPos(&mut at) }.is_err() {
            return Ok(false);
        }
        if last != Some((at.x, at.y)) {
            last = Some((at.x, at.y));
            ghost.place(at.x + grab.x, at.y + grab.y);
            target = if over_dock(&mut left_preview, &bar, &preview, at.x, at.y) {
                None
            } else {
                screen_at(at.x, at.y).map(|screen| (landing(&subject, at.x, at.y, &screen), screen))
            };
            match target {
                Some((area, screen)) => {
                    if drawn != (area.width, area.height, screen.dpi) {
                        let picture = frame_picture(area.width, area.height, screen.dpi);
                        frame.draw(&picture, area.x, area.y).map_err(failed)?;
                        drawn = (area.width, area.height, screen.dpi);
                    }
                    frame.place(area.x, area.y);
                    ghost.place(at.x + grab.x, at.y + grab.y);
                }
                None => frame.hide(),
            }
        }
        if unsafe { GetAsyncKeyState(held.0.into()) } as u16 & 0x8000 == 0 {
            break;
        }
        std::thread::sleep(POLL);
    }
    drop((ghost, frame));
    match target {
        Some((area, screen)) => land(start.hwnd, &subject, area, &screen).map(|_| true),
        None => Ok(false),
    }
}

/// Runs one drag to its end. Resolves to whether the window was moved.
#[tauri::command]
pub async fn dock_window_drag(window: WebviewWindow, start: DragStart) -> Result<bool, String> {
    if !is_dock(&window) {
        return Err("Not available here.".into());
    }
    let dock = window.hwnd().map_err(|error| error.to_string())?.0 as isize;
    if DRAGGING.swap(true, Ordering::AcqRel) {
        return Ok(false);
    }
    let (done, finished) = tokio::sync::oneshot::channel();
    let spawned = std::thread::Builder::new()
        .name("dock-window-drag".into())
        .spawn(move || {
            struct Release;
            impl Drop for Release {
                fn drop(&mut self) {
                    DRAGGING.store(false, Ordering::Release);
                }
            }
            let _release = Release;
            let mut origin = POINT::default();
            let _ = unsafe { ClientToScreen(HWND(dock as *mut _), &mut origin) };
            let began = Instant::now();
            let result = follow(&start, origin);
            crate::diagnostics::record(
                "dock_window_drag",
                &format!(
                    "elapsed_ms={} result={}",
                    began.elapsed().as_millis(),
                    match &result {
                        Ok(true) => "moved",
                        Ok(false) => "cancelled",
                        Err(_) => "failed",
                    }
                ),
            );
            let _ = done.send(result);
        });
    if spawned.is_err() {
        DRAGGING.store(false, Ordering::Release);
        return Err("Could not start moving this window.".into());
    }
    finished.await.unwrap_or(Ok(false))
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAIN: Screen = Screen {
        monitor: 1,
        work: Area {
            x: 0,
            y: 0,
            width: 1920,
            height: 1020,
        },
        dpi: 96,
    };
    const LEFT_4K: Screen = Screen {
        monitor: 2,
        work: Area {
            x: -3840,
            y: -200,
            width: 3840,
            height: 2160,
        },
        dpi: 192,
    };

    fn subject(width: i32, height: i32) -> Subject {
        Subject {
            width,
            height,
            border: [7, 0, 7, 7],
            maximized: false,
            resizable: true,
            dpi: 96,
        }
    }

    #[test]
    fn a_minimized_window_is_placed_past_a_bar_at_the_top() {
        let area = |x, y, width, height| Area {
            x,
            y,
            width,
            height,
        };
        let display = area(0, 1080, 1920, 1080);
        let work = area(0, 1120, 1920, 1040);
        let placed = to_placement(area(100, 1300, 800, 600), display, work);
        assert_eq!(
            (placed.left, placed.top, placed.right, placed.bottom),
            (100, 1260, 900, 1860)
        );
        let plain = to_placement(area(100, 1300, 800, 600), display, display);
        assert_eq!((plain.left, plain.top), (100, 1300));
    }

    #[test]
    fn the_pointer_lands_near_the_top_middle_of_the_window() {
        let area = landing(&subject(800, 600), 960, 400, &MAIN);
        assert_eq!(
            (area.x, area.y, area.width, area.height),
            (560, 340, 800, 600)
        );
    }

    #[test]
    fn a_landing_window_stays_inside_the_work_area() {
        for (x, y) in [(0, 0), (1919, 0), (0, 1019), (1919, 1019)] {
            let area = landing(&subject(800, 600), x, y, &MAIN);
            assert!(area.x >= 4 && area.x + area.width <= 1916, "{area:?}");
            assert!(area.y >= 4 && area.y + area.height <= 1016, "{area:?}");
        }
        let huge = landing(&subject(3000, 2000), 960, 500, &MAIN);
        assert_eq!((huge.width, huge.height), (1896, 996));
    }

    #[test]
    fn a_window_that_cannot_resize_keeps_its_size_and_its_title_bar_in_reach() {
        let fixed = Subject {
            resizable: false,
            ..subject(3000, 2000)
        };
        let area = landing(&fixed, 960, 900, &MAIN);
        assert_eq!((area.width, area.height), (3000, 2000));
        assert_eq!((area.x, area.y), (4, 4));
    }

    #[test]
    fn size_follows_the_scale_of_the_other_display() {
        let area = landing(&subject(800, 600), -2000, 500, &LEFT_4K);
        assert_eq!((area.width, area.height), (1600, 1200));
        assert!(area.x < 0 && area.x + area.width <= -8);
    }

    #[test]
    fn a_maximized_window_takes_the_whole_work_area() {
        let maximized = Subject {
            maximized: true,
            ..subject(800, 600)
        };
        assert_eq!(landing(&maximized, -5, 0, &LEFT_4K), LEFT_4K.work);
    }

    #[test]
    fn the_dock_cancels_but_the_closed_card_list_does_not() {
        let bar = Area {
            x: 600,
            y: 1020,
            width: 700,
            height: 60,
        };
        let list = Area {
            x: 700,
            y: 800,
            width: 300,
            height: 200,
        };
        let mut left = false;
        assert!(over_dock(&mut left, &bar, &list, 750, 850));
        assert!(over_dock(&mut left, &bar, &list, 750, 1050));
        assert!(!over_dock(&mut left, &bar, &list, 100, 100));
        assert!(!over_dock(&mut left, &bar, &list, 750, 850));
        assert!(over_dock(&mut left, &bar, &list, 750, 1050));
    }

    #[test]
    fn the_frame_is_an_outline_over_a_faint_fill() {
        let frame = frame_picture(200, 120, 96);
        let alpha = |x: i32, y: i32| frame.pixels[((y * 200 + x) * 4 + 3) as usize];
        assert_eq!(alpha(0, 0), 0);
        assert_eq!(alpha(100, 0), 255);
        assert_eq!(alpha(1, 60), 255);
        assert_eq!(alpha(100, 60), 30);
    }

    /// Moves real windows on this PC's displays, on a desktop nobody sees.
    #[test]
    #[ignore]
    fn windows_really_land_where_the_frame_was() {
        use windows::core::BOOL;
        use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, HDC};
        use windows::Win32::System::StationsAndDesktops::{
            CreateDesktopW, SetThreadDesktop, DESKTOP_CONTROL_FLAGS,
        };
        use windows::Win32::UI::HiDpi::{
            SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            GetMessageW, SW_MAXIMIZE, SW_MINIMIZE, WINDOW_EX_STYLE, WS_OVERLAPPEDWINDOW,
        };
        unsafe extern "system" fn list(
            monitor: HMONITOR,
            _: HDC,
            _: *mut RECT,
            out: LPARAM,
        ) -> BOOL {
            (*(out.0 as *mut Vec<isize>)).push(monitor.0 as isize);
            true.into()
        }
        unsafe {
            let desktop = CreateDesktopW(
                w!("BloomNextDragTest"),
                None,
                None,
                DESKTOP_CONTROL_FLAGS(0),
                0x1000_0000,
                None,
            )
            .unwrap();
            let shared = desktop.0 as isize;
            let enter = move || {
                SetThreadDesktop(windows::Win32::System::StationsAndDesktops::HDESK(
                    shared as *mut _,
                ))
                .unwrap();
                SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            };
            let (send, receive) = std::sync::mpsc::channel();
            std::thread::spawn(move || {
                enter();
                unsafe extern "system" fn plain(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
                    DefWindowProcW(h, m, w, l)
                }
                let class = WNDCLASSW {
                    lpfnWndProc: Some(plain),
                    lpszClassName: w!("BloomNextDragSubject"),
                    ..Default::default()
                };
                RegisterClassW(&class);
                let window = CreateWindowExW(
                    WINDOW_EX_STYLE(0),
                    w!("BloomNextDragSubject"),
                    w!(""),
                    WS_OVERLAPPEDWINDOW,
                    100,
                    100,
                    700,
                    500,
                    None,
                    None,
                    None,
                    None,
                )
                .unwrap();
                let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
                send.send(window.0 as isize).unwrap();
                let mut message = MSG::default();
                while GetMessageW(&mut message, None, 0, 0).as_bool() {
                    DispatchMessageW(&message);
                }
            });
            let hwnd = receive.recv().unwrap();
            std::thread::spawn(move || {
                enter();
                let window = HWND(hwnd as *mut _);
                let mut monitors: Vec<isize> = Vec::new();
                let _ = EnumDisplayMonitors(
                    None,
                    None,
                    Some(list),
                    LPARAM(&mut monitors as *mut _ as isize),
                );
                let wait = || std::thread::sleep(Duration::from_millis(500));
                monitors.reverse();
                for state in [SW_SHOWNOACTIVATE, SW_MINIMIZE, SW_MAXIMIZE] {
                    for monitor in &monitors {
                        let _ = ShowWindowAsync(window, state);
                        wait();
                        let screen = screen_of(HMONITOR(*monitor as *mut _)).unwrap();
                        let subject = inspect(window).unwrap();
                        let (x, y) = (
                            screen.work.x + screen.work.width / 2 + 40,
                            screen.work.y + screen.work.height / 2,
                        );
                        let area = landing(&subject, x, y, &screen);
                        let began = Instant::now();
                        land(hwnd, &subject, area, &screen).unwrap();
                        let took = began.elapsed();
                        wait();
                        let now = window_rect(window).unwrap();
                        let on = MonitorFromRect(&now, MONITOR_DEFAULTTONEAREST).0 as isize;
                        println!(
                            "{state:?} dpi={} {subject:?}\n  wanted {area:?}\n  got {:?} zoomed={} {took:?}",
                            screen.dpi,
                            Area::from_rect(now),
                            IsZoomed(window).as_bool()
                        );
                        assert_eq!(on, *monitor);
                        assert!(!IsIconic(window).as_bool());
                        assert_eq!(IsZoomed(window).as_bool(), subject.maximized);
                        if !subject.maximized {
                            assert_eq!(Area::from_rect(now), outer(area, subject.border));
                        }
                    }
                    let _ = ShowWindowAsync(window, SW_SHOWNOACTIVATE);
                }
                let mut overlay = Overlay::new().unwrap();
                let picture = frame_picture(300, 200, 96);
                overlay.draw(&picture, 10, 10).unwrap();
                overlay.place(20, 20);
                let shown = window_rect(overlay.window).unwrap();
                assert_eq!(
                    Area::from_rect(shown),
                    Area {
                        x: 20,
                        y: 20,
                        width: 300,
                        height: 200
                    }
                );
            })
            .join()
            .unwrap();
        }
    }
}
