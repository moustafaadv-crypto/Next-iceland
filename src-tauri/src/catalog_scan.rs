//! Metadata for the existing Dock scanner; owns no separate app list.
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

#[derive(Clone, Default, Debug, serde::Serialize)]
pub struct Report {
    pub revision: u64,
    pub attempted: bool,
    pub has_snapshot: bool,
    pub scanning: bool,
    pub error: Option<String>,
    pub scan_us: Option<u128>,
}
pub static REPORT: Mutex<Report> = Mutex::new(Report {
    revision: 0,
    attempted: false,
    has_snapshot: false,
    scanning: false,
    error: None,
    scan_us: None,
});

pub struct ScanLease<'a> {
    flag: &'a AtomicBool,
    report: &'a Mutex<Report>,
    notify: fn(),
    finished: bool,
    started: std::time::Instant,
}
impl<'a> ScanLease<'a> {
    pub fn begin(flag: &'a AtomicBool, report: &'a Mutex<Report>, notify: fn()) -> Option<Self> {
        let mut state = report.lock().unwrap_or_else(|e| e.into_inner());
        flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()?;
        state.attempted = true;
        state.scanning = true;
        state.error = None;
        state.revision += 1;
        drop(state);
        notify();
        Some(Self {
            flag,
            report,
            notify,
            finished: false,
            started: std::time::Instant::now(),
        })
    }
    /// Cache update and report commit have one order, shared with the read view.
    pub fn finish(
        mut self,
        error: Option<String>,
        commit: impl FnOnce(bool) -> Result<bool, String>,
    ) {
        let mut state = self.report.lock().unwrap_or_else(|e| e.into_inner());
        match commit(state.has_snapshot) {
            Ok(has_snapshot) => {
                state.has_snapshot = has_snapshot;
                state.error = error;
            }
            Err(error) => state.error = Some(error),
        }
        state.scanning = false;
        state.revision += 1;
        state.scan_us = Some(self.started.elapsed().as_micros());
        self.flag.store(false, Ordering::Release);
        self.finished = true;
        drop(state);
        (self.notify)();
    }
}
impl Drop for ScanLease<'_> {
    fn drop(&mut self) {
        if self.finished {
            return;
        }
        let mut state = self.report.lock().unwrap_or_else(|e| e.into_inner());
        state.scanning = false;
        state.error = Some("لم يكتمل فحص التطبيقات. جرّب التحديث.".into());
        state.revision += 1;
        state.scan_us = Some(self.started.elapsed().as_micros());
        self.flag.store(false, Ordering::Release);
        drop(state);
        (self.notify)();
    }
}

pub fn notify() {
    use tauri::Emitter;
    if let Some(app) = crate::state::DISPLAY_MONITOR_HANDLE.get() {
        let report = REPORT.lock().unwrap_or_else(|e| e.into_inner()).clone();
        // Successful completion uses the existing installed-apps-updated event.
        if report.scanning || report.error.is_some() {
            let _ = app.emit_to("launcher", "launcher-catalog-status", report);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Barrier};
    #[test]
    fn concurrent_scan_requests_have_exactly_one_owner() {
        let flag = Arc::new(AtomicBool::new(false));
        let report = Arc::new(Mutex::new(Report::default()));
        let barrier = Arc::new(Barrier::new(17));
        let winners = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let mut threads = vec![];
        for _ in 0..16 {
            let (flag, report, barrier, winners) = (
                flag.clone(),
                report.clone(),
                barrier.clone(),
                winners.clone(),
            );
            threads.push(std::thread::spawn(move || {
                barrier.wait();
                let lease = ScanLease::begin(&flag, &report, || {});
                if lease.is_some() {
                    winners.fetch_add(1, Ordering::Relaxed);
                }
                barrier.wait();
                drop(lease);
            }));
        }
        barrier.wait();
        barrier.wait();
        for thread in threads {
            thread.join().unwrap();
        }
        assert_eq!(winners.load(Ordering::Relaxed), 1);
        assert!(!flag.load(Ordering::Acquire));
    }
    #[test]
    fn failed_worker_releases_scan_reservation_and_retains_the_old_snapshot() {
        let flag = AtomicBool::new(false);
        let report = Mutex::new(Report {
            has_snapshot: true,
            ..Default::default()
        });
        let result = std::panic::catch_unwind(|| {
            let _lease = ScanLease::begin(&flag, &report, || {}).unwrap();
            panic!("mock worker failure");
        });
        assert!(result.is_err());
        assert!(!flag.load(Ordering::Acquire));
        let state = report.lock().unwrap();
        assert!(state.has_snapshot);
        assert!(state.error.is_some());
    }
    #[test]
    fn successful_empty_catalog_is_a_completed_snapshot_not_a_request_to_rescan() {
        let flag = AtomicBool::new(false);
        let report = Mutex::new(Report::default());
        ScanLease::begin(&flag, &report, || {})
            .unwrap()
            .finish(None, |_| Ok(true));
        let state = report.lock().unwrap();
        assert!(state.attempted && state.has_snapshot && !state.scanning);
        assert!(state.error.is_none());
        assert_eq!(state.revision, 2);
    }
    #[test]
    fn cache_commit_error_remains_recoverable_and_does_not_leave_scanning_true() {
        let flag = AtomicBool::new(false);
        let report = Mutex::new(Report::default());
        ScanLease::begin(&flag, &report, || {})
            .unwrap()
            .finish(None, |_| Err("cache unavailable".into()));
        assert!(!flag.load(Ordering::Acquire));
        assert_eq!(
            report.lock().unwrap().error.as_deref(),
            Some("cache unavailable")
        );
        assert!(ScanLease::begin(&flag, &report, || {}).is_some());
    }
}
