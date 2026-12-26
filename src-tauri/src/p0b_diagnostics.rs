//! Opt-in hosted diagnostic channel. No producer allocation, IO, locks or retries.
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering::SeqCst},
    OnceLock,
};
use std::time::Instant;
const CAP: usize = 256;
const OPS: usize = 15;
const MAP_BYTES: usize = 32768;
const MAGIC: u64 = 0x50304201;
const OBSERVE_MS: u64 = 30_000;
const _: () = assert!(std::mem::size_of::<Shared>() <= MAP_BYTES && MAP_BYTES <= 65536);
#[repr(u64)]
#[derive(Clone, Copy)]
pub enum Op {
    Geometry = 0,
    Hover = 1,
    DockRect = 2,
    NotchRect = 3,
    Reconcile = 4,
    MainRemove = 5,
    MainNew = 6,
    MainQuery = 7,
    MainSet = 8,
    DockRemove = 9,
    DockNew = 10,
    DockQuery = 11,
    DockSet = 12,
    MainPosition = 13,
    DockPosition = 14,
}
#[repr(C)]
struct Slot {
    stamp: AtomicU64,
    data: [AtomicU64; 6],
}
impl Slot {
    const fn new() -> Self {
        Self {
            stamp: AtomicU64::new(0),
            data: [const { AtomicU64::new(0) }; 6],
        }
    }
    fn publish(&self, seq: u64, data: [u64; 6]) -> bool {
        let old = self.stamp.load(SeqCst);
        if old & 1 != 0
            || old / 2 >= seq
            || self
                .stamp
                .compare_exchange(old, seq * 2 + 1, SeqCst, SeqCst)
                .is_err()
        {
            return false;
        }
        for (field, value) in self.data.iter().zip(data) {
            field.store(value, SeqCst);
        }
        self.stamp.store(seq * 2, SeqCst);
        true
    }
    fn read(&self) -> Option<(u64, [u64; 6])> {
        let before = self.stamp.load(SeqCst);
        if before == 0 || before & 1 != 0 {
            return None;
        }
        let data = std::array::from_fn(|i| self.data[i].load(SeqCst));
        (self.stamp.load(SeqCst) == before).then_some((before / 2, data))
    }
}
#[repr(C)]
struct Shared {
    magic: AtomicU64,
    pid: AtomicU64,
    created: AtomicU64,
    armed: AtomicU64,
    next: AtomicU64,
    correlation: AtomicU64,
    lost: AtomicU64,
    dock: AtomicU64,
    dock_tid: AtomicU64,
    counters: [AtomicU64; OPS * 2],
    slots: [Slot; CAP],
}
impl Shared {
    const fn new() -> Self {
        Self {
            magic: AtomicU64::new(0),
            pid: AtomicU64::new(0),
            created: AtomicU64::new(0),
            armed: AtomicU64::new(0),
            next: AtomicU64::new(1),
            correlation: AtomicU64::new(1),
            lost: AtomicU64::new(0),
            dock: AtomicU64::new(0),
            dock_tid: AtomicU64::new(0),
            counters: [const { AtomicU64::new(0) }; OPS * 2],
            slots: [const { Slot::new() }; CAP],
        }
    }
    fn matches(&self, pid: u32, created: u64) -> bool {
        created != 0
            && self.magic.load(SeqCst) == MAGIC
            && self.pid.load(SeqCst) == u64::from(pid)
            && self.created.load(SeqCst) == created
    }
    fn record(&self, op: Op, id: u64, tid: u32, phase: u64, ms: u64) {
        self.counters[op as usize * 2 + phase as usize].fetch_add(1, SeqCst);
        let seq = self.next.fetch_add(1, SeqCst);
        if !self.slots[(seq as usize - 1) % CAP]
            .publish(seq, [op as u64, id, u64::from(tid), phase, ms, 0])
        {
            self.lost.fetch_add(1, SeqCst);
        }
    }
}
// Explicit x64 Win32 ABI keeps the memory mapping read-only in the guardian.
#[link(name = "kernel32")]
unsafe extern "system" {
    fn CreateFileMappingW(
        file: isize,
        attrs: *const core::ffi::c_void,
        protect: u32,
        high: u32,
        low: u32,
        name: *const u16,
    ) -> isize;
    fn OpenEventW(access: u32, inherit: i32, name: *const u16) -> isize;
    fn OpenFileMappingW(access: u32, inherit: i32, name: *const u16) -> isize;
    fn MapViewOfFile(
        handle: isize,
        access: u32,
        high: u32,
        low: u32,
        bytes: usize,
    ) -> *mut core::ffi::c_void;
    fn UnmapViewOfFile(view: *const core::ffi::c_void) -> i32;
    fn CloseHandle(handle: isize) -> i32;
    fn GetLastError() -> u32;
    fn CreateEventW(
        attrs: *const core::ffi::c_void,
        manual: i32,
        initial: i32,
        name: *const u16,
    ) -> isize;
    fn SetEvent(handle: isize) -> i32;
    fn WaitForSingleObject(handle: isize, ms: u32) -> u32;
}
struct Mapping {
    handle: isize,
    view: usize,
}
unsafe impl Send for Mapping {}
unsafe impl Sync for Mapping {}
impl Drop for Mapping {
    fn drop(&mut self) {
        unsafe {
            UnmapViewOfFile(self.view as *const _);
            CloseHandle(self.handle);
        }
    }
}
impl Mapping {
    fn shared(&self) -> &Shared {
        unsafe { &*(self.view as *const Shared) }
    }
}
static OWNER: OnceLock<Mapping> = OnceLock::new();
static CLOCK: OnceLock<Instant> = OnceLock::new();
static EVENTS: OnceLock<[isize; 4]> = OnceLock::new();
static FIRST: AtomicBool = AtomicBool::new(false);
static CHECKPOINT_ENABLED: AtomicBool = AtomicBool::new(false);
fn hosted() -> bool {
    [
        ("BLOOM_P0B_DIAGNOSTICS", "1"),
        ("GITHUB_ACTIONS", "true"),
        ("RUNNER_ENVIRONMENT", "github-hosted"),
        ("GITHUB_REPOSITORY", "moustafaadv-crypto/Next-iceland"),
        (
            "GITHUB_REF",
            "refs/heads/investigation/p0b-bounded-diagnostics",
        ),
    ]
    .into_iter()
    .all(|(k, v)| std::env::var(k).as_deref() == Ok(v))
}
fn name(kind: &str, pid: u32, created: u64) -> Vec<u16> {
    format!("Local\\BloomNextP0B-{kind}-{pid}-{created}")
        .encode_utf16()
        .chain(Some(0))
        .collect()
}
fn open_map(pid: u32, created: u64) -> Option<Mapping> {
    let name = name("memory", pid, created);
    let h = unsafe { OpenFileMappingW(4, 0, name.as_ptr()) };
    if h == 0 {
        return None;
    }
    let p = unsafe { MapViewOfFile(h, 4, 0, 0, MAP_BYTES) };
    if p.is_null() {
        unsafe {
            CloseHandle(h);
        };
        return None;
    }
    let map = Mapping {
        handle: h,
        view: p as usize,
    };
    map.shared().matches(pid, created).then_some(map)
}
pub fn initialize() {
    if !hosted() {
        return;
    }
    let Ok(created) = crate::desktop_recovery::current_creation_time() else {
        return;
    };
    let pid = std::process::id();
    let n = name("memory", pid, created);
    let h = unsafe { CreateFileMappingW(-1, std::ptr::null(), 4, 0, MAP_BYTES as u32, n.as_ptr()) };
    let collision = unsafe { GetLastError() } == 183;
    if h == 0 {
        return;
    }
    if collision {
        unsafe {
            CloseHandle(h);
        };
        return;
    }
    let p = unsafe { MapViewOfFile(h, 2 | 4, 0, 0, MAP_BYTES) };
    if p.is_null() {
        unsafe {
            CloseHandle(h);
        };
        return;
    }
    unsafe {
        (p as *mut Shared).write(Shared::new());
    }
    let map = Mapping {
        handle: h,
        view: p as usize,
    };
    let s = map.shared();
    s.pid.store(u64::from(pid), SeqCst);
    s.created.store(created, SeqCst);
    s.magic.store(MAGIC, SeqCst);
    let mut events = [0isize; 4];
    for (i, kind) in ["observe", "request", "release", "reached"]
        .into_iter()
        .enumerate()
    {
        let n = name(kind, pid, created);
        let event = unsafe { CreateEventW(std::ptr::null(), 1, 0, n.as_ptr()) };
        let collision = unsafe { GetLastError() } == 183;
        if event == 0 || collision {
            if event != 0 {
                unsafe {
                    CloseHandle(event);
                }
            }
            for e in events.into_iter().filter(|e| *e != 0) {
                unsafe {
                    CloseHandle(e);
                }
            }
            return;
        }
        events[i] = event;
    }
    CHECKPOINT_ENABLED.store(
        std::env::var("BLOOM_P0B_CLEANUP_CHECKPOINT").as_deref() == Ok("1"),
        SeqCst,
    );
    let _ = CLOCK.set(Instant::now());
    let _ = EVENTS.set(events);
    let _ = OWNER.set(map);
}
fn now() -> u64 {
    CLOCK
        .get()
        .map_or(0, |c| c.elapsed().as_millis() as u64 + 1)
}
fn within(armed: u64, now: u64) -> bool {
    armed != 0 && now >= armed && now - armed <= OBSERVE_MS
}
pub struct Scope {
    active: Option<(Op, u64, u32)>,
}
pub fn begin(op: Op) -> Scope {
    let Some(map) = OWNER.get() else {
        return Scope { active: None };
    };
    let s = map.shared();
    let t = now();
    let armed = s.armed.load(SeqCst);
    if !within(armed, t) {
        return Scope { active: None };
    }
    let id = s.correlation.fetch_add(1, SeqCst);
    let tid = unsafe { windows::Win32::System::Threading::GetCurrentThreadId() };
    s.record(op, id, tid, 0, t - armed);
    Scope {
        active: Some((op, id, tid)),
    }
}
impl Drop for Scope {
    fn drop(&mut self) {
        if let (Some((op, id, tid)), Some(map)) = (self.active, OWNER.get()) {
            let s = map.shared();
            let t = now();
            let armed = s.armed.load(SeqCst);
            if within(armed, t) {
                s.record(op, id, tid, 1, t - armed);
            }
        }
    }
}
// Called once during setup; all allocation/threads are outside producer scopes.
pub fn attach(app: tauri::AppHandle) {
    let Some(events) = EVENTS.get().copied() else {
        return;
    };
    use tauri::Manager;
    if let (Some(map), Some(window)) = (OWNER.get(), app.get_webview_window("dock")) {
        if let Ok(hwnd) = window.hwnd() {
            let mut owner = 0;
            let tid = unsafe {
                windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId(
                    hwnd,
                    Some(&mut owner),
                )
            };
            if owner == std::process::id() {
                map.shared().dock.store(hwnd.0 as u64, SeqCst);
                map.shared().dock_tid.store(u64::from(tid), SeqCst);
            }
        }
    }
    let _ = std::thread::Builder::new()
        .name("p0b-observe".into())
        .spawn(move || {
            if unsafe { WaitForSingleObject(events[0], 60_000) } == 0 {
                if let Some(map) = OWNER.get() {
                    map.shared().armed.store(now(), SeqCst);
                }
            }
        });
    if !CHECKPOINT_ENABLED.load(SeqCst) {
        return;
    }
    let _ = std::thread::Builder::new()
        .name("p0b-checkpoint-request".into())
        .spawn(move || {
            if unsafe { WaitForSingleObject(events[1], 60_000) } == 0 {
                let next = app.clone();
                let _ = app.run_on_main_thread(move || crate::tray_quit(&next));
            }
        });
}
pub fn cleanup_checkpoint() {
    // No environment lookup/IO on default path; request event must be explicitly signalled.
    if !CHECKPOINT_ENABLED.load(SeqCst) {
        return;
    }
    let Some(events) = EVENTS.get() else {
        return;
    };
    if unsafe { WaitForSingleObject(events[1], 0) } != 0 {
        return;
    }
    checkpoint_wait(
        || unsafe {
            SetEvent(events[3]);
        },
        |ms| unsafe { WaitForSingleObject(events[2], ms) },
    );
}
fn checkpoint_wait(reached: impl FnOnce(), wait: impl FnOnce(u32) -> u32) -> u32 {
    reached();
    wait(15_000)
}
pub fn guardian(pid: u32, created: u64) {
    if !hosted() {
        return;
    }
    let _ = std::thread::Builder::new()
        .name("p0b-observation-deadline".into())
        .spawn(move || {
            let n = name("observe", pid, created);
            let event = unsafe { OpenEventW(0x100000, 0, n.as_ptr()) };
            if event == 0 {
                return;
            }
            let observed = unsafe { WaitForSingleObject(event, 60_000) } == 0;
            unsafe {
                CloseHandle(event);
            }
            if observed {
                std::thread::sleep(std::time::Duration::from_millis(30_000));
                if !FIRST.swap(true, SeqCst) {
                    snapshot(pid, created, "observation_end");
                }
            }
        });
}
pub fn first_hang(pid: u32, created: u64) {
    if !hosted() || FIRST.swap(true, SeqCst) {
        return;
    }
    snapshot(pid, created, "first_hang");
}
pub fn snapshot(pid: u32, created: u64, reason: &'static str) {
    if !hosted() {
        return;
    }
    use windows::Win32::{
        Foundation::{CloseHandle as WinClose, WAIT_TIMEOUT},
        System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE},
    };
    let Ok(parent) = (unsafe {
        OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
            false,
            pid,
        )
    }) else {
        return;
    };
    let valid = || {
        crate::desktop_recovery::creation_time(parent).ok() == Some(created)
            && unsafe { windows::Win32::System::Threading::WaitForSingleObject(parent, 0) }
                == WAIT_TIMEOUT
    };
    if !valid() {
        unsafe {
            let _ = WinClose(parent);
        };
        return;
    }
    let Some(map) = open_map(pid, created) else {
        unsafe {
            let _ = WinClose(parent);
        };
        let _ = crate::diagnostics::p0b_metadata("channel_unavailable");
        return;
    };
    let s = map.shared();
    let next = s.next.load(SeqCst);
    let mut records = Vec::with_capacity(CAP);
    let mut rejected = 0;
    for slot in &s.slots {
        if let Some((seq, data)) = slot.read() {
            if seq < next && seq >= next.saturating_sub(CAP as u64) {
                records.push((seq, data));
            } else {
                rejected += 1;
            }
        } else {
            rejected += 1;
        }
    }
    records.sort_unstable_by_key(|(seq, _)| *seq);
    if valid() {
        let mut failed = 0u64;
        let mut rows = 0u64;
        let mut emit = |detail: String| {
            rows += 1;
            if !crate::diagnostics::p0b_metadata(&detail) {
                failed += 1;
            }
        };
        emit(format!("reason={reason} owner={pid} created={created} armed={} next={next} contention_loss={} capacity_evicted_upper_bound={} absent_or_rejected={rejected}",s.armed.load(SeqCst),s.lost.load(SeqCst),next.saturating_sub(CAP as u64+1)));
        for (i, count) in s.counters.iter().enumerate() {
            emit(format!("counter={i} count={}", count.load(SeqCst)));
        }
        for (seq, d) in records {
            emit(format!(
                "seq={seq} op={} correlation={} tid={} phase={} ms={} outcome={}",
                d[0], d[1], d[2], d[3], d[4], d[5]
            ));
        }
        let _ = crate::diagnostics::p0b_metadata(&format!(
            "snapshot_complete owner={pid} attempted_rows={rows} persistence_failures={failed}"
        ));
    }
    unsafe {
        let _ = WinClose(parent);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn identity_and_cap() {
        let s = Shared::new();
        assert!(std::mem::size_of::<Shared>() <= MAP_BYTES);
        assert!(!s.matches(1, 2));
        s.magic.store(MAGIC, SeqCst);
        s.pid.store(1, SeqCst);
        s.created.store(2, SeqCst);
        assert!(s.matches(1, 2));
        assert!(!s.matches(2, 2));
        assert!(!s.matches(1, 3));
        assert!(!s.matches(1, 0));
    }
    #[test]
    fn incomplete_and_completed() {
        let s = Slot::new();
        assert!(s.read().is_none());
        s.stamp.store(3, SeqCst);
        assert!(s.read().is_none());
        assert!(!s.publish(2, [1; 6]));
        s.stamp.store(0, SeqCst);
        assert!(s.publish(1, [7; 6]));
        assert_eq!(s.read(), Some((1, [7; 6])));
    }
    #[test]
    fn overwrite_rejects_late_writer() {
        let s = Slot::new();
        assert!(s.publish(257, [2; 6]));
        assert!(!s.publish(1, [1; 6]));
        assert_eq!(s.read(), Some((257, [2; 6])));
    }
    #[test]
    fn fixed_ring_overwrite() {
        let s = Shared::new();
        for i in 1..=1024 {
            s.record(Op::Geometry, i, 9, 0, i);
        }
        assert_eq!(s.next.load(SeqCst), 1025);
        assert_eq!(s.counters[0].load(SeqCst), 1024);
        for slot in &s.slots {
            assert!(slot.read().unwrap().0 >= 769);
        }
    }
    #[test]
    fn contention_never_accepts_mixed_record() {
        let slot = std::sync::Arc::new(Slot::new());
        let mut writers = Vec::new();
        for seq in 1..=8 {
            let slot = slot.clone();
            writers.push(std::thread::spawn(move || slot.publish(seq, [seq; 6])));
        }
        for w in writers {
            let _ = w.join().unwrap();
        }
        let (seq, data) = slot.read().unwrap();
        assert_eq!(data, [seq; 6]);
    }
    #[test]
    fn controller_loss_kernel_wait_expires_without_a_collector() {
        // Test-owned unnamed event only. No desktop, real app or suspension.
        let event = unsafe { CreateEventW(std::ptr::null(), 1, 0, std::ptr::null()) };
        assert_ne!(event, 0);
        let started = Instant::now();
        let result = checkpoint_wait(|| {}, |ms| unsafe { WaitForSingleObject(event, ms) });
        unsafe {
            CloseHandle(event);
        }
        assert_eq!(result, 258);
        assert!(started.elapsed() >= std::time::Duration::from_millis(15_000));
    }
    #[test]
    fn checkpoint_controller_loss_self_release() {
        let reached = std::cell::Cell::new(false);
        let result = checkpoint_wait(
            || reached.set(true),
            |deadline| {
                assert!(reached.get());
                assert_eq!(deadline, 15000);
                258
            },
        );
        assert_eq!(result, 258);
    }
    #[test]
    fn begin_end_correlation() {
        let s = Shared::new();
        s.record(Op::Geometry, 42, 9, 0, 1);
        s.record(Op::Geometry, 42, 9, 1, 7);
        assert_eq!(s.slots[0].read().unwrap().1, [0, 42, 9, 0, 1, 0]);
        assert_eq!(s.slots[1].read().unwrap().1, [0, 42, 9, 1, 7, 0]);
        assert_eq!(s.counters[0].load(SeqCst), s.counters[1].load(SeqCst));
    }
    #[test]
    fn checkpoint_default_off() {
        assert!(!CHECKPOINT_ENABLED.load(SeqCst));
    }
    #[test]
    fn observation_bounds() {
        assert!(!within(0, 1));
        assert!(within(1, 30001));
        assert!(!within(1, 30002));
        assert!(!within(5, 4));
    }
    #[test]
    fn collector_loss_does_not_block_producer() {
        let s = Shared::new();
        s.slots[0].stamp.store(3, SeqCst);
        s.record(Op::Hover, 1, 7, 0, 1);
        assert_eq!(s.lost.load(SeqCst), 1);
        assert_eq!(s.counters[2].load(SeqCst), 1);
    }
}
