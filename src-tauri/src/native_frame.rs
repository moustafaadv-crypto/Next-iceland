//! Registered Bloom-owned geometry. Sampling never dispatches to Tauri's UI.
use std::sync::atomic::{AtomicUsize, Ordering};
use windows::core::w;
use windows::Win32::{
    Foundation::{HANDLE, HWND, POINT, RECT},
    Graphics::Gdi::{
        ClientToScreen, GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    },
    UI::{
        HiDpi::GetDpiForWindow,
        WindowsAndMessaging::{
            GetClientRect, GetPropW, GetWindowThreadProcessId, IsWindowVisible, RemovePropW,
            SetPropW,
        },
    },
};
const PROPERTY: windows::core::PCWSTR = w!("BloomNextActivationRegistration");
static NEXT: AtomicUsize = AtomicUsize::new(1);
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Registration {
    pub handle: isize,
    pub generation: usize,
}
impl Registration {
    pub fn register(handle: isize) -> Option<Self> {
        if handle == 0 {
            return None;
        }
        let hwnd = HWND(handle as *mut _);
        let mut owner = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd, Some(&mut owner));
        }
        if owner != std::process::id() {
            return None;
        }
        let generation = NEXT
            .try_update(Ordering::Relaxed, Ordering::Relaxed, |n| n.checked_add(1))
            .ok()?;
        unsafe { SetPropW(hwnd, PROPERTY, Some(HANDLE(generation as *mut _))) }.ok()?;
        Some(Self { handle, generation })
    }
    fn matches(self) -> bool {
        unsafe {
            let hwnd = HWND(self.handle as *mut _);
            let mut owner = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut owner));
            owner == std::process::id() && GetPropW(hwnd, PROPERTY).0 as usize == self.generation
        }
    }
    pub fn retire(self) {
        // A late callback may see a recycled HWND; never remove its new token.
        if self.matches() {
            unsafe {
                let _ = RemovePropW(HWND(self.handle as *mut _), PROPERTY);
            }
        }
    }
    pub fn dpi(self) -> Option<f64> {
        if !self.matches() {
            return None;
        }
        let dpi = unsafe { GetDpiForWindow(HWND(self.handle as *mut _)) };
        (dpi != 0 && self.matches()).then_some(f64::from(dpi) / 96.0)
    }
    pub fn read(self) -> Option<Frame> {
        Frame::read_registration(self)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Frame {
    pub handle: isize,
    pub generation: usize,
    pub origin: (i32, i32),
    pub size: (u32, u32),
    pub dpi: f64,
    pub monitor: (i32, i32, i32, i32),
}
#[cfg(test)]
thread_local! {static FULL_READS:std::cell::Cell<usize>=const{std::cell::Cell::new(0)};}
impl Frame {
    fn read_registration(registration: Registration) -> Option<Self> {
        let _diagnostic = crate::p0b_diagnostics::begin(crate::p0b_diagnostics::Op::Geometry);
        #[cfg(test)]
        FULL_READS.with(|count| count.set(count.get() + 1));
        let handle = registration.handle;
        if handle == 0 || !registration.matches() {
            return None;
        }
        let hwnd = HWND(handle as *mut _);
        unsafe {
            let mut owner = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut owner));
            if owner != std::process::id() {
                return None;
            }
            let mut rect = RECT::default();
            let mut origin = POINT::default();
            GetClientRect(hwnd, &mut rect).ok()?;
            if !ClientToScreen(hwnd, &mut origin).as_bool() {
                return None;
            }
            let dpi = GetDpiForWindow(hwnd);
            if dpi == 0 {
                return None;
            }
            let mut monitor = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(
                MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST),
                &mut monitor,
            )
            .as_bool()
            {
                return None;
            }
            let bounds = monitor.rcMonitor;
            if !registration.matches() {
                return None;
            }
            Some(Self {
                handle,
                generation: registration.generation,
                origin: (origin.x, origin.y),
                size: (
                    (rect.right - rect.left).try_into().ok()?,
                    (rect.bottom - rect.top).try_into().ok()?,
                ),
                dpi: f64::from(dpi) / 96.0,
                monitor: (
                    bounds.left,
                    bounds.top,
                    bounds.right - bounds.left,
                    bounds.bottom - bounds.top,
                ),
            })
        }
    }
    pub fn visible(self) -> bool {
        let registration = Registration {
            handle: self.handle,
            generation: self.generation,
        };
        registration.matches()
            && unsafe { IsWindowVisible(HWND(self.handle as *mut _)).as_bool() }
            && registration.matches()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_handle_fails_closed() {
        assert!(Registration::register(0).is_none());
        assert!(Registration {
            handle: 0,
            generation: 1
        }
        .read()
        .is_none());
    }
    #[test]
    fn worker_reads_hidden_fixture_without_an_owner_message_pump() {
        use windows::{
            core::w,
            Win32::UI::WindowsAndMessaging::{
                CreateWindowExW, DestroyWindow, WS_EX_TOOLWINDOW, WS_POPUP,
            },
        };
        let hwnd = unsafe {
            CreateWindowExW(
                WS_EX_TOOLWINDOW,
                w!("STATIC"),
                w!(""),
                WS_POPUP,
                10,
                10,
                320,
                180,
                None,
                None,
                None,
                None,
            )
        }
        .unwrap();
        struct Hidden(HWND);
        impl Drop for Hidden {
            fn drop(&mut self) {
                unsafe {
                    let _ = DestroyWindow(self.0);
                }
            }
        }
        let fixture = Hidden(hwnd);
        let handle = hwnd.0 as isize;
        let registration = Registration::register(handle).unwrap();
        let (send, receive) = std::sync::mpsc::channel();
        let worker = std::thread::spawn(move || {
            send.send(registration.read()).unwrap();
        });
        // The owner deliberately pumps no messages. A dispatcher getter cannot pass.
        let frame = receive
            .recv_timeout(std::time::Duration::from_secs(2))
            .expect("geometry must not wait for UI dispatch")
            .unwrap();
        worker.join().unwrap();
        assert_eq!(frame.size, (320, 180));
        assert!(!frame.visible());
        assert!(frame.dpi > 0.0);
        let before = FULL_READS.with(|count| count.get());
        assert!(registration.dpi().unwrap() > 0.0);
        assert_eq!(
            FULL_READS.with(|count| count.get()),
            before,
            "DPI lookup must not read full geometry"
        );
        // Rebinding even the same HWND invalidates old snapshots/callbacks.
        let replacement = Registration::register(handle).unwrap();
        assert_ne!(registration.generation, replacement.generation);
        assert!(registration.read().is_none());
        registration.retire();
        assert!(replacement.read().is_some());
        replacement.retire();
        assert!(replacement.read().is_none());
        drop(fixture);
        assert!(Registration::register(handle).is_none());
    }
}
