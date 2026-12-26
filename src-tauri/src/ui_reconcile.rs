//! Bounded, coalesced reconciliation. No queue lock spans a window/Win32 call.
use std::{
    collections::{BTreeMap, VecDeque},
    sync::{LazyLock, Mutex},
};
type Task = Box<dyn FnOnce() + Send>;
#[derive(Default)]
struct Queue {
    scheduled: bool,
    order: VecDeque<&'static str>,
    tasks: BTreeMap<&'static str, Task>,
}
impl Queue {
    fn insert(&mut self, key: &'static str, task: Task) -> bool {
        if !self.tasks.contains_key(key) {
            self.order.push_back(key);
        }
        self.tasks.insert(key, task);
        let post = !self.scheduled;
        self.scheduled = true;
        post
    }
    fn cancel(&mut self) {
        self.tasks.clear();
        self.order.clear();
        self.scheduled = false;
    }
    fn pop(&mut self) -> Option<Task> {
        let key = self.order.pop_front();
        if let Some(key) = key {
            self.tasks.remove(key)
        } else {
            self.scheduled = false;
            None
        }
    }
}
const BATCH: usize = 4;
fn drain(queue: &Mutex<Queue>, allowed: impl Fn() -> bool) -> bool {
    struct UnwindRelease<'a>(&'a Mutex<Queue>);
    impl Drop for UnwindRelease<'_> {
        fn drop(&mut self) {
            if std::thread::panicking() {
                dispatch_failed(self.0);
            }
        }
    }
    let _unwind = UnwindRelease(queue);
    for _ in 0..BATCH {
        if !allowed() {
            queue.lock().unwrap_or_else(|e| e.into_inner()).cancel();
            return false;
        }
        let task = queue.lock().unwrap_or_else(|e| e.into_inner()).pop();
        let Some(task) = task else {
            return false;
        };
        let _diagnostic = crate::p0b_diagnostics::begin(crate::p0b_diagnostics::Op::Reconcile);
        task();
    }
    let mut state = queue.lock().unwrap_or_else(|e| e.into_inner());
    if state.tasks.is_empty() {
        state.scheduled = false;
        false
    } else {
        true
    }
}
fn defer(task: impl FnOnce() + Send + 'static) {
    tauri::async_runtime::spawn_blocking(task);
}
fn dispatch_failed(queue: &Mutex<Queue>) {
    // Retain latest keyed work for the next explicit request; no retry loop.
    queue.lock().unwrap_or_else(|e| e.into_inner()).scheduled = false;
}
fn post_ui(app: tauri::AppHandle) {
    defer(move || {
        let next = app.clone();
        if app
            .run_on_main_thread(move || {
                if drain(&QUEUE, running) {
                    post_ui(next);
                }
            })
            .is_err()
        {
            dispatch_failed(&QUEUE);
            crate::diagnostics::record(
                "ui_reconcile_failed",
                "dispatch rejected; latest work retained",
            );
        }
    });
}
fn running() -> bool {
    !crate::state::SHUTTING_DOWN.load(std::sync::atomic::Ordering::Relaxed)
}
static QUEUE: LazyLock<Mutex<Queue>> = LazyLock::new(|| Mutex::new(Queue::default()));
pub fn schedule(app: &tauri::AppHandle, key: &'static str, task: impl FnOnce() + Send + 'static) {
    if crate::state::SHUTTING_DOWN.load(std::sync::atomic::Ordering::Relaxed) {
        return;
    }
    let post = QUEUE.lock().unwrap_or_else(|e| e.into_inner()).insert(
        key,
        Box::new(move || {
            let _stage = match key {
                "main-appbar" => Some(crate::diagnostics::stage("main_appbar")),
                "dock-appbar" => Some(crate::diagnostics::stage("dock_appbar")),
                "takeover-rollback" => Some(crate::diagnostics::stage("takeover_rollback")),
                _ => None,
            };
            task();
        }),
    );
    if post {
        post_ui(app.clone());
    }
}
// WebView creation must stay off synchronous Windows command/event handlers.
// A separate serial lane avoids both UI-thread creation and a UI-to-worker wait.
static DISPLAY_QUEUE: LazyLock<Mutex<Queue>> = LazyLock::new(|| Mutex::new(Queue::default()));
pub fn schedule_displays(task: impl FnOnce() + Send + 'static) {
    if crate::state::SHUTTING_DOWN.load(std::sync::atomic::Ordering::Relaxed) {
        return;
    }
    let post = DISPLAY_QUEUE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert("displays", Box::new(task));
    if post {
        let Ok(reservation) = crate::runtime_identity::duplicate_desktop_reservation() else {
            DISPLAY_QUEUE
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .cancel();
            return;
        };
        tauri::async_runtime::spawn_blocking(move || {
            let _reservation = reservation;
            while drain(&DISPLAY_QUEUE, running) {
                std::thread::yield_now();
            }
        });
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    };
    #[test]
    fn callbacks_can_reenter_without_a_held_queue_lock() {
        let q = Arc::new(Mutex::new(Queue::default()));
        let nested = q.clone();
        q.lock().unwrap().insert(
            "main",
            Box::new(move || {
                let mut guard = nested
                    .try_lock()
                    .expect("UI callback must never wait on dispatcher lock");
                assert!(!guard.insert("dock", Box::new(|| {})));
            }),
        );
        let task = q.lock().unwrap().pop().unwrap();
        task();
        let task = q.lock().unwrap().pop().unwrap();
        task();
        assert!(q.lock().unwrap().pop().is_none());
    }
    #[test]
    fn repeated_initialization_coalesces_and_next_cycle_can_post() {
        let mut q = Queue::default();
        let count = Arc::new(AtomicUsize::new(0));
        for n in 0..100 {
            let count = count.clone();
            assert_eq!(
                q.insert(
                    "displays",
                    Box::new(move || {
                        count.store(n, Ordering::Relaxed);
                    })
                ),
                n == 0
            );
        }
        assert_eq!(q.tasks.len(), 1);
        q.pop().unwrap()();
        assert_eq!(count.load(Ordering::Relaxed), 99);
        assert!(q.pop().is_none());
        assert!(q.insert("displays", Box::new(|| {})));
    }
    #[test]
    fn concurrent_callback_does_not_block_reconciliation_requests() {
        use std::sync::mpsc;
        let q = Arc::new(Mutex::new(Queue::default()));
        let (entered_tx, entered_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        q.lock().unwrap().insert(
            "main",
            Box::new(move || {
                entered_tx.send(()).unwrap();
                release_rx
                    .recv_timeout(std::time::Duration::from_secs(3))
                    .unwrap();
            }),
        );
        let worker_q = q.clone();
        let worker = std::thread::spawn(move || {
            drain(&worker_q, || true);
        });
        entered_rx
            .recv_timeout(std::time::Duration::from_secs(3))
            .unwrap();
        let request = q
            .try_lock()
            .map(|mut guard| guard.insert("dock", Box::new(|| {})));
        release_tx.send(()).unwrap();
        worker.join().unwrap();
        assert!(!request.expect("request must never wait for a callback/UI operation"));
        assert!(!q.lock().unwrap().scheduled);
    }
    #[test]
    fn shutdown_discards_pending_work_and_dispatch_failure_allows_next_cycle() {
        let q = Mutex::new(Queue::default());
        q.lock().unwrap().insert(
            "main",
            Box::new(|| panic!("shutdown must cancel native work")),
        );
        drain(&q, || false);
        assert!(!q.lock().unwrap().scheduled);
        assert!(q
            .lock()
            .unwrap()
            .insert("main", Box::new(|| panic!("failed dispatch must cancel"))));
        q.lock().unwrap().cancel();
        assert!(q.lock().unwrap().insert("main", Box::new(|| {})));
        drain(&q, || true);
    }
    fn repeat(q: Arc<Mutex<Queue>>, n: Arc<AtomicUsize>) -> Task {
        Box::new(move || {
            let v = n.fetch_add(1, Ordering::Relaxed);
            if v < 99 {
                q.lock().unwrap().insert("a", repeat(q.clone(), n.clone()));
            }
        })
    }
    #[test]
    fn sustained_reentrancy_returns_to_dispatcher() {
        let q = Arc::new(Mutex::new(Queue::default()));
        let n = Arc::new(AtomicUsize::new(0));
        q.lock().unwrap().insert("a", repeat(q.clone(), n.clone()));
        drain(&q, || true);
        assert!(
            n.load(Ordering::Relaxed) <= 4,
            "callback exceeded its task budget"
        );
    }
    #[test]
    fn requeued_early_key_cannot_starve_later_key() {
        let mut q = Queue::default();
        q.insert("a", Box::new(|| {}));
        q.insert("b", Box::new(|| {}));
        q.pop().unwrap()();
        q.insert("a", Box::new(|| {}));
        let seen = Arc::new(AtomicUsize::new(0));
        let copy = seen.clone();
        q.insert(
            "b",
            Box::new(move || {
                copy.store(1, Ordering::Relaxed);
            }),
        );
        q.pop().unwrap()();
        assert_eq!(seen.load(Ordering::Relaxed), 1);
    }

    #[test]
    fn bounded_batches_keep_latest_task_and_repost_reservation() {
        let q = Arc::new(Mutex::new(Queue::default()));
        let n = Arc::new(AtomicUsize::new(0));
        q.lock().unwrap().insert("a", repeat(q.clone(), n.clone()));
        assert!(drain(&q, || true));
        assert!(q.lock().unwrap().scheduled);
        let seen = Arc::new(AtomicUsize::new(0));
        for v in 1..=20 {
            let seen = seen.clone();
            assert!(!q.lock().unwrap().insert(
                "z",
                Box::new(move || {
                    seen.store(v, Ordering::Relaxed);
                })
            ))
        }
        while drain(&q, || true) {}
        assert_eq!(seen.load(Ordering::Relaxed), 20);
        assert_eq!(n.load(Ordering::Relaxed), 100);
        assert!(!q.lock().unwrap().scheduled);
    }
    #[test]
    fn failed_post_preserves_pending_latest_and_next_request_posts() {
        let q = Mutex::new(Queue::default());
        q.lock().unwrap().insert("a", Box::new(|| {}));
        dispatch_failed(&q);
        assert_eq!(q.lock().unwrap().tasks.len(), 1);
        assert!(q.lock().unwrap().insert("b", Box::new(|| {})));
        drain(&q, || true);
        assert!(!q.lock().unwrap().scheduled);
    }
    #[test]
    fn repost_is_off_caller_thread_not_recursive() {
        let caller = std::thread::current().id();
        let (tx, rx) = std::sync::mpsc::channel();
        defer(move || {
            tx.send(std::thread::current().id()).unwrap();
        });
        assert_ne!(
            rx.recv_timeout(std::time::Duration::from_secs(3)).unwrap(),
            caller
        );
    }
    #[test]
    fn cancellation_during_batch_clears_pending_and_releases_handoff() {
        let q = Mutex::new(Queue::default());
        let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let copy = stop.clone();
        q.lock()
            .unwrap()
            .insert("a", Box::new(move || copy.store(true, Ordering::Release)));
        q.lock()
            .unwrap()
            .insert("b", Box::new(|| panic!("cancelled task executed")));
        assert!(!drain(&q, || !stop.load(Ordering::Acquire)));
        assert!(q.lock().unwrap().tasks.is_empty());
        assert!(!q.lock().unwrap().scheduled);
    }
    #[test]
    fn panic_propagates_but_releases_post_ownership_without_losing_latest() {
        let q = Mutex::new(Queue::default());
        q.lock()
            .unwrap()
            .insert("a", Box::new(|| panic!("fixture")));
        q.lock().unwrap().insert("b", Box::new(|| {}));
        assert!(
            std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| drain(&q, || true))).is_err()
        );
        assert!(!q.lock().unwrap().scheduled);
        assert_eq!(q.lock().unwrap().tasks.len(), 1);
        assert!(q.lock().unwrap().insert("b", Box::new(|| {})));
        drain(&q, || true);
    }
}
