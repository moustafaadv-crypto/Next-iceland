use super::*;
use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};

#[derive(Default)]
struct FakeRegistrar {
    keys: BTreeMap<i32, Shortcut>,
    fail_register: bool,
    fail_unregister: BTreeSet<i32>,
    trace: Arc<Mutex<Vec<String>>>,
}
impl Registrar for FakeRegistrar {
    fn register(&mut self, id: i32, shortcut: &Shortcut) -> Result<(), String> {
        self.trace.lock().unwrap().push(format!("register:{id}"));
        if self.fail_register {
            return Err("conflict".into());
        }
        assert!(!self.keys.contains_key(&id), "duplicate id");
        assert!(
            !self.keys.values().any(|value| value == shortcut),
            "duplicate chord"
        );
        self.keys.insert(id, shortcut.clone());
        Ok(())
    }
    fn unregister(&mut self, id: i32) -> Result<(), String> {
        self.trace.lock().unwrap().push(format!("unregister:{id}"));
        if self.fail_unregister.contains(&id) {
            return Err("unregister failed".into());
        }
        assert!(self.keys.remove(&id).is_some(), "double unregister");
        Ok(())
    }
}
#[derive(Default)]
struct FakeStore {
    raw: RawConfig,
    writes: usize,
    fail_writes: BTreeSet<usize>,
    concurrent_edit: bool,
    trace: Arc<Mutex<Vec<String>>>,
}
impl Store for FakeStore {
    fn read(&self) -> Result<RawConfig, String> {
        Ok(self.raw.clone())
    }
    fn commit(&mut self, expected: &RawConfig, next: &RawConfig) -> Result<(), String> {
        self.writes += 1;
        self.trace.lock().unwrap().push("persist".into());
        if self.concurrent_edit || &self.raw != expected {
            return Err("concurrent edit".into());
        }
        if self.fail_writes.contains(&self.writes) {
            return Err("disk failure".into());
        }
        self.raw = next.clone();
        Ok(())
    }
}
fn config(enabled: bool, shortcut: &str) -> Config {
    Config {
        enabled,
        shortcut: shortcut.into(),
    }
}
fn setup() -> (Engine, FakeRegistrar, FakeStore) {
    let registrar = FakeRegistrar::default();
    let store = FakeStore {
        trace: registrar.trace.clone(),
        ..Default::default()
    };
    (Engine::default(), registrar, store)
}
fn enable(engine: &mut Engine, reg: &mut FakeRegistrar, store: &mut FakeStore) {
    engine.apply(reg, store, Some(config(true, DEFAULT_SHORTCUT)));
    assert!(engine.status.registered);
}

#[test]
fn parses_supported_keys_and_canonicalizes_case_and_order() {
    for (input, expected, key) in [
        ("shift + CTRL + p", "Ctrl+Shift+P", 80),
        ("Alt+F11", "Alt+F11", 0x7a),
        ("Ctrl+Shift+Space", DEFAULT_SHORTCUT, 32),
        ("Alt+9", "Alt+9", 57),
    ] {
        let value = parse(input).unwrap();
        assert_eq!(value.text, expected);
        assert_eq!(value.key, key);
    }
}
#[test]
fn rejects_invalid_reserved_and_dock_combinations() {
    for key in 1..=9 {
        assert!(parse(&format!("Win+{key}")).is_err());
    }
    for input in [
        "",
        "Space",
        "Ctrl++A",
        "Ctrl+Ctrl+A",
        "Win+1",
        "Win+Space",
        "Ctrl+F12",
        "Ctrl+Alt+Delete",
        "Ctrl+Shift+Esc",
        "Alt+F4",
        "Alt+Space",
        "Shift+A",
        "Shift+Space",
        "Ctrl+F0",
        "Alt+F99",
        "Ctrl+أ",
        "Disabled",
        "Meta+P",
        "Ctrl+A+B",
    ] {
        assert!(parse(input).is_err(), "{input}");
    }
}
#[test]
fn default_development_startup_performs_no_registration_or_write() {
    let (mut engine, mut reg, mut store) = setup();
    engine.apply(&mut reg, &mut store, None);
    assert_eq!(engine.status.config, Some(Config::default()));
    assert!(!engine.status.registered);
    assert!(reg.trace.lock().unwrap().is_empty());
}
#[test]
fn persisted_opt_in_is_applied_without_rewriting_settings() {
    let (mut engine, mut reg, mut store) = setup();
    store.raw = RawConfig::from(&config(true, DEFAULT_SHORTCUT));
    engine.apply(&mut reg, &mut store, None);
    assert!(engine.status.registered);
    assert_eq!(store.writes, 0);
}
#[test]
fn editing_a_disabled_shortcut_does_not_register_it() {
    let (mut engine, mut reg, mut store) = setup();
    engine.apply(&mut reg, &mut store, Some(config(false, "Alt+P")));
    assert!(reg.keys.is_empty());
    assert_eq!(store.raw.decode().unwrap(), config(false, "Alt+P"));
}
#[test]
fn conflict_keeps_the_previous_live_and_persisted_shortcut() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    reg.fail_register = true;
    engine.apply(&mut reg, &mut store, Some(config(true, "Ctrl+Alt+P")));
    assert_eq!(
        engine.status.active_shortcut.as_deref(),
        Some(DEFAULT_SHORTCUT)
    );
    assert!(engine.status.registered);
    assert_eq!(reg.keys.len(), 1);
    assert_eq!(store.writes, 1);
    assert!(engine.status.error.as_ref().unwrap().contains("conflict"));
}
#[test]
fn startup_conflict_never_reports_an_active_registration() {
    let (mut engine, mut reg, mut store) = setup();
    reg.fail_register = true;
    store.raw = RawConfig::from(&config(true, DEFAULT_SHORTCUT));
    engine.apply(&mut reg, &mut store, None);
    assert!(!engine.status.registered);
    assert!(engine.status.active_shortcut.is_none());
    assert!(engine.status.error.is_some());
    // A duplicate watcher event must not make the error disappear.
    engine.apply(&mut reg, &mut store, None);
    assert!(engine.status.error.is_some());
}
#[test]
fn same_binding_and_duplicate_external_events_do_not_register_twice() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    engine.apply(&mut reg, &mut store, Some(config(true, "shift+ctrl+space")));
    engine.apply(&mut reg, &mut store, None);
    assert_eq!(*reg.trace.lock().unwrap(), vec!["register:1", "persist"]);
}
#[test]
fn replacement_registers_then_persists_then_releases_old_binding() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    reg.trace.lock().unwrap().clear();
    engine.apply(&mut reg, &mut store, Some(config(true, "Ctrl+Alt+P")));
    assert_eq!(
        *reg.trace.lock().unwrap(),
        vec!["register:2", "persist", "unregister:1"]
    );
    assert_eq!(engine.status.active_shortcut.as_deref(), Some("Ctrl+Alt+P"));
    assert_eq!(reg.keys.len(), 1);
}
#[test]
fn failed_replacement_persistence_releases_only_the_candidate() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    store.fail_writes.insert(2);
    engine.apply(&mut reg, &mut store, Some(config(true, "Alt+P")));
    assert_eq!(reg.keys.keys().copied().collect::<Vec<_>>(), vec![1]);
    assert_eq!(store.raw.decode().unwrap(), config(true, DEFAULT_SHORTCUT));
    assert!(engine.status.registered);
    assert_eq!(engine.status.cleanup_pending, 0);
}
#[test]
fn failed_first_enable_persistence_returns_to_disabled_without_adding_keys() {
    let (mut engine, mut reg, mut store) = setup();
    store.fail_writes.insert(1);
    engine.apply(&mut reg, &mut store, Some(config(true, DEFAULT_SHORTCUT)));
    assert!(!engine.status.registered);
    assert!(reg.keys.is_empty());
    assert_eq!(store.raw, RawConfig::default());
}
#[test]
fn failed_disable_persistence_keeps_the_working_registration() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    store.fail_writes.insert(2);
    engine.apply(&mut reg, &mut store, Some(Config::default()));
    assert!(engine.status.registered);
    assert_eq!(reg.keys.len(), 1);
}

#[test]
fn failed_disable_unregistration_restores_the_saved_opt_in() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    reg.fail_unregister.insert(1);
    engine.apply(&mut reg, &mut store, Some(Config::default()));
    assert!(engine.status.registered);
    assert_eq!(store.raw.decode().unwrap(), config(true, DEFAULT_SHORTCUT));
    assert!(engine.status.error.is_some());
}
#[test]
fn unregister_failure_rolls_back_settings_and_discards_the_candidate() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    reg.fail_unregister.insert(1);
    engine.apply(&mut reg, &mut store, Some(config(true, "Alt+P")));
    assert_eq!(
        engine.status.active_shortcut.as_deref(),
        Some(DEFAULT_SHORTCUT)
    );
    assert_eq!(store.raw.decode().unwrap(), config(true, DEFAULT_SHORTCUT));
    assert_eq!(reg.keys.keys().copied().collect::<Vec<_>>(), vec![1]);
    assert!(engine
        .status
        .error
        .as_ref()
        .unwrap()
        .contains("previous shortcut"));
}
#[test]
fn rollback_write_failure_exposes_saved_and_live_mismatch() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    reg.fail_unregister.insert(1);
    store.fail_writes.insert(3);
    engine.apply(&mut reg, &mut store, Some(config(true, "Alt+P")));
    assert_eq!(engine.status.config, Some(config(true, "Alt+P")));
    assert_eq!(
        engine.status.active_shortcut.as_deref(),
        Some(DEFAULT_SHORTCUT)
    );
    assert!(engine
        .status
        .error
        .as_ref()
        .unwrap()
        .contains("rollback failed"));
}
#[test]
fn candidate_cleanup_failure_is_tracked_and_never_activates_the_candidate() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    store.fail_writes.insert(2);
    reg.fail_unregister.insert(2);
    engine.apply(&mut reg, &mut store, Some(config(true, "Alt+P")));
    assert_eq!(engine.status.cleanup_pending, 1);
    assert!(!engine.pressed(2, 1, 80));
    assert!(engine.pressed(1, 6, 32));
    engine.apply(&mut reg, &mut store, Some(config(true, "Alt+Q")));
    assert_eq!(reg.keys.len(), 2);
    assert!(engine.status.error.as_ref().unwrap().contains("Restart"));
    reg.fail_unregister.clear();
    engine.shutdown(&mut reg);
    assert!(reg.keys.is_empty());
}
#[test]
fn rapid_repeated_enable_disable_keeps_at_most_one_active_binding() {
    let (mut engine, mut reg, mut store) = setup();
    for _ in 0..100 {
        enable(&mut engine, &mut reg, &mut store);
        enable(&mut engine, &mut reg, &mut store);
        assert_eq!(reg.keys.len(), 1);
        engine.apply(&mut reg, &mut store, Some(Config::default()));
        engine.apply(&mut reg, &mut store, Some(Config::default()));
        assert!(reg.keys.is_empty());
    }
    assert!(!engine.status.registered);
}
#[test]
fn late_events_after_disable_and_reenable_never_match_old_ids() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    assert!(engine.pressed(1, 6, 32));
    assert!(!engine.pressed(1, 2, 32));
    engine.apply(&mut reg, &mut store, Some(Config::default()));
    assert!(!engine.pressed(1, 6, 32));
    enable(&mut engine, &mut reg, &mut store);
    assert!(!engine.pressed(1, 6, 32));
    assert!(engine.pressed(2, 6, 32));
    assert_eq!(engine.status.activations, 2);
}
#[test]
fn shutdown_restart_cleanup_is_idempotent_and_suppresses_all_events() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    engine.shutdown(&mut reg);
    engine.shutdown(&mut reg);
    assert!(reg.keys.is_empty());
    assert!(!engine.pressed(1, 6, 32));
    engine.apply(&mut reg, &mut store, Some(config(true, DEFAULT_SHORTCUT)));
    assert!(reg.keys.is_empty());
    assert!(!engine.status.registered);
}
#[test]
fn shutdown_cleanup_failure_is_visible_and_can_be_retried() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    reg.fail_unregister.insert(1);
    engine.shutdown(&mut reg);
    assert!(!engine.status.registered);
    assert_eq!(engine.status.cleanup_pending, 1);
    assert!(engine
        .status
        .error
        .as_ref()
        .unwrap()
        .contains("cleanup failed"));
    reg.fail_unregister.clear();
    engine.shutdown(&mut reg);
    assert!(reg.keys.is_empty());
}
#[test]
fn external_valid_invalid_and_removed_keys_reconcile_without_writes() {
    let (mut engine, mut reg, mut store) = setup();
    store.raw = RawConfig::from(&config(true, "Alt+P"));
    engine.apply(&mut reg, &mut store, None);
    store.raw.shortcut = Some("Win+1".into());
    engine.apply(&mut reg, &mut store, None);
    assert!(engine.status.config.is_none());
    assert_eq!(engine.status.active_shortcut.as_deref(), Some("Alt+P"));
    assert!(engine.status.error.is_some());
    store.raw = RawConfig::default();
    engine.apply(&mut reg, &mut store, None);
    assert!(!engine.status.registered);
    assert!(reg.keys.is_empty());
    assert_eq!(store.writes, 0);
}
#[test]
fn external_conflict_retains_old_binding_and_reports_requested_configuration() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    store.raw = RawConfig::from(&config(true, "Alt+P"));
    reg.fail_register = true;
    engine.apply(&mut reg, &mut store, None);
    assert_eq!(engine.status.config, Some(config(true, "Alt+P")));
    assert_eq!(
        engine.status.active_shortcut.as_deref(),
        Some(DEFAULT_SHORTCUT)
    );
    assert_eq!(store.writes, 1);
}
#[test]
fn concurrent_external_edit_does_not_get_overwritten_by_a_save() {
    let (mut engine, mut reg, mut store) = setup();
    enable(&mut engine, &mut reg, &mut store);
    store.concurrent_edit = true;
    engine.apply(&mut reg, &mut store, Some(config(true, "Alt+P")));
    assert_eq!(store.raw.decode().unwrap(), config(true, DEFAULT_SHORTCUT));
    assert_eq!(reg.keys.len(), 1);
    assert!(engine.status.error.as_ref().unwrap().contains("concurrent"));
}
#[test]
fn raw_settings_require_strings_and_pair_patch_preserves_other_features() {
    let mut settings = HashMap::from([
        ("bloom-dock-mode".into(), "smart".into()),
        ("unrelated".into(), 23.into()),
    ]);
    let original = settings.clone();
    let raw = RawConfig::from(&config(true, DEFAULT_SHORTCUT));
    raw.patch(&mut settings);
    assert_eq!(
        RawConfig::from_settings(&settings).decode().unwrap(),
        config(true, DEFAULT_SHORTCUT)
    );
    RawConfig::default().patch(&mut settings);
    assert_eq!(settings, original);
    assert!(RawConfig {
        enabled: Some(true.into()),
        shortcut: None
    }
    .decode()
    .is_err());
    assert!(RawConfig {
        enabled: None,
        shortcut: Some(42.into())
    }
    .decode()
    .is_err());
}
#[test]
fn identifier_exhaustion_never_reuses_a_stale_registration_id() {
    let (mut engine, mut reg, mut store) = setup();
    engine.next_id = 0xbfff;
    engine.apply(&mut reg, &mut store, Some(config(true, DEFAULT_SHORTCUT)));
    assert!(reg.keys.is_empty());
    assert_eq!(store.writes, 0);
    assert!(engine.status.error.is_some());
}
