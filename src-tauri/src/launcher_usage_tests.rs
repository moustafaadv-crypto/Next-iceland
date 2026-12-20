use super::*;
use crate::app_launch::{Code, LaunchError};
use crate::launcher_pins::Candidate;
struct Fake;
impl Probe for Fake {
    fn inspect(&self, a: &AppInfo) -> Option<Candidate> {
        Some(Candidate {
            identity: Identity {
                locator: normalized(&a.path),
                target: normalized(&a.path),
                arguments: String::new(),
            },
            launch_target: a.path.clone(),
        })
    }
}
fn app(n: u32) -> AppInfo {
    AppInfo {
        name: format!("Application {n}"),
        path: format!(r"C:\Apps\{n}.exe"),
        icon: None,
        is_running: false,
        hwnd: None,
        executable: None,
        all_hwnds: None,
    }
}
fn key(n: u32) -> String {
    format!("use-{n:032x}")
}
fn record(d: &mut Document, n: u32, time: u64) {
    let a = app(n);
    let t = prepare(d, &a, &Fake).unwrap();
    assert!(confirm(d, t, &Ok(a.path.clone()), time, || Ok(key(n))).unwrap());
}
fn enabled() -> Document {
    let mut d = Document::default();
    apply(
        &mut d,
        Action::Recording { enabled: true },
        None,
        &Fake,
        || unreachable!(),
    )
    .unwrap();
    d
}
struct Temp(std::path::PathBuf);
impl Temp {
    fn new() -> Self {
        let p = std::env::temp_dir().join(format!(
            "bloom-usage-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&p).unwrap();
        Self(p)
    }
    fn file(&self) -> std::path::PathBuf {
        self.0.join("launcher-usage.json")
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        assert!(self.0.starts_with(std::env::temp_dir()));
        assert!(self
            .0
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("bloom-usage-test-"));
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
#[test]
fn recording_defaults_off_and_does_not_even_probe_apps() {
    struct NoProbe;
    impl Probe for NoProbe {
        fn inspect(&self, _: &AppInfo) -> Option<Candidate> {
            panic!("Opt-out must not inspect app identity")
        }
    }
    let t = Temp::new();
    let d = read(&t.file()).unwrap();
    assert!(!d.recording);
    assert!(prepare(&d, &app(1), &NoProbe).is_none());
    assert!(!t.file().exists());
}
#[test]
fn frequency_last_launch_and_durable_identity_survive_reload() {
    let t = Temp::new();
    let mut d = enabled();
    record(&mut d, 1, 1000);
    record(&mut d, 1, 2000);
    save(&t.file(), &mut d).unwrap();
    let restarted = read(&t.file()).unwrap();
    assert_eq!(restarted.records[0].count, 2);
    assert_eq!(restarted.records[0].last, 2000);
    assert_eq!(restarted.records[0].key, key(1));
    assert!(!std::fs::read_to_string(t.file())
        .unwrap()
        .contains("app-000000"));
}
#[test]
fn failed_uncertain_cancelled_and_retargeted_launches_are_not_recorded() {
    let mut d = enabled();
    for code in [
        Code::Unavailable,
        Code::AccessDenied,
        Code::OutcomeUnknown,
        Code::SessionClosed,
        Code::Busy,
    ] {
        let ticket = prepare(&d, &app(1), &Fake).unwrap();
        assert!(
            !confirm(&mut d, ticket, &Err(LaunchError::new(code)), 1000, || Ok(
                key(1)
            ))
            .unwrap()
        );
    }
    let ticket = prepare(&d, &app(1), &Fake).unwrap();
    assert!(!confirm(&mut d, ticket, &Ok(app(2).path), 1000, || Ok(key(1))).unwrap());
    assert!(d.records.is_empty());
}
#[test]
fn changed_or_missing_bindings_after_launch_are_not_attributed_to_the_old_app() {
    struct Retargeted;
    impl Probe for Retargeted {
        fn inspect(&self, a: &AppInfo) -> Option<Candidate> {
            let mut candidate = Fake.inspect(a)?;
            candidate.identity.target = normalized(&app(2).path);
            candidate.identity.arguments = "--different-profile".into();
            Some(candidate)
        }
    }
    let d = enabled();
    let ticket = prepare(&d, &app(1), &Fake).unwrap();
    assert!(binding_current(&ticket, &[app(1)], &Fake));
    assert!(!binding_current(&ticket, &[app(1)], &Retargeted));
    assert!(!binding_current(&ticket, &[], &Fake));
    assert!(!binding_current(&ticket, &[app(2)], &Fake));
}
#[test]
fn clear_and_opt_out_epochs_block_late_repopulation() {
    let mut d = enabled();
    let ticket = prepare(&d, &app(1), &Fake).unwrap();
    apply(&mut d, Action::Clear, None, &Fake, || unreachable!()).unwrap();
    assert!(!confirm(&mut d, ticket, &Ok(app(1).path), 1000, || Ok(key(1))).unwrap());
    let ticket = prepare(&d, &app(1), &Fake).unwrap();
    apply(
        &mut d,
        Action::Recording { enabled: false },
        None,
        &Fake,
        || unreachable!(),
    )
    .unwrap();
    apply(
        &mut d,
        Action::Recording { enabled: true },
        None,
        &Fake,
        || unreachable!(),
    )
    .unwrap();
    assert!(!confirm(&mut d, ticket, &Ok(app(1).path), 1000, || Ok(key(1))).unwrap());
}
#[test]
fn exclusion_erases_past_usage_blocks_new_records_and_survives_restart() {
    let t = Temp::new();
    let mut d = enabled();
    record(&mut d, 1, 1000);
    let ticket = prepare(&d, &app(1), &Fake).unwrap();
    apply(
        &mut d,
        Action::Exclude {
            id: "unused-runtime-handle".into(),
        },
        Some(&app(1)),
        &Fake,
        || Ok("exc-00000000000000000000000000000001".into()),
    )
    .unwrap();
    assert!(d.records.is_empty());
    assert!(prepare(&d, &app(1), &Fake).is_none());
    assert!(!confirm(&mut d, ticket, &Ok(app(1).path), 2000, || Ok(key(1))).unwrap());
    save(&t.file(), &mut d).unwrap();
    assert_eq!(read(&t.file()).unwrap().excluded.len(), 1);
    apply(
        &mut d,
        Action::Include {
            key: "exc-00000000000000000000000000000001".into(),
        },
        None,
        &Fake,
        || unreachable!(),
    )
    .unwrap();
    assert!(d.records.is_empty());
    assert!(prepare(&d, &app(1), &Fake).is_some());
}
#[test]
fn clearing_usage_preserves_preferences_exclusions_and_pin_file() {
    let t = Temp::new();
    let pin = t.0.join("launcher-pins.json");
    std::fs::write(&pin, b"preserve-pin-order").unwrap();
    let mut d = enabled();
    record(&mut d, 1, 1000);
    apply(
        &mut d,
        Action::Suggestions { enabled: false },
        None,
        &Fake,
        || unreachable!(),
    )
    .unwrap();
    apply(&mut d, Action::Clear, None, &Fake, || unreachable!()).unwrap();
    save(&t.file(), &mut d).unwrap();
    assert!(d.recording && !d.suggestions && d.records.is_empty());
    assert_eq!(std::fs::read(pin).unwrap(), b"preserve-pin-order");
}
#[test]
fn history_is_bounded_and_clock_rollback_does_not_reduce_last_launch() {
    let mut d = enabled();
    for n in 1..=140 {
        record(&mut d, n, u64::from(n) * 1000);
    }
    assert_eq!(d.records.len(), MAX_RECORDS);
    assert!(!d.records.iter().any(|r| r.key == key(1)));
    record(&mut d, 140, 10);
    assert_eq!(
        d.records.iter().find(|r| r.key == key(140)).unwrap().last,
        140000
    );
    validate(&d).unwrap();
}
fn available(i: &Identity) -> Option<(String, String)> {
    Some((i.locator.clone(), i.target.clone()))
}
#[test]
fn deterministic_ranking_deduplicates_pins_suggestions_and_recent() {
    let mut d = enabled();
    for n in 1..=14 {
        record(&mut d, n, 1_000_000 + u64::from(n) * 1000);
    }
    for _ in 0..12 {
        record(&mut d, 3, 1_100_000);
    }
    let pinned = vec![
        Fake.inspect(&app(1)).unwrap().identity,
        Fake.inspect(&app(2)).unwrap().identity,
    ];
    let (a, b) = select(&d, &pinned, 1_200_000, available);
    assert_eq!(a.len(), 5);
    assert_eq!(b.len(), 5);
    assert_eq!(a[0].0.key, key(3));
    let keys: Vec<_> = a.iter().chain(&b).map(|r| r.0.key.clone()).collect();
    assert_eq!(keys.len(), keys.iter().collect::<BTreeSet<_>>().len());
    assert!(!keys.contains(&key(1)));
    let before = keys;
    d.records.reverse();
    let (a, b) = select(&d, &pinned, 1_200_000, available);
    assert_eq!(
        before,
        a.iter()
            .chain(&b)
            .map(|r| r.0.key.clone())
            .collect::<Vec<_>>()
    );
}
#[test]
fn disabled_suggestions_keep_recent_and_unavailable_entries_are_hidden() {
    let mut d = enabled();
    record(&mut d, 1, 1000);
    record(&mut d, 2, 2000);
    d.suggestions = false;
    let (s, r) = select(&d, &[], 3000, |i| {
        if i.locator == normalized(&app(1).path) {
            None
        } else {
            available(i)
        }
    });
    assert!(s.is_empty());
    assert_eq!(r.len(), 1);
    assert_eq!(r[0].0.key, key(2));
    d.recording = false;
    let (s, r) = select(&d, &[], 3000, available);
    assert!(s.is_empty() && r.is_empty());
}
#[test]
fn invalid_or_newer_files_are_preserved_and_invalid_writes_never_replace_them() {
    let t = Temp::new();
    for bytes in [b"{invalid".as_slice(), br#"{"version":9}"#] {
        std::fs::write(t.file(), bytes).unwrap();
        assert!(read(&t.file()).is_err());
        assert_eq!(std::fs::read(t.file()).unwrap(), bytes);
    }
    let mut d = enabled();
    record(&mut d, 1, 1000);
    save(&t.file(), &mut d).unwrap();
    let old = std::fs::read(t.file()).unwrap();
    d.records[0].identity.target = "x".repeat(40000);
    assert!(save(&t.file(), &mut d).is_err());
    assert_eq!(std::fs::read(t.file()).unwrap(), old);
}
#[test]
fn privacy_changes_are_settings_only_and_mutation_payloads_cannot_supply_paths() {
    for label in ["launcher", "dock", "main", "overlay", "settings-secondary"] {
        assert!(!settings_allowed(label));
    }
    assert!(settings_allowed("settings"));
    for label in ["dock", "dock-secondary-2"] {
        assert!(dock_source(label));
    }
    assert!(!dock_source("main"));
    assert!(serde_json::from_value::<Mutation>(serde_json::json!({"expectedRevision":0,"action":{"op":"exclude","id":"x","path":"C:/private.exe"}})).is_err());
}
#[test]
fn frequency_is_saturating_and_ties_are_stable() {
    let mut d = enabled();
    record(&mut d, 1, 1000);
    d.records[0].count = 1_000_000;
    record(&mut d, 1, 1000);
    assert_eq!(d.records[0].count, 1_000_000);
    validate(&d).unwrap();
}
