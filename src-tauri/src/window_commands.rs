//! Minimizing, restoring and closing other apps' windows.
//!
//! Windows refuses these from Bloom for an app running as administrator, Task
//! Manager for example. It does still let through the commands of the window's
//! own title bar buttons, so those follow when the direct request is refused.

use std::time::{Duration, Instant};
use windows::Win32::Foundation::{
    GetLastError, SetLastError, ERROR_ACCESS_DENIED, HWND, LPARAM, WIN32_ERROR, WPARAM,
};
use windows::Win32::UI::WindowsAndMessaging::{
    IsIconic, PostMessageW, ShowWindow, SC_CLOSE, SC_MINIMIZE, SC_RESTORE, SW_MINIMIZE, SW_RESTORE,
    WM_CLOSE, WM_SYSCOMMAND,
};

fn title_bar(hwnd: HWND, command: u32) -> bool {
    unsafe {
        PostMessageW(
            Some(hwnd),
            WM_SYSCOMMAND,
            WPARAM(command as usize),
            LPARAM(0),
        )
    }
    .is_ok()
}

/// Minimizes or restores, and returns whether the window got there.
fn set_minimized(hwnd: HWND, minimized: bool) -> bool {
    let (show, command) = if minimized {
        (SW_MINIMIZE, SC_MINIMIZE)
    } else {
        (SW_RESTORE, SC_RESTORE)
    };
    let refused = unsafe {
        SetLastError(WIN32_ERROR(0));
        let _ = ShowWindow(hwnd, show);
        GetLastError() == ERROR_ACCESS_DENIED
    };
    let arrived = || unsafe { IsIconic(hwnd) }.as_bool() == minimized;
    if refused && !arrived() && title_bar(hwnd, command) {
        // The app acts on the message in its own time.
        let started = Instant::now();
        while !arrived() && started.elapsed() < Duration::from_millis(600) {
            std::thread::sleep(Duration::from_millis(10));
        }
    }
    arrived()
}

pub fn minimize(hwnd: HWND) -> bool {
    set_minimized(hwnd, true)
}

pub fn restore(hwnd: HWND) -> bool {
    set_minimized(hwnd, false)
}

/// Asks the window to close, as its own close button would. Never forces it.
pub fn close(hwnd: HWND) -> bool {
    unsafe { PostMessageW(Some(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0)) }.is_ok()
        || title_bar(hwnd, SC_CLOSE)
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::core::w;
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, IsWindow};

    /// Needs Task Manager open. It is minimized, restored and closed.
    #[test]
    #[ignore]
    fn task_manager_follows_every_command() {
        let hwnd = unsafe { FindWindowW(w!("TaskManagerWindow"), None) }.unwrap();
        assert!(restore(hwnd));
        std::thread::sleep(Duration::from_millis(500));
        assert!(minimize(hwnd));
        std::thread::sleep(Duration::from_millis(500));
        assert!(restore(hwnd));
        std::thread::sleep(Duration::from_millis(500));
        assert!(close(hwnd));
        let started = Instant::now();
        while unsafe { IsWindow(Some(hwnd)) }.as_bool()
            && started.elapsed() < Duration::from_secs(5)
        {
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(!unsafe { IsWindow(Some(hwnd)) }.as_bool());
    }
}
