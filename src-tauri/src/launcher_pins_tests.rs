use super::*;
use std::path::PathBuf;
#[test]
fn shortcut_bindings_require_absolute_executables_not_relative_or_nested_links() {
    for target in [
        "editor.exe",
        r"C:\Menu\another.lnk",
        "https://example.com",
        "Package!App",
    ] {
        assert!(!executable_target(target));
    }
    assert!(executable_target(r"C:\Apps\Editor.exe"));
    assert!(executable_target(r"\\server\share\Editor.exe"));
}
fn app(name: &str, path: &str) -> AppInfo {
    AppInfo {
        name: name.into(),
        path: path.into(),
        icon: None,
        is_running: false,
        hwnd: None,
        executable: None,
        all_hwnds: None,
    }
}
struct Fake {
    target: String,
    args: String,
    available: bool,
}
impl Default for Fake {
    fn default() -> Self {
        Self {
            target: r"c:\apps\editor.exe".into(),
            args: String::new(),
            available: true,
        }
    }
}
impl Probe for Fake {
    fn inspect(&self, app: &AppInfo) -> Option<Candidate> {
        self.available.then(|| Candidate {
            identity: Identity {
                locator: normalized(&app.path),
                target: self.target.clone(),
                arguments: self.args.clone(),
            },
            launch_target: app.path.clone(),
        })
    }
}
fn key(n: u64) -> String {
    format!("pin-{n:032x}")
}
fn pin_action() -> Action {
    Action::Pin {
        id: "app-0000000000000001".into(),
    }
}
fn add(doc: &mut Document, n: u64, app: &AppInfo, probe: &impl Probe) {
    assert!(apply(doc, &pin_action(), Some(app), probe, || Ok(key(n))).unwrap());
}
struct Temp(PathBuf);
impl Temp {
    fn new() -> Self {
        let p = std::env::temp_dir().join(format!(
            "bloom-launcher-pins-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&p).unwrap();
        Self(p)
    }
    fn file(&self) -> PathBuf {
        self.0.join("launcher-pins.json")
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
            .starts_with("bloom-launcher-pins-test-"));
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn persistence_reloads_exact_order_and_never_stores_runtime_catalog_ids() {
    let t = Temp::new();
    let a = app("Editor", r"C:\Apps\editor.exe");
    let b = app("Other", r"C:\Apps\other.exe");
    let doc = transact(
        &t.file(),
        0,
        &pin_action(),
        Some(&a),
        &Fake::default(),
        || Ok(key(1)),
        || Ok(()),
    )
    .unwrap();
    assert_eq!(doc.revision, 1);
    let other = Fake {
        target: r"c:\apps\other.exe".into(),
        ..Fake::default()
    };
    transact(
        &t.file(),
        1,
        &pin_action(),
        Some(&b),
        &other,
        || Ok(key(2)),
        || Ok(()),
    )
    .unwrap();
    transact(
        &t.file(),
        2,
        &Action::Reorder {
            order: vec![key(2), key(1)],
        },
        None,
        &other,
        || unreachable!(),
        || Ok(()),
    )
    .unwrap();
    let restarted = read(&t.file()).unwrap();
    assert_eq!(
        restarted
            .global
            .iter()
            .map(|p| p.key.clone())
            .collect::<Vec<_>>(),
        vec![key(2), key(1)]
    );
    let raw = std::fs::read_to_string(t.file()).unwrap();
    assert!(!raw.contains("app-0000000000000001"));
    transact(
        &t.file(),
        3,
        &Action::Unpin { key: key(2) },
        None,
        &other,
        || unreachable!(),
        || Ok(()),
    )
    .unwrap();
    assert_eq!(read(&t.file()).unwrap().global.len(), 1);
}
#[test]
fn duplicate_identity_and_alias_do_not_create_duplicate_pins() {
    let mut d = Document::default();
    let a = app("Editor", r"C:\Apps\Editor.exe");
    add(&mut d, 1, &a, &Fake::default());
    assert!(!apply(
        &mut d,
        &pin_action(),
        Some(&a),
        &Fake::default(),
        || panic!("must not allocate")
    )
    .unwrap());
    assert_eq!(d.global.len(), 1);
    let alias = app("Other label", r"C:\Start\alias.lnk");
    assert!(apply(
        &mut d,
        &pin_action(),
        Some(&alias),
        &Fake::default(),
        || Ok(key(2))
    )
    .is_err());
}
#[test]
fn names_and_reused_process_ids_never_rebind_an_unavailable_pin() {
    let a = app("Editor", r"C:\Apps\Editor.exe");
    let mut d = Document::default();
    add(&mut d, 1, &a, &Fake::default());
    let different = app("Editor", r"C:\Other\editor.exe");
    assert!(resolve(&d.global[0], &[different], &Fake::default()).is_none());
    assert!(resolve(&d.global[0], &[], &Fake::default()).is_none());
    assert!(resolve(&d.global[0], &[a], &Fake::default()).is_some());
}
#[test]
fn changing_shortcut_target_or_profile_makes_saved_pin_unavailable() {
    let a = app("Browser profile", r"C:\Start\Profile.lnk");
    let initial = Fake {
        args: "--profile=A".into(),
        ..Fake::default()
    };
    let mut d = Document::default();
    add(&mut d, 1, &a, &initial);
    for modified in [
        Fake {
            args: "--profile=B".into(),
            ..Fake::default()
        },
        Fake {
            target: r"c:\other.exe".into(),
            args: "--profile=A".into(),
            available: true,
        },
        Fake {
            available: false,
            ..initial
        },
    ] {
        assert!(resolve(&d.global[0], std::slice::from_ref(&a), &modified).is_none());
        assert!(apply(&mut d, &pin_action(), Some(&a), &modified, || Ok(key(2))).is_err());
        assert_eq!(d.global.len(), 1);
    }
}
#[test]
fn reorder_rejects_duplicates_missing_extra_or_unknown_keys_without_mutating() {
    let a = app("A", r"C:\a.exe");
    let mut d = Document::default();
    add(&mut d, 1, &a, &Fake::default());
    for order in [vec![], vec![key(1), key(1)], vec![key(2)]] {
        assert!(apply(
            &mut d,
            &Action::Reorder { order },
            None,
            &Fake::default(),
            || unreachable!()
        )
        .is_err());
        assert_eq!(d.global[0].key, key(1));
    }
}
#[test]
fn corrupt_or_newer_schema_and_stale_writes_preserve_existing_file() {
    let t = Temp::new();
    for bytes in [
        b"{bad".as_slice(),
        br#"{"version":2,"revision":0,"global":[]}"#,
    ] {
        std::fs::write(t.file(), bytes).unwrap();
        assert!(transact(
            &t.file(),
            0,
            &pin_action(),
            Some(&app("A", r"C:\a.exe")),
            &Fake::default(),
            || Ok(key(1)),
            || Ok(())
        )
        .is_err());
        assert_eq!(std::fs::read(t.file()).unwrap(), bytes);
    }
    std::fs::write(t.file(), serde_json::to_vec(&Document::default()).unwrap()).unwrap();
    let before = std::fs::read(t.file()).unwrap();
    assert!(transact(
        &t.file(),
        1,
        &pin_action(),
        None,
        &Fake::default(),
        || Ok(key(1)),
        || Ok(())
    )
    .is_err());
    assert_eq!(std::fs::read(t.file()).unwrap(), before);
}
#[test]
fn closed_generation_cannot_commit_pins_and_dock_preferences_are_untouched() {
    let t = Temp::new();
    std::fs::write(
        t.0.join("settings.json"),
        br#"{"dock-pins":"keep","bloom-launcher-shortcut":"Alt+Space"}"#,
    )
    .unwrap();
    assert!(transact(
        &t.file(),
        0,
        &pin_action(),
        Some(&app("A", r"C:\a.exe")),
        &Fake::default(),
        || Ok(key(1)),
        || Err("Session closed".into())
    )
    .is_err());
    assert!(!t.file().exists());
    assert_eq!(
        std::fs::read_to_string(t.0.join("settings.json")).unwrap(),
        r#"{"dock-pins":"keep","bloom-launcher-shortcut":"Alt+Space"}"#
    );
}
#[test]
fn mutation_contract_does_not_accept_frontend_paths_names_or_unknown_operations() {
    for bad in [
        serde_json::json!({"generation":1,"expectedRevision":0,"action":{"op":"pin","id":"app-0000000000000001","path":"C:/other.exe"}}),
        serde_json::json!({"generation":1,"expectedRevision":0,"action":{"op":"launch","id":"x"}}),
    ] {
        assert!(serde_json::from_value::<Mutation>(bad).is_err());
    }
    assert!(!valid_key("app-0000000000000001"));
}
#[test]
fn unavailable_projection_contains_only_public_labels_and_handles() {
    let a = app("Editor", r"C:\Private\editor.exe");
    let mut d = Document::default();
    add(&mut d, 1, &a, &Fake::default());
    let view = view(&d, &[], &Fake::default(), Some("Alt+Space".into()));
    let json = serde_json::to_string(&view).unwrap();
    assert!(json.contains("Editor"));
    assert!(json.contains("null"));
    for hidden in ["Private", "target", "arguments", "locator"] {
        assert!(!json.contains(hidden));
    }
}
#[test]
fn native_probes_and_keys_are_disabled_in_test_builds() {
    assert!(NativeProbe.inspect(&app("A", r"C:\a.exe")).is_none());
    assert!(new_key().is_err());
}
