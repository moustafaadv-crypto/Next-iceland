//! Only explicit boolean consent/preference goes through the existing Settings store.
//! Clipboard text, pins and undo never enter this module or a settings file.
use serde_json::Value;
use std::collections::HashMap;

pub const REMEMBER_KEY: &str = "bloom-clipboard-remember-monitoring";
pub const ENABLED_KEY: &str = "bloom-clipboard-monitoring-enabled";
pub fn startup(settings: &HashMap<String, Value>) -> (bool, bool) {
    let remember = settings.get(REMEMBER_KEY).and_then(Value::as_str) == Some("true");
    let enabled = remember && settings.get(ENABLED_KEY).and_then(Value::as_str) == Some("true");
    (enabled, remember)
}
pub fn patch(settings: &mut HashMap<String, Value>, enabled: bool, remember: bool) {
    settings.insert(REMEMBER_KEY.into(), Value::String(remember.to_string()));
    settings.insert(
        ENABLED_KEY.into(),
        Value::String((remember && enabled).to_string()),
    );
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn consent_is_required_and_only_literal_true_can_resume() {
        let mut settings = HashMap::new();
        assert_eq!(startup(&settings), (false, false));
        settings.insert(ENABLED_KEY.into(), Value::String("true".into()));
        assert_eq!(startup(&settings), (false, false));
        settings.insert(REMEMBER_KEY.into(), Value::Bool(true));
        assert_eq!(startup(&settings), (false, false));
        patch(&mut settings, true, true);
        assert_eq!(startup(&settings), (true, true));
        patch(&mut settings, false, true);
        assert_eq!(startup(&settings), (false, true));
        patch(&mut settings, true, false);
        assert_eq!(startup(&settings), (false, false));
        assert_eq!(settings.len(), 2);
    }
    #[test]
    fn preference_roundtrip_preserves_unrelated_settings_and_no_history() {
        let mut settings =
            HashMap::from([("bloom-theme-mode".into(), Value::String("custom".into()))]);
        patch(&mut settings, true, true);
        let serialized = serde_json::to_string(&settings).unwrap();
        let restored = serde_json::from_str(&serialized).unwrap();
        assert_eq!(startup(&restored), (true, true));
        assert_eq!(restored["bloom-theme-mode"], "custom");
        assert_eq!(restored.len(), 3);
        assert!(!serialized.contains("items"));
        assert!(!serialized.contains("text"));
    }
    #[test]
    fn existing_settings_file_helpers_roundtrip_only_the_opt_in_flags() {
        let path = std::env::temp_dir().join(format!(
            "bloom-clipboard-preference-test-{}-{}.json",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        // Exclusive reservation; this test never opens the actual user profile.
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .unwrap();
        let mut settings =
            HashMap::from([("unrelated-fixture".into(), Value::String("preserve".into()))]);
        patch(&mut settings, true, true);
        crate::utils::write_settings_file(&path, &settings).unwrap();
        let mut restored = crate::utils::read_settings_file(&path).unwrap();
        assert_eq!(startup(&restored), (true, true));
        assert_eq!(restored["unrelated-fixture"], "preserve");
        patch(&mut restored, false, true);
        crate::utils::write_settings_file(&path, &restored).unwrap();
        assert_eq!(
            startup(&crate::utils::read_settings_file(&path).unwrap()),
            (false, true)
        );
        assert_eq!(restored.len(), 3);
        std::fs::remove_file(path).unwrap();
    }
}
