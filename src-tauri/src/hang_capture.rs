//! One best-effort numeric WCT sample per hang transition; never joins recovery.
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::time::{Duration, Instant};
use windows::core::BOOL;
use windows::Win32::{
    Foundation::{CloseHandle, HANDLE, HWND, LPARAM, WAIT_TIMEOUT},
    System::{
        Diagnostics::Debug::{
            CloseThreadWaitChainSession, GetThreadWaitChain, OpenThreadWaitChainSession,
            WctThreadType, WAITCHAIN_NODE_INFO, WCT_ASYNC_OPEN_FLAG, WCT_OUT_OF_PROC_FLAG,
        },
        Threading::{
            GetProcessIdOfThread, OpenProcess, OpenThread, WaitForSingleObject,
            PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
            THREAD_QUERY_LIMITED_INFORMATION, THREAD_SYNCHRONIZE,
        },
    },
    UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, IsHungAppWindow},
};
const MAX_THREADS: usize = 2;
const MAX_NODES: usize = 16;
const BUDGET: Duration = Duration::from_millis(250);
static BUSY: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct WindowThread {
    hwnd: isize,
    tid: u32,
}
#[derive(Clone, Default)]
pub struct HungWindows {
    threads: Vec<WindowThread>,
}
impl HungWindows {
    fn add(&mut self, hwnd: isize, tid: u32) {
        if tid != 0
            && self.threads.len() < MAX_THREADS
            && !self.threads.iter().any(|t| t.tid == tid)
        {
            self.threads.push(WindowThread { hwnd, tid });
        }
    }
    pub fn any(&self) -> bool {
        !self.threads.is_empty()
    }
    /// Whether a thread is hung now that was not hung in `before`.
    pub fn adds_to(&self, before: &Self) -> bool {
        self.threads
            .iter()
            .any(|now| !before.threads.iter().any(|then| then.tid == now.tid))
    }
}
pub fn hung_windows(pid: u32) -> HungWindows {
    struct Probe {
        pid: u32,
        result: HungWindows,
    }
    unsafe extern "system" fn visit(hwnd: HWND, context: LPARAM) -> BOOL {
        let probe = &mut *(context.0 as *mut Probe);
        let mut owner = 0;
        let tid = GetWindowThreadProcessId(hwnd, Some(&mut owner));
        if owner == probe.pid && IsHungAppWindow(hwnd).as_bool() {
            probe.result.add(hwnd.0 as isize, tid);
        }
        BOOL::from(probe.result.threads.len() < MAX_THREADS)
    }
    let mut probe = Probe {
        pid,
        result: HungWindows::default(),
    };
    unsafe {
        let _ = EnumWindows(Some(visit), LPARAM(&mut probe as *mut Probe as isize));
    }
    probe.result
}
struct Owned(HANDLE);
impl Drop for Owned {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}
struct Reservation<'a>(&'a AtomicBool);
impl Drop for Reservation<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}
fn reserve(busy: &AtomicBool) -> Option<Reservation<'_>> {
    busy.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .ok()?;
    Some(Reservation(busy))
}
/// Dropped JoinHandle deliberately: diagnostic cancellation/IO cannot delay recovery.
pub fn request(pid: u32, started: u64, windows: HungWindows) {
    offload(&BUSY, move || capture(pid, started, windows));
}
fn offload(busy: &'static AtomicBool, task: impl FnOnce() + Send + 'static) {
    let Some(reservation) = reserve(busy) else {
        return;
    };
    let _ = std::thread::Builder::new()
        .name("bloom-hang-metadata".into())
        .spawn(move || {
            let _reservation = reservation;
            task();
        });
}
fn identity_matches(actual: Option<u64>, expected: u64, alive: bool) -> bool {
    expected != 0 && actual == Some(expected) && alive
}
fn valid_parent(parent: HANDLE, expected: u64) -> bool {
    identity_matches(
        crate::desktop_recovery::creation_time(parent).ok(),
        expected,
        unsafe { WaitForSingleObject(parent, 0) } == WAIT_TIMEOUT,
    )
}
fn capture(pid: u32, started: u64, windows: HungWindows) {
    let Ok(parent) = (unsafe {
        OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
            false,
            pid,
        )
    }) else {
        crate::diagnostics::metadata("hang_capture", "parent_access_denied");
        return;
    };
    let parent = Owned(parent);
    if !valid_parent(parent.0, started) {
        return;
    }
    let deadline = Instant::now() + BUDGET;
    for window in windows.threads.into_iter().take(MAX_THREADS) {
        if Instant::now() >= deadline || !valid_parent(parent.0, started) {
            break;
        }
        let Ok(thread) = (unsafe {
            OpenThread(
                THREAD_QUERY_LIMITED_INFORMATION | THREAD_SYNCHRONIZE,
                false,
                window.tid,
            )
        }) else {
            crate::diagnostics::metadata("hang_capture", "thread_access_denied");
            continue;
        };
        let thread = Owned(thread); // Pin the thread lifetime through session cancellation.
        let mut owner = 0;
        let valid = unsafe {
            GetProcessIdOfThread(thread.0) == pid
                && WaitForSingleObject(thread.0, 0) == WAIT_TIMEOUT
                && GetWindowThreadProcessId(HWND(window.hwnd as *mut _), Some(&mut owner))
                    == window.tid
                && owner == pid
                && IsHungAppWindow(HWND(window.hwnd as *mut _)).as_bool()
        };
        if !valid {
            continue;
        }
        crate::diagnostics::metadata(
            "hang_wct",
            &format!(
                "owner_pid={pid} owner_start={started} hwnd={} ui_tid={} begin",
                window.hwnd, window.tid
            ),
        );
        if Instant::now() >= deadline {
            break;
        }
        let began = Instant::now();
        let result = sample(pid, window.tid, deadline);
        if !valid_parent(parent.0, started) {
            break;
        }
        // Numeric ASCII report chunks preserve the full capped chain within line limits.
        for (part, bytes) in result.as_bytes().chunks(280).enumerate() {
            let chunk = std::str::from_utf8(bytes).unwrap_or("invalid_metadata");
            crate::diagnostics::metadata("hang_wct", &format!(
                "owner_pid={pid} owner_start={started} hwnd={} ui_tid={} elapsed_ms={} part={part} {chunk}",
                window.hwnd, window.tid, began.elapsed().as_millis()));
        }
    }
}
struct Callback {
    tx: SyncSender<String>,
    pid: u32,
    tid: u32,
}
unsafe extern "system" fn completed(
    _: *mut core::ffi::c_void,
    context: usize,
    status: u32,
    count: *mut u32,
    nodes: *mut WAITCHAIN_NODE_INFO,
    cycle: *mut BOOL,
) {
    let context = &*(context as *const Callback);
    let result = if status != 0 {
        format!("status={status}")
    } else if count.is_null()
        || nodes.is_null()
        || cycle.is_null()
        || *count == 0
        || *count as usize > MAX_NODES
    {
        "invalid_metadata".into()
    } else {
        let nodes = std::slice::from_raw_parts(nodes, *count as usize);
        redact(nodes, (*cycle).as_bool(), context.pid, context.tid)
    };
    let _ = context.tx.try_send(result); // No disk IO, wait or blocking channel in callback.
}
fn redact(nodes: &[WAITCHAIN_NODE_INFO], cycle: bool, pid: u32, tid: u32) -> String {
    if nodes.is_empty() || nodes.len() > MAX_NODES || nodes[0].ObjectType != WctThreadType {
        return "invalid_root".into();
    }
    let root = unsafe { nodes[0].Anonymous.ThreadObject };
    if root.ProcessId != pid || root.ThreadId != tid {
        return "identity_mismatch".into();
    }
    let mut result = format!("cycle={} nodes={}", u8::from(cycle), nodes.len());
    for node in nodes {
        use std::fmt::Write;
        let _ = write!(result, " [{},{}", node.ObjectType.0, node.ObjectStatus.0);
        if node.ObjectType == WctThreadType {
            let t = unsafe { node.Anonymous.ThreadObject };
            let _ = write!(result, ",{},{}", t.ProcessId, t.ThreadId);
        }
        result.push(']'); // Never inspect or serialize LockObject/ObjectName.
    }
    result
}
fn sample(pid: u32, tid: u32, deadline: Instant) -> String {
    let (tx, rx) = sync_channel(1);
    let context = Box::new(Callback { tx, pid, tid });
    let session = unsafe { OpenThreadWaitChainSession(WCT_ASYNC_OPEN_FLAG, Some(completed)) };
    if session.is_null() {
        return "session_unavailable".into();
    }
    // Stable, bounded buffers survive until Close returns, including timeout callbacks.
    let mut nodes = Box::new([WAITCHAIN_NODE_INFO::default(); MAX_NODES]);
    let mut count = Box::new(MAX_NODES as u32);
    let mut cycle = Box::new(BOOL(0));
    let requested = unsafe {
        GetThreadWaitChain(
            session,
            Some(context.as_ref() as *const Callback as usize),
            WCT_OUT_OF_PROC_FLAG,
            tid,
            count.as_mut(),
            nodes.as_mut_ptr(),
            cycle.as_mut(),
        )
    };
    let pending = requested.is_ok()
        || requested
            .as_ref()
            .err()
            .is_some_and(|e| e.code() == windows::core::HRESULT::from_win32(997));
    let result = if pending {
        rx.recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .unwrap_or_else(|_| "timeout_or_cancelled".into())
    } else {
        format!("request_error={}", requested.unwrap_err().code().0)
    };
    // Windows cancels outstanding work and completes callbacks before returning.
    // Close has no hard OS timing guarantee: it stays on this one detached worker;
    // BUSY remains reserved until cleanup, never accumulating replacement workers.
    unsafe {
        CloseThreadWaitChainSession(session);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn threads_are_deduplicated_and_bounded() {
        let mut w = HungWindows::default();
        for tid in [0, 10, 10, 11, 12] {
            w.add(1, tid);
        }
        assert_eq!(
            w.threads.iter().map(|t| t.tid).collect::<Vec<_>>(),
            [10, 11]
        );
    }
    #[test]
    fn a_second_hung_thread_is_news_and_the_same_one_is_not() {
        let hung = |tids: &[u32]| {
            let mut w = HungWindows::default();
            tids.iter().for_each(|tid| w.add(1, *tid));
            w
        };
        assert!(hung(&[10]).adds_to(&hung(&[])));
        assert!(!hung(&[10]).adds_to(&hung(&[10])));
        assert!(hung(&[10, 11]).adds_to(&hung(&[10])));
        assert!(hung(&[11]).adds_to(&hung(&[10])));
        assert!(!hung(&[]).adds_to(&hung(&[10])));
    }
    #[test]
    fn identity_requires_exact_live_creation_time() {
        assert!(identity_matches(Some(8), 8, true));
        for args in [
            (None, 8, true),
            (Some(9), 8, true),
            (Some(8), 8, false),
            (Some(0), 0, true),
        ] {
            assert!(!identity_matches(args.0, args.1, args.2));
        }
    }
    #[test]
    fn outstanding_capture_never_queues_a_second_worker() {
        let busy = AtomicBool::new(false);
        let reservation = reserve(&busy).unwrap();
        assert!(reserve(&busy).is_none());
        drop(reservation);
        assert!(reserve(&busy).is_some());
    }
    #[test]
    fn recovery_caller_returns_while_diagnostics_are_still_pending() {
        let busy = Box::leak(Box::new(AtomicBool::new(false)));
        let (entered, rx) = sync_channel(1);
        let (release, wait) = sync_channel(1);
        offload(busy, move || {
            entered.send(()).unwrap();
            wait.recv_timeout(Duration::from_secs(2)).unwrap();
        });
        rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert!(busy.load(Ordering::Acquire));
        offload(busy, || panic!("second diagnostic worker must not start"));
        release.send(()).unwrap(); // Caller reached this without waiting on the worker.
    }
    #[test]
    fn denied_callback_does_not_read_buffers() {
        let (tx, rx) = sync_channel(1);
        let context = Callback { tx, pid: 4, tid: 5 };
        unsafe {
            completed(
                std::ptr::null_mut(),
                &context as *const _ as usize,
                5,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            );
        }
        assert_eq!(rx.try_recv().unwrap(), "status=5");
    }
    #[test]
    fn redaction_never_reads_object_names_and_rejects_wrong_root() {
        let mut root = WAITCHAIN_NODE_INFO {
            ObjectType: WctThreadType,
            ..Default::default()
        };
        root.Anonymous.ThreadObject.ProcessId = 4;
        root.Anonymous.ThreadObject.ThreadId = 5;
        let mut lock = WAITCHAIN_NODE_INFO::default();
        lock.Anonymous.LockObject.ObjectName = [65; 128];
        let result = redact(&[root, lock], true, 4, 5);
        assert_eq!(result, "cycle=1 nodes=2 [8,0,4,5] [0,0]");
        assert_eq!(redact(&[root], false, 4, 6), "identity_mismatch");
        assert_eq!(redact(&[root; 17], false, 4, 5), "invalid_root");
    }
}
