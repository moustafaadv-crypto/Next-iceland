//! Backend-only reveal authority. Recovery/cleanup may always hide windows.
use std::time::{Duration, Instant};
const POLL: Duration = Duration::from_millis(125);
/// Enough for a second look when the first one met a busy lock.
pub const BRIEF: Duration = Duration::from_millis(250);
/// A little past the guardian's own deadline, for the journal write before it.
const PENDING_LIMIT: Duration =
    Duration::from_millis(crate::desktop_recovery::READY_MS as u64 + 2_000);
/// Waits while the guardian is being prepared, otherwise only for `grace`.
/// For async commands; never call it from the UI thread.
pub async fn wait_until_ready(grace: Duration) -> bool {
    let begin = Instant::now();
    loop {
        // Read before asking: a guardian that gets ready in between is then
        // either seen as ready now or still counted as on its way.
        let preparing = crate::desktop_recovery::preparing();
        if crate::desktop_recovery::emergency_ready() {
            return true;
        }
        if crate::state::SHUTTING_DOWN.load(std::sync::atomic::Ordering::Acquire) {
            return false;
        }
        if begin.elapsed() >= wait_limit(preparing, grace) {
            return false;
        }
        tokio::time::sleep(POLL).await;
    }
}
fn wait_limit(preparing: bool, grace: Duration) -> Duration {
    if preparing {
        PENDING_LIMIT
    } else {
        grace
    }
}
pub fn show<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) -> Result<(), String> {
    if !crate::desktop_recovery::emergency_ready() {
        return Err("Emergency guardian is not ready; reveal refused.".into());
    }
    window.show().map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn startup_show(window: tauri::WebviewWindow) -> Result<(), String> {
    if !(window.label() == "overlay"
        || window.label() == "overlay-secondary"
        || window
            .label()
            .strip_prefix("overlay-display-")
            .is_some_and(|s| s.parse::<usize>().is_ok()))
    {
        return Err("Reveal not permitted.".into());
    }
    if wait_until_ready(Duration::from_secs(2)).await {
        return show(&window);
    }
    Err("Emergency protection unavailable; window remains hidden.".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn windows_wait_for_a_guardian_on_its_way_and_no_longer() {
        assert!(wait_limit(true, BRIEF) > Duration::from_millis(10_000));
        assert_eq!(wait_limit(false, BRIEF), BRIEF);
        assert!(BRIEF > POLL);
    }
}
