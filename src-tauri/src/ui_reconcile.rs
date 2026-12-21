//! Bounded, coalesced reconciliation. No queue lock spans a window/Win32 call.
use std::{
    collections::BTreeMap,
    sync::{LazyLock, Mutex},
};
type Task = Box<dyn FnOnce() + Send>;
#[derive(Default)]
struct Queue {
    scheduled: bool,
    tasks: BTreeMap<&'static str, Task>,
}
impl Queue {
    fn insert(&mut self, key: &'static str, task: Task) -> bool {
        self.tasks.insert(key, task);
        let post = !self.scheduled;
        self.scheduled = true;
        post
    }
    fn cancel(&mut self) {
        self.tasks.clear();
        self.scheduled = false;
    }
    fn pop(&mut self) -> Option<Task> {
        let key = self.tasks.keys().next().copied();
        if let Some(key) = key {
            self.tasks.remove(key)
        } else {
            self.scheduled = false;
            None
        }
    }
}
fn drain(queue: &Mutex<Queue>, allowed: impl Fn() -> bool) {
    loop {
        let task = queue.lock().unwrap_or_else(|e| e.into_inner()).pop();
        let Some(task) = task else { break };
        if allowed() {
            task();
        }
    }
}
fn running() -> bool {
    !crate::state::SHUTTING_DOWN.load(std::sync::atomic::Ordering::Relaxed)
}
static QUEUE: LazyLock<Mutex<Queue>> = LazyLock::new(|| Mutex::new(Queue::default()));
pub fn schedule(app: &tauri::AppHandle, key: &'static str, task: impl FnOnce() + Send + 'static) {
    if crate::state::SHUTTING_DOWN.load(std::sync::atomic::Ordering::Relaxed) {
        return;
    }
    let post = QUEUE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(key, Box::new(task));
    if post && app.run_on_main_thread(|| drain(&QUEUE, running)).is_err() {
        let mut queue = QUEUE.lock().unwrap_or_else(|e| e.into_inner());
        queue.cancel();
        drop(queue);
        crate::diagnostics::record("ui_reconcile_failed", "could not dispatch reconciliation");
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
            drain(&DISPLAY_QUEUE, running);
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
        let worker = std::thread::spawn(move || drain(&worker_q, || true));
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
}
