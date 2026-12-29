//! Shows a window at its own size and place while the pointer rests on its
//! card in the Dock preview, without opening it.
//!
//! The picture is a live DWM thumbnail in one click-through window of our own,
//! so the app's window is never moved, raised, focused or sent a message. That
//! window lives on a thread that exists only while something is shown. It
//! never waits on the UI thread, and closes by itself if the pointer is away
//! from the card list, whatever the webview says.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::WebviewWindow;
use windows::core::w;
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{
    DwmGetWindowAttribute, DwmQueryThumbnailSourceSize, DwmRegisterThumbnail,
    DwmUnregisterThumbnail, DwmUpdateThumbnailProperties, DWMWA_EXTENDED_FRAME_BOUNDS,
    DWM_THUMBNAIL_PROPERTIES, DWM_TNP_OPACITY, DWM_TNP_RECTDESTINATION, DWM_TNP_RECTSOURCE,
    DWM_TNP_VISIBLE,
};
use windows::Win32::Graphics::Gdi::{
    ClientToScreen, GetMonitorInfoW, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetCursorPos,
    GetSystemMetrics, GetWindowPlacement, GetWindowRect, IsIconic, IsWindow, IsZoomed,
    PeekMessageW, RegisterClassW, SetLayeredWindowAttributes, SetWindowPos, HTTRANSPARENT,
    HWND_NOTOPMOST, HWND_TOPMOST, LWA_ALPHA, MSG, PM_REMOVE, SM_CXVIRTUALSCREEN,
    SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SWP_NOACTIVATE, SWP_SHOWWINDOW,
    WINDOWPLACEMENT, WM_DPICHANGED, WM_NCHITTEST, WNDCLASSW, WPF_RESTORETOMAXIMIZED, WS_EX_LAYERED,
    WS_EX_NOACTIVATE, WS_EX_NOREDIRECTIONBITMAP, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT, WS_POPUP,
};

use crate::dock_drop::{is_dock, valid};
use crate::types::IntRect;

const FADE_IN: Duration = Duration::from_millis(120);
const FADE_OUT: Duration = Duration::from_millis(90);
/// How long the pointer may be off the card list before the peek ends itself.
const AWAY: Duration = Duration::from_millis(300);

#[derive(Clone, Copy)]
struct Target {
    hwnd: isize,
    /// The card list on the screen, in physical pixels.
    cards: RECT,
}

struct Wanted {
    target: Option<Target>,
    running: bool,
}

static WANTED: Mutex<Wanted> = Mutex::new(Wanted {
    target: None,
    running: false,
});

fn wanted() -> std::sync::MutexGuard<'static, Wanted> {
    WANTED.lock().unwrap_or_else(|error| error.into_inner())
}

fn width(rect: &RECT) -> i32 {
    rect.right - rect.left
}
fn height(rect: &RECT) -> i32 {
    rect.bottom - rect.top
}
fn shifted(rect: RECT, x: i32, y: i32) -> RECT {
    RECT {
        left: rect.left + x,
        top: rect.top + y,
        right: rect.right + x,
        bottom: rect.bottom + y,
    }
}
fn common(a: &RECT, b: &RECT) -> Option<RECT> {
    let both = RECT {
        left: a.left.max(b.left),
        top: a.top.max(b.top),
        right: a.right.min(b.right),
        bottom: a.bottom.min(b.bottom),
    };
    (both.right > both.left && both.bottom > both.top).then_some(both)
}

/// The part of the picture to show, for a window whose picture covers `frame`
/// and of which `visible` is on show. A picture has its own size when Windows
/// scales the app, so the part is measured in the picture's pixels.
fn source_part(frame: &RECT, visible: &RECT, size: (i32, i32)) -> RECT {
    let scaled = |value: i32, picture: i32, frame: i32| {
        (i64::from(value) * i64::from(picture) / i64::from(frame.max(1))) as i32
    };
    let x = |value: i32| scaled(value - frame.left, size.0, width(frame));
    let y = |value: i32| scaled(value - frame.top, size.1, height(frame));
    RECT {
        left: x(visible.left),
        top: y(visible.top),
        right: x(visible.right),
        bottom: y(visible.bottom),
    }
}

/// Whether a picture has the shape of the window it stands for, rather than a
/// title stub or a placeholder.
fn whole(frame: &RECT, size: (i32, i32)) -> bool {
    let (w, h) = (i64::from(width(frame)), i64::from(height(frame)));
    let (a, b) = (i64::from(size.0), i64::from(size.1));
    // Same proportions within 3%, and never enlarged more than twofold.
    a * 2 >= w && b * 2 >= h && (a * h - b * w).abs() * 100 <= b * w * 3
}

/// A restored window's visible frame. Its placement includes the invisible
/// resize borders at the sides and bottom, which its picture leaves out.
fn without_borders(outer: RECT, size: (i32, i32)) -> RECT {
    let (side, bottom) = (width(&outer) - size.0, height(&outer) - size.1);
    if !(0..=48).contains(&side) || !(0..=48).contains(&bottom) {
        return outer;
    }
    RECT {
        left: outer.left + side / 2,
        top: outer.top,
        right: outer.right - (side - side / 2),
        bottom: outer.bottom - bottom,
    }
}

/// Where the window is, or would be once restored: the frame its picture
/// covers, and the part of it on its display.
fn placed(window: HWND, size: (i32, i32)) -> Option<(RECT, RECT)> {
    let monitor = |rect: &RECT| unsafe {
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        GetMonitorInfoW(MonitorFromRect(rect, MONITOR_DEFAULTTONEAREST), &mut info)
            .as_bool()
            .then_some(info)
    };
    unsafe {
        if IsIconic(window).as_bool() {
            let mut placement = WINDOWPLACEMENT {
                length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
                ..Default::default()
            };
            GetWindowPlacement(window, &mut placement).ok()?;
            let normal = placement.rcNormalPosition;
            let screen = monitor(&normal)?;
            if placement.flags.contains(WPF_RESTORETOMAXIMIZED) {
                return Some((screen.rcWork, screen.rcWork));
            }
            // A placement counts from the work area, not from the display.
            let outer = shifted(
                normal,
                screen.rcWork.left - screen.rcMonitor.left,
                screen.rcWork.top - screen.rcMonitor.top,
            );
            let frame = without_borders(outer, size);
            return Some((frame, frame));
        }
        let mut frame = RECT::default();
        if DwmGetWindowAttribute(
            window,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut frame as *mut _ as *mut _,
            std::mem::size_of::<RECT>() as u32,
        )
        .is_err()
        {
            GetWindowRect(window, &mut frame).ok()?;
        }
        // A maximized window can hang over the edges of its display.
        let visible = if IsZoomed(window).as_bool() {
            common(&frame, &monitor(&frame)?.rcMonitor)?
        } else {
            frame
        };
        Some((frame, visible))
    }
}

/// One window's live picture. Later layers cover earlier ones.
struct Layer {
    hwnd: isize,
    thumbnail: isize,
    since: Instant,
    opacity: u8,
}

impl Layer {
    fn new(stage: HWND, origin: POINT, hwnd: isize) -> Option<Self> {
        let window = valid(hwnd)?;
        let thumbnail = unsafe { DwmRegisterThumbnail(stage, window) }.ok()?;
        let layer = Self {
            hwnd,
            thumbnail,
            since: Instant::now(),
            opacity: 0,
        };
        let size = unsafe { DwmQueryThumbnailSourceSize(thumbnail) }.ok()?;
        let size = (size.cx, size.cy);
        let (frame, visible) = placed(window, size)?;
        if !whole(&frame, size) {
            return None;
        }
        let properties = DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_RECTDESTINATION
                | DWM_TNP_RECTSOURCE
                | DWM_TNP_VISIBLE
                | DWM_TNP_OPACITY,
            rcDestination: shifted(visible, -origin.x, -origin.y),
            rcSource: source_part(&frame, &visible, size),
            opacity: 0,
            fVisible: true.into(),
            fSourceClientAreaOnly: false.into(),
        };
        unsafe { DwmUpdateThumbnailProperties(thumbnail, &properties) }.ok()?;
        Some(layer)
    }

    fn fade(&mut self, opacity: u8) {
        if opacity == self.opacity {
            return;
        }
        self.opacity = opacity;
        let properties = DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_OPACITY,
            opacity,
            ..Default::default()
        };
        let _ = unsafe { DwmUpdateThumbnailProperties(self.thumbnail, &properties) };
    }
}

impl Drop for Layer {
    fn drop(&mut self) {
        let _ = unsafe { DwmUnregisterThumbnail(self.thumbnail) };
    }
}

fn share(since: Instant, span: Duration) -> u8 {
    (since.elapsed().as_secs_f32() / span.as_secs_f32() * 255.0).min(255.0) as u8
}

unsafe extern "system" fn stage_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match message {
        WM_NCHITTEST => LRESULT(HTTRANSPARENT as isize),
        WM_DPICHANGED => LRESULT(0),
        _ => DefWindowProcW(hwnd, message, wparam, lparam),
    }
}

/// The empty, click-through window the pictures are placed in.
struct Stage {
    window: HWND,
    area: RECT,
}

impl Stage {
    fn new() -> windows::core::Result<Self> {
        unsafe {
            let instance = GetModuleHandleW(None)?.into();
            // Fails harmlessly when an earlier peek registered it.
            RegisterClassW(&WNDCLASSW {
                lpfnWndProc: Some(stage_proc),
                hInstance: instance,
                lpszClassName: w!("BloomNextWindowPeek"),
                ..Default::default()
            });
            let (x, y) = (
                GetSystemMetrics(SM_XVIRTUALSCREEN),
                GetSystemMetrics(SM_YVIRTUALSCREEN),
            );
            let area = RECT {
                left: x,
                top: y,
                right: x + GetSystemMetrics(SM_CXVIRTUALSCREEN),
                bottom: y + GetSystemMetrics(SM_CYVIRTUALSCREEN),
            };
            let window = CreateWindowExW(
                WS_EX_LAYERED
                    | WS_EX_TRANSPARENT
                    | WS_EX_NOACTIVATE
                    | WS_EX_TOOLWINDOW
                    | WS_EX_NOREDIRECTIONBITMAP,
                w!("BloomNextWindowPeek"),
                w!(""),
                WS_POPUP,
                area.left,
                area.top,
                width(&area),
                height(&area),
                None,
                None,
                Some(instance),
                None,
            )?;
            let stage = Self { window, area };
            SetLayeredWindowAttributes(window, COLORREF(0), 255, LWA_ALPHA)?;
            Ok(stage)
        }
    }

    fn origin(&self) -> POINT {
        POINT {
            x: self.area.left,
            y: self.area.top,
        }
    }

    /// Above every ordinary window, below the Dock, the Notch and anything
    /// else that stays on top.
    fn raise(&self) {
        for after in [HWND_TOPMOST, HWND_NOTOPMOST] {
            let _ = unsafe {
                SetWindowPos(
                    self.window,
                    Some(after),
                    self.area.left,
                    self.area.top,
                    width(&self.area),
                    height(&self.area),
                    SWP_NOACTIVATE | SWP_SHOWWINDOW,
                )
            };
        }
    }
}

impl Drop for Stage {
    fn drop(&mut self) {
        let _ = unsafe { DestroyWindow(self.window) };
    }
}

fn pointer_over(cards: &RECT) -> bool {
    let mut at = POINT::default();
    // A pointer that cannot be read (a locked session) is not over anything.
    unsafe { GetCursorPos(&mut at) }.is_ok()
        && at.x >= cards.left
        && at.x < cards.right
        && at.y >= cards.top
        && at.y < cards.bottom
}

/// Shows what is wanted until nothing is, then says so under the same lock, so
/// a request can never fall between two threads.
fn run(pointer_over: impl Fn(&RECT) -> bool) -> windows::core::Result<()> {
    let stage = Stage::new()?;
    let mut layers: Vec<Layer> = Vec::new();
    // What the newest layer was made for, also when it could not be shown.
    let mut current = None;
    let mut closing: Option<(Instant, u8)> = None;
    let mut last_over = Instant::now();
    loop {
        let mut message = MSG::default();
        while unsafe { PeekMessageW(&mut message, None, 0, 0, PM_REMOVE) }.as_bool() {
            unsafe { DispatchMessageW(&message) };
        }
        let target = {
            let mut wanted = wanted();
            if let Some(target) = wanted.target {
                if pointer_over(&target.cards) || current != Some(target.hwnd) {
                    last_over = Instant::now();
                }
                let gone = !unsafe { IsWindow(Some(HWND(target.hwnd as *mut _))) }.as_bool();
                if gone || last_over.elapsed() > AWAY {
                    wanted.target = None;
                }
            }
            if wanted.target.is_none() && layers.is_empty() {
                wanted.running = false;
                return Ok(());
            }
            wanted.target.map(|target| target.hwnd)
        };
        if target != current {
            current = target;
            closing = None;
            if let Some(hwnd) = target {
                if let Some(layer) = Layer::new(stage.window, stage.origin(), hwnd) {
                    layers.push(layer);
                    stage.raise();
                }
            }
        }
        let shown = current.is_some() && layers.last().map(|layer| layer.hwnd) == current;
        if shown {
            let newest = layers.len() - 1;
            let opacity = share(layers[newest].since, FADE_IN);
            layers[newest].fade(opacity);
            if opacity == 255 && newest > 0 {
                layers.drain(..newest);
            }
        } else if !layers.is_empty() {
            // Nothing wanted, or a window that has no picture to show.
            let top = layers.last().map_or(0, |layer| layer.opacity);
            let (since, from) = *closing.get_or_insert((Instant::now(), top));
            let left = 255 - share(since, FADE_OUT);
            for layer in &mut layers {
                layer.fade(((u16::from(from) * u16::from(left)) / 255) as u8);
            }
            if left == 0 {
                layers.clear();
            }
        }
        std::thread::sleep(Duration::from_millis(8));
    }
}

fn request(target: Option<Target>) {
    let mut state = wanted();
    state.target = target;
    if target.is_none() || state.running {
        return;
    }
    state.running = true;
    let spawned = std::thread::Builder::new()
        .name("dock-window-peek".into())
        .spawn(|| {
            // Also after a panic: a peek must never block the next one.
            struct Release;
            impl Drop for Release {
                fn drop(&mut self) {
                    if std::thread::panicking() {
                        *wanted() = Wanted {
                            target: None,
                            running: false,
                        };
                    }
                }
            }
            let _release = Release;
            if let Err(error) = run(pointer_over) {
                eprintln!("[Bloom] Window peek failed: {error}");
                *wanted() = Wanted {
                    target: None,
                    running: false,
                };
            }
        });
    if spawned.is_err() {
        state.target = None;
        state.running = false;
    }
}

/// Shows one window in full, or ends the peek. `cards` is the card list in
/// physical pixels of the Dock window's client area.
#[tauri::command]
pub async fn dock_window_peek(window: WebviewWindow, hwnd: Option<isize>, cards: Option<IntRect>) {
    if !is_dock(&window) {
        return;
    }
    let target = hwnd.zip(cards).and_then(|(hwnd, cards)| {
        let mut origin = POINT::default();
        unsafe { ClientToScreen(window.hwnd().ok()?, &mut origin) }
            .ok()
            .ok()?;
        Some(Target {
            hwnd,
            cards: RECT {
                left: origin.x + cards.x,
                top: origin.y + cards.y,
                right: origin.x + cards.x + cards.width,
                bottom: origin.y + cards.y + cards.height,
            },
        })
    });
    request(target);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(left: i32, top: i32, right: i32, bottom: i32) -> RECT {
        RECT {
            left,
            top,
            right,
            bottom,
        }
    }

    #[test]
    fn a_restored_window_is_placed_without_its_invisible_borders() {
        let outer = rect(93, 100, 507, 407);
        assert_eq!(without_borders(outer, (400, 300)), rect(100, 100, 500, 400));
        assert_eq!(without_borders(outer, (414, 307)), outer);
        // A scaled app's picture says nothing about borders.
        assert_eq!(without_borders(outer, (207, 153)), outer);
    }

    #[test]
    fn a_scaled_app_is_measured_in_its_own_pixels() {
        let part = source_part(&rect(0, 0, 1500, 900), &rect(15, 0, 1485, 885), (1000, 600));
        assert_eq!(part, rect(10, 0, 990, 590));
    }

    #[test]
    fn a_window_on_a_display_left_of_the_main_one_keeps_its_place() {
        let frame = rect(-1920, -200, -920, 600);
        assert_eq!(
            source_part(&frame, &frame, (1000, 800)),
            rect(0, 0, 1000, 800)
        );
        assert_eq!(shifted(frame, 1920, 200), rect(0, 0, 1000, 800));
    }

    #[test]
    fn a_title_stub_is_not_a_window() {
        let frame = rect(0, 0, 1200, 800);
        assert!(whole(&frame, (1200, 800)));
        assert!(whole(&frame, (800, 533)));
        assert!(!whole(&frame, (160, 28)));
        assert!(!whole(&frame, (1200, 400)));
        assert!(!whole(&frame, (0, 0)));
    }

    /// Two real windows, one covered by the other, looked at on the screen.
    #[test]
    #[ignore = "shows real windows for a few seconds; run explicitly"]
    fn a_covered_or_minimized_window_is_seen_and_nothing_else_changes() {
        use windows::Win32::Graphics::Gdi::{CreateSolidBrush, GetDC, GetPixel, ReleaseDC};
        use windows::Win32::UI::WindowsAndMessaging::{
            GetForegroundWindow, GetWindow, ShowWindow, WindowFromPoint, GW_HWNDPREV, SW_MINIMIZE,
            SW_SHOWNOACTIVATE, WS_OVERLAPPEDWINDOW,
        };
        const GREEN: u32 = 0x0000_C000;
        const RED: u32 = 0x0000_00C0;
        const BLUE: u32 = 0x00C0_0000;
        let make = |name: &str, color: u32| unsafe {
            let class: Vec<u16> = name.encode_utf16().chain([0]).collect();
            let class = windows::core::PCWSTR(class.as_ptr());
            RegisterClassW(&WNDCLASSW {
                lpfnWndProc: Some(plain),
                hbrBackground: CreateSolidBrush(COLORREF(color)),
                lpszClassName: class,
                ..Default::default()
            });
            let window = CreateWindowExW(
                WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                class,
                w!("Bloom peek test"),
                WS_OVERLAPPEDWINDOW,
                600,
                300,
                420,
                320,
                None,
                None,
                None,
                None,
            )
            .unwrap();
            let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
            let _ = SetWindowPos(
                window,
                Some(HWND_TOPMOST),
                600,
                300,
                420,
                320,
                SWP_NOACTIVATE,
            );
            let _ = SetWindowPos(
                window,
                Some(HWND_NOTOPMOST),
                600,
                300,
                420,
                320,
                SWP_NOACTIVATE,
            );
            window
        };
        unsafe extern "system" fn plain(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
            DefWindowProcW(h, m, w, l)
        }
        let pump = |time: u64| {
            let began = Instant::now();
            while began.elapsed() < Duration::from_millis(time) {
                let mut message = MSG::default();
                while unsafe { PeekMessageW(&mut message, None, 0, 0, PM_REMOVE) }.as_bool() {
                    unsafe { DispatchMessageW(&message) };
                }
                std::thread::sleep(Duration::from_millis(5));
            }
        };
        let seen = || unsafe {
            let dc = GetDC(None);
            let color = GetPixel(dc, 800, 480).0;
            ReleaseDC(None, dc);
            color
        };
        let above = |a: HWND, b: HWND| unsafe {
            let mut next = GetWindow(b, GW_HWNDPREV);
            for _ in 0..2000 {
                match next {
                    Ok(window) if window == a => return true,
                    Ok(window) => next = GetWindow(window, GW_HWNDPREV),
                    Err(_) => return false,
                }
            }
            false
        };
        let show = |window: HWND, over: bool| {
            let mut state = wanted();
            state.target = Some(Target {
                hwnd: window.0 as isize,
                cards: RECT::default(),
            });
            if !state.running {
                state.running = true;
                std::thread::spawn(move || run(move |_| over).unwrap());
            }
        };
        let running = || wanted().running;

        let front = unsafe { GetForegroundWindow() };
        let (green, blue) = (make("BloomPeekGreen", GREEN), make("BloomPeekBlue", BLUE));
        pump(300);
        let _ = unsafe { ShowWindow(blue, SW_MINIMIZE) };
        let red = make("BloomPeekRed", RED);
        pump(500);
        assert_eq!(seen(), RED);

        show(green, true);
        pump(400);
        assert_eq!(seen(), GREEN, "a covered window must be seen in full");
        assert!(above(red, green), "the window itself must not be raised");
        assert_eq!(unsafe { GetForegroundWindow() }, front);
        let under = unsafe { WindowFromPoint(POINT { x: 800, y: 480 }) };
        assert_eq!(under, red, "the picture must not take clicks");

        show(blue, true);
        pump(400);
        assert_eq!(seen(), BLUE, "a minimized window must be seen in full");
        assert!(
            unsafe { IsIconic(blue) }.as_bool(),
            "it must stay minimized"
        );

        request(None);
        pump(400);
        assert_eq!(seen(), RED, "nothing may be left on the screen");
        assert!(!running(), "the thread must end with the peek");

        // The webview never says stop: the pointer being away ends it.
        show(green, false);
        pump(250);
        assert_eq!(seen(), GREEN);
        pump(700);
        assert_eq!(seen(), RED);
        assert!(!running());

        // The shown window closes.
        show(green, true);
        pump(300);
        let _ = unsafe { DestroyWindow(green) };
        pump(400);
        assert_eq!(seen(), RED);
        assert!(!running());
        for window in [blue, red] {
            let _ = unsafe { DestroyWindow(window) };
        }
    }
}
