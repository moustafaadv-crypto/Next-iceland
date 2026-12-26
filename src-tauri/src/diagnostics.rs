use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicU64, AtomicUsize, Ordering},
    LazyLock, Mutex, OnceLock,
};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_LOG_BYTES: u64 = 1024 * 1024;
static LOG_PATH: OnceLock<Mutex<PathBuf>> = OnceLock::new();
static METADATA_DIR: OnceLock<PathBuf> = OnceLock::new();
static METADATA_IO: Mutex<()> = Mutex::new(());

pub struct Stage {
    name: &'static str,
    begin: std::time::Instant,
    metadata: Option<(u64, u32)>,
}
const STAGES: [&str; 13] = [
    "startup_setup",
    "secondary_window_initialization",
    "display_reconciliation",
    "shutdown_cleanup",
    "worker_cleanup",
    "activation_registration",
    "main_appbar",
    "dock_appbar",
    "takeover_rollback",
    "command_effect",
    "brightness_subscription",
    "brightness_writer",
    "pwa_wmi",
];
static CLOCK: LazyLock<std::time::Instant> = LazyLock::new(std::time::Instant::now);
static LAST: [AtomicU64; 13] = [const { AtomicU64::new(0) }; 13];
static NEXT_STAGE: AtomicU64 = AtomicU64::new(1);
static PENDING: AtomicUsize = AtomicUsize::new(0);
fn admit(last: &AtomicU64, now: u64) -> bool {
    let old = last.load(Ordering::Relaxed);
    (old == 0 || now.saturating_sub(old) >= 1_000)
        && last
            .compare_exchange(old, now.max(1), Ordering::Relaxed, Ordering::Relaxed)
            .is_ok()
}
// Existing runtime pool only; UI scopes neither write files nor wait for logging.
fn stage_record(event: &'static str, detail: String) {
    if PENDING
        .try_update(Ordering::AcqRel, Ordering::Acquire, |n| {
            (n < 16).then_some(n + 1)
        })
        .is_err()
    {
        return;
    }
    tauri::async_runtime::spawn_blocking(move || {
        struct Release;
        impl Drop for Release {
            fn drop(&mut self) {
                PENDING.fetch_sub(1, Ordering::Release);
            }
        }
        let _release = Release;
        metadata(event, &detail);
    });
}
pub fn stage(name: &'static str) -> Stage {
    let metadata = STAGES
        .iter()
        .position(|n| *n == name)
        .filter(|i| admit(&LAST[*i], CLOCK.elapsed().as_millis() as u64 + 1))
        .map(|_| {
            (NEXT_STAGE.fetch_add(1, Ordering::Relaxed), unsafe {
                windows::Win32::System::Threading::GetCurrentThreadId()
            })
        });
    if let Some((id, tid)) = metadata {
        stage_record(
            "stage_begin",
            format!(
                "{name} op={id} tid={tid} observed_ms={}",
                CLOCK.elapsed().as_millis()
            ),
        );
    }
    Stage {
        name,
        begin: std::time::Instant::now(),
        metadata,
    }
}
impl Drop for Stage {
    fn drop(&mut self) {
        let Some((id, tid)) = self.metadata else {
            return;
        };
        stage_record(
            "stage_end",
            format!(
                "{} op={id} tid={tid} observed_ms={} elapsed_ms={}",
                self.name,
                CLOCK.elapsed().as_millis(),
                self.begin.elapsed().as_millis()
            ),
        );
    }
}

pub fn initialize() {
    let Some(local_data) = std::env::var_os("LOCALAPPDATA") else {
        return;
    };
    let directory = PathBuf::from(local_data).join(crate::runtime_identity::APP_ID);
    if fs::create_dir_all(&directory).is_err() {
        return;
    }
    let _ = LOG_PATH.set(Mutex::new(directory.join("diagnostics.log")));
    let _ = METADATA_DIR.set(directory);

    let previous_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let location = info
            .location()
            .map(|location| format!("{}:{}", location.file(), location.line()))
            .unwrap_or_else(|| "unknown".into());
        record(
            "panic",
            &format!("at={location}; payload omitted for privacy"),
        );
        previous_hook(info);
    }));
    record("startup", concat!("version=", env!("CARGO_PKG_VERSION")));
}

/// Worker-only, separate files/lock: diagnostic IO cannot hold recovery's log lock.
pub fn metadata(event: &str, detail: &str) {
    let name = match event {
        "stage_begin" | "stage_end" => "operations.log",
        "hang_capture" | "hang_wct" | "emergency_exit" => "hang-wct.log",
        _ => return,
    };
    let Some(directory) = METADATA_DIR.get() else {
        return;
    };
    let Ok(_guard) = METADATA_IO.try_lock() else {
        return;
    };
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let detail: String = detail
        .chars()
        .take(500)
        .map(|c| if c == '\r' || c == '\n' { ' ' } else { c })
        .collect();
    let _ = append_line(
        &directory.join(name),
        &format!(
            "{}.{:03} pid={} {event} {detail}\n",
            now.as_secs(),
            now.subsec_millis(),
            std::process::id()
        ),
    );
}
// One-shot diagnostic consumer only; never contend with WCT/recovery log locks.
// Caller supplies only fixed enum/numeric metadata and serializes its one snapshot.
pub fn p0b_metadata(detail: &str) -> bool {
    let Some(directory) = METADATA_DIR.get() else {
        return false;
    };
    if detail.len() > 500
        || !detail
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_= .,:;[]-".contains(&b))
    {
        return false;
    }
    append_line(
        &directory.join("p0b-operations.log"),
        &format!("0.000 pid={} p0b {detail}\n", std::process::id()),
    )
    .is_ok()
}

pub fn record(event: &str, detail: &str) {
    let Some(path) = LOG_PATH.get() else {
        return;
    };
    // Threads log at the same moment during startup, so wait briefly for the
    // lock rather than dropping the line. The wait is bounded, so a panic
    // raised while this thread already holds the lock can't deadlock.
    let mut attempts = 0;
    let path = loop {
        match path.try_lock() {
            Ok(path) => break path,
            // A thread that panicked mid-write leaves the path itself intact.
            Err(std::sync::TryLockError::Poisoned(poisoned)) => break poisoned.into_inner(),
            Err(_) if attempts < 50 => {
                attempts += 1;
                std::thread::sleep(std::time::Duration::from_millis(2));
            }
            Err(_) => return,
        }
    };
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let detail: String = detail
        .chars()
        .take(500)
        .map(|ch| if ch == '\r' || ch == '\n' { ' ' } else { ch })
        .collect();
    let line = format!(
        "{}.{:03} pid={} {} {}\n",
        now.as_secs(),
        now.subsec_millis(),
        std::process::id(),
        event,
        detail
    );
    let _ = append_line(&path, &line);
}

fn append_line(path: &Path, line: &str) -> io::Result<()> {
    if fs::metadata(path)
        .map(|metadata| metadata.len() + line.len() as u64 > MAX_LOG_BYTES)
        .unwrap_or(false)
    {
        let previous = path.with_extension("log.old");
        let _ = fs::remove_file(&previous);
        fs::rename(path, previous)?;
    }
    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    file.write_all(line.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::{append_line, MAX_LOG_BYTES};
    #[test]
    fn stage_allowlist_and_rate_limit_are_bounded() {
        let last = std::sync::atomic::AtomicU64::new(0);
        assert!(super::admit(&last, 1));
        assert!(!super::admit(&last, 2));
        assert!(super::admit(&last, 1001));
        assert_eq!(super::STAGES.len(), 13);
        assert!(!super::STAGES.contains(&"private window title"));
    }

    #[test]
    fn log_rotates_before_exceeding_limit() {
        let directory = std::env::temp_dir().join(format!(
            "bloom-log-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&directory).unwrap();
        let path = directory.join("diagnostics.log");
        std::fs::write(&path, vec![b'x'; MAX_LOG_BYTES as usize]).unwrap();
        append_line(&path, "new event\n").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"new event\n");
        assert_eq!(
            std::fs::metadata(path.with_extension("log.old"))
                .unwrap()
                .len(),
            MAX_LOG_BYTES
        );
        std::fs::remove_file(&path).unwrap();
        std::fs::remove_file(path.with_extension("log.old")).unwrap();
        std::fs::remove_dir(directory).unwrap();
    }
}
