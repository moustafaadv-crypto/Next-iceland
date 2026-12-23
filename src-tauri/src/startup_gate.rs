//! Backend-only reveal authority. Recovery/cleanup may always hide windows.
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
    for _ in 0..16 {
        if crate::desktop_recovery::emergency_ready() {
            return show(&window);
        }
        if crate::state::SHUTTING_DOWN.load(std::sync::atomic::Ordering::Acquire) {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(125)).await;
    }
    Err("Emergency protection unavailable; window remains hidden.".into())
}
