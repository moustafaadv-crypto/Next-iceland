//! Windows clipboard adapter. Unit tests never register, read or write a real clipboard.
#[cfg(test)]
pub struct Monitor;
#[cfg(test)]
impl Monitor {
    pub fn start(_: tauri::AppHandle) -> Result<Self, &'static str> {
        Err("Native clipboard disabled in tests.")
    }
}
#[cfg(test)]
pub fn sequence() -> u32 {
    0
}
#[cfg(test)]
pub fn read_text() -> Result<Option<String>, &'static str> {
    panic!("No clipboard reads in tests")
}
#[cfg(test)]
pub fn write_text(_: &tauri::AppHandle, _: String) -> Result<(), &'static str> {
    panic!("No clipboard writes in tests")
}

#[cfg(not(test))]
mod native {
    use std::{
        sync::mpsc,
        thread::{self, JoinHandle},
    };
    use tauri_plugin_clipboard_manager::ClipboardExt;
    use windows::{
        core::w,
        Win32::{
            Foundation::{HGLOBAL, HWND, LPARAM, LRESULT, WPARAM},
            System::{
                DataExchange::*,
                LibraryLoader::GetModuleHandleW,
                Memory::{GlobalLock, GlobalSize, GlobalUnlock},
                Threading::GetCurrentThreadId,
            },
            UI::WindowsAndMessaging::*,
        },
    };

    pub fn sequence() -> u32 {
        unsafe { GetClipboardSequenceNumber() }
    }
    pub fn write_text(app: &tauri::AppHandle, text: String) -> Result<(), &'static str> {
        app.clipboard()
            .write_text(text)
            .map_err(|_| "Could not copy text. Try again.")
    }
    pub fn read_text() -> Result<Option<String>, &'static str> {
        unsafe {
            if IsClipboardFormatAvailable(13).is_err() {
                return Ok(None);
            }
            OpenClipboard(None).map_err(|_| "Clipboard is busy. Copy again to retry.")?;
            struct Close;
            impl Drop for Close {
                fn drop(&mut self) {
                    unsafe {
                        let _ = CloseClipboard();
                    }
                }
            }
            let _close = Close;
            let handle = GetClipboardData(13).map_err(|_| "Could not read text clipboard.")?;
            let global = HGLOBAL(handle.0);
            let size = GlobalSize(global);
            if !(2..=2 * (crate::clipboard::MAX_TEXT_BYTES + 1)).contains(&size) {
                return Err("Clipboard text is too large or invalid; not recorded.");
            }
            let pointer = GlobalLock(global) as *const u16;
            if pointer.is_null() {
                return Err("Could not read text clipboard.");
            }
            struct Unlock(HGLOBAL);
            impl Drop for Unlock {
                fn drop(&mut self) {
                    unsafe {
                        let _ = GlobalUnlock(self.0);
                    }
                }
            }
            let _unlock = Unlock(global);
            let units = std::slice::from_raw_parts(pointer, size / 2);
            let end = units
                .iter()
                .position(|c| *c == 0)
                .ok_or("Unterminated clipboard text; not recorded.")?;
            String::from_utf16(&units[..end])
                .map(Some)
                .map_err(|_| "Invalid Unicode clipboard text; not recorded.")
        }
    }
    pub struct Monitor {
        thread: Option<JoinHandle<()>>,
        id: u32,
    }
    unsafe extern "system" fn wndproc(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        unsafe { DefWindowProcW(hwnd, message, wparam, lparam) }
    }
    impl Monitor {
        pub fn start(app: tauri::AppHandle) -> Result<Self, &'static str> {
            let (ready, receiver) = mpsc::sync_channel(1);
            let thread = thread::Builder::new()
                .name("bloom-next-clipboard".into())
                .spawn(move || unsafe {
                    let result = (|| {
                        let instance = GetModuleHandleW(None)
                            .map_err(|_| "Could not initialize clipboard notifications.")?;
                        let class = w!("BloomNextClipboardListenerV1");
                        let wc = WNDCLASSW {
                            lpfnWndProc: Some(wndproc),
                            hInstance: instance.into(),
                            lpszClassName: class,
                            ..Default::default()
                        };
                        if RegisterClassW(&wc) == 0 {
                            return Err("Could not register clipboard listener.");
                        }
                        let hwnd = match CreateWindowExW(
                            WINDOW_EX_STYLE(0),
                            class,
                            w!(""),
                            WINDOW_STYLE(0),
                            0,
                            0,
                            0,
                            0,
                            Some(HWND_MESSAGE),
                            None,
                            Some(instance.into()),
                            None,
                        ) {
                            Ok(h) => h,
                            Err(_) => {
                                let _ = UnregisterClassW(class, Some(instance.into()));
                                return Err("Could not create clipboard listener.");
                            }
                        };
                        if AddClipboardFormatListener(hwnd).is_err() {
                            let _ = DestroyWindow(hwnd);
                            let _ = UnregisterClassW(class, Some(instance.into()));
                            return Err("Windows declined clipboard notifications.");
                        }
                        let mut last = sequence(); // Never ingest the pre-enable clipboard.
                        let _ = ready.send(Ok(GetCurrentThreadId()));
                        let mut message = MSG::default();
                        let mut retries = 0;
                        while GetMessageW(&mut message, None, 0, 0).0 > 0 {
                            if message.message == WM_CLIPBOARDUPDATE {
                                let current = sequence();
                                if current != last {
                                    last = current;
                                    retries = 0;
                                    let _ = KillTimer(Some(hwnd), 1);
                                    if crate::clipboard_service::capture(&app, current) {
                                        SetTimer(Some(hwnd), 1, 60, None);
                                    }
                                }
                            } else if message.message == WM_TIMER && message.wParam.0 == 1 {
                                let _ = KillTimer(Some(hwnd), 1);
                                let current = sequence();
                                if current == last && retries < 3 {
                                    retries += 1;
                                    if crate::clipboard_service::capture(&app, current)
                                        && retries < 3
                                    {
                                        SetTimer(Some(hwnd), 1, 60, None);
                                    }
                                }
                            } else {
                                let _ = TranslateMessage(&message);
                                DispatchMessageW(&message);
                            }
                        }
                        let _ = KillTimer(Some(hwnd), 1);
                        let _ = RemoveClipboardFormatListener(hwnd);
                        let _ = DestroyWindow(hwnd);
                        let _ = UnregisterClassW(class, Some(instance.into()));
                        crate::clipboard_service::listener_ended(&app);
                        Ok(())
                    })();
                    if let Err(reason) = result {
                        let _ = ready.send(Err(reason));
                    }
                })
                .map_err(|_| "Could not start clipboard listener.")?;
            match receiver.recv() {
                Ok(Ok(id)) => Ok(Self {
                    thread: Some(thread),
                    id,
                }),
                _ => {
                    let _ = thread.join();
                    Err("Could not start clipboard notifications.")
                }
            }
        }
    }
    impl Drop for Monitor {
        fn drop(&mut self) {
            unsafe {
                let _ = PostThreadMessageW(self.id, WM_QUIT, WPARAM(0), LPARAM(0));
            }
            if let Some(thread) = self.thread.take() {
                let _ = thread.join();
            }
        }
    }
}
#[cfg(not(test))]
pub use native::*;
