//! Opt-in guest-only numeric trace. No files, stderr, thread, locks or waits.
use std::sync::atomic::{AtomicU32, Ordering};
#[repr(u32)]
#[derive(Clone, Copy)]
pub enum Outcome {
    InstanceExists = 1,
    DesktopExists = 2,
    MutexCreateFailed = 3,
    EventCreateFailed = 4,
    EventOpenFailed = 5,
    Acquired = 6,
    ReturnDuplicate = 7,
    ReturnAcquireError = 8,
    AcquireBegin = 9,
}
fn valid_name(name: &str) -> bool {
    name.strip_prefix("BloomNextP0Trace-")
        .is_some_and(|s| s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit()))
}
pub fn emit(event: Outcome, error: u32) {
    let Ok(name) = std::env::var("BLOOM_P0_STARTUP_TRACE") else {
        return;
    };
    if !valid_name(&name) {
        return;
    }
    use windows::{
        core::PCWSTR,
        Win32::{
            Foundation::CloseHandle,
            System::{
                Memory::{MapViewOfFile, OpenFileMappingW, UnmapViewOfFile, FILE_MAP_WRITE},
                Threading::{GetCurrentProcessId, GetCurrentThreadId},
            },
        },
    };
    let wide: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
    unsafe {
        let Ok(handle) = OpenFileMappingW(FILE_MAP_WRITE.0, false, PCWSTR(wide.as_ptr())) else {
            return;
        };
        let view = MapViewOfFile(handle, FILE_MAP_WRITE, 0, 0, 4096);
        if !view.Value.is_null() {
            let words = view.Value as *mut AtomicU32;
            let slot = (*words).fetch_add(1, Ordering::Relaxed);
            if slot < 16 {
                let record = words.add(1 + slot as usize * 5);
                (*record.add(1)).store(event as u32, Ordering::Relaxed);
                (*record.add(2)).store(error, Ordering::Relaxed);
                (*record.add(3)).store(GetCurrentProcessId(), Ordering::Relaxed);
                (*record.add(4)).store(GetCurrentThreadId(), Ordering::Relaxed);
                (*record).store(1, Ordering::Release);
            }
            let _ = UnmapViewOfFile(view);
        }
        let _ = CloseHandle(handle);
    }
}
#[cfg(test)]
mod tests {
    #[test]
    fn trace_name_is_explicit_bounded_and_not_a_path() {
        assert!(super::valid_name(
            "BloomNextP0Trace-0123456789abcdef0123456789abcdef"
        ));
        for name in [
            "",
            "C:\\private",
            "BloomNextP0Trace-short",
            "BloomNextP0Trace-../../../../../../../../../../../../",
        ] {
            assert!(!super::valid_name(name));
        }
    }
}
