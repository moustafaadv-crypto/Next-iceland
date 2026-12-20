//! Read-only projection of the Dock's installed-app cache. Never launches apps.
use crate::catalog_scan::{Report, REPORT};
use crate::types::AppInfo;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;
use std::time::Instant;
use tauri::{AppHandle, WebviewWindow};

#[derive(Clone, Debug, serde::Serialize)]
pub struct Entry {
    pub id: String,
    pub name: String,
}
#[derive(Debug, serde::Serialize)]
pub struct Snapshot {
    pub revision: u64,
    pub initialized: bool,
    pub loading: bool,
    pub stale: bool,
    pub error: Option<String>,
    pub entries: Vec<Entry>,
    pub retrieval_us: u128,
    pub refresh_us: Option<u128>,
    pub payload_bytes: usize,
}
#[derive(Default)]
struct Identities {
    next: u64,
    paths: BTreeMap<String, String>,
}
static IDENTITIES: Mutex<Identities> = Mutex::new(Identities {
    next: 0,
    paths: BTreeMap::new(),
});

impl Identities {
    fn resolve(&self, apps: &[AppInfo], id: &str) -> Option<String> {
        apps.iter()
            .find(|app| {
                self.paths
                    .get(&app.path.to_lowercase())
                    .is_some_and(|known| known == id)
            })
            .map(|app| app.path.clone())
    }
    fn project(&mut self, apps: &[AppInfo]) -> Vec<Entry> {
        let mut seen = BTreeSet::new();
        let mut entries = vec![];
        for app in apps {
            if app.path.trim().is_empty() || app.name.trim().is_empty() {
                continue;
            }
            let path = app.path.to_lowercase();
            if !seen.insert(path.clone()) {
                continue;
            }
            let id = self.paths.entry(path).or_insert_with(|| {
                self.next += 1;
                format!("app-{:016x}", self.next)
            });
            entries.push(Entry {
                id: id.clone(),
                name: app.name.clone(),
            });
        }
        self.paths.retain(|path, _| seen.contains(path));
        entries
    }
    fn targets(&self, apps: &[AppInfo], ids: &[String]) -> Vec<(String, String, String)> {
        let mut seen = BTreeSet::new();
        apps.iter()
            .filter_map(|app| {
                let id = self.paths.get(&app.path.to_lowercase())?;
                (ids.contains(id) && seen.insert(id.clone()))
                    .then(|| (id.clone(), app.path.clone(), app.name.clone()))
            })
            .collect()
    }
}
pub(crate) fn resolve_launch_id(id: &str) -> crate::app_launch::Result<String> {
    use crate::app_launch::{Code, LaunchError};
    if !crate::launcher_launch::valid_id(id) {
        return Err(LaunchError::new(Code::InvalidSelection));
    }
    let apps = crate::state::INSTALLED_APPS_CACHE
        .get_or_init(|| Mutex::new(vec![]))
        .lock()
        .map_err(|_| LaunchError::new(Code::Unavailable))?;
    IDENTITIES
        .lock()
        .map_err(|_| LaunchError::new(Code::Unavailable))?
        .resolve(&apps, id)
        .ok_or_else(|| LaunchError::new(Code::Unavailable))
}
/// Reuse the shared catalog only: never trigger a second enumeration for pins.
pub(crate) fn current_apps() -> Result<Vec<AppInfo>, String> {
    crate::state::INSTALLED_APPS_CACHE
        .get_or_init(|| Mutex::new(vec![]))
        .lock()
        .map(|apps| apps.clone())
        .map_err(|_| "Application catalog is unavailable.".into())
}
pub(crate) fn id_for_path(path: &str) -> Option<String> {
    IDENTITIES
        .lock()
        .ok()?
        .paths
        .get(&path.to_lowercase())
        .cloned()
}
fn view(report: &Report, apps: &[AppInfo], identities: &mut Identities) -> Snapshot {
    Snapshot {
        revision: report.revision,
        initialized: report.has_snapshot,
        loading: report.scanning,
        stale: report.has_snapshot && (report.scanning || report.error.is_some()),
        error: report.error.clone(),
        entries: identities.project(apps),
        retrieval_us: 0,
        refresh_us: report.scan_us,
        payload_bytes: 0,
    }
}
fn authorize(window: &WebviewWindow, generation: u64) -> Result<(), String> {
    crate::launcher_window::authorize_read(window, generation)
}

#[tauri::command]
pub async fn launcher_catalog_snapshot(
    window: WebviewWindow,
    generation: u64,
    refresh: bool,
) -> Result<Snapshot, String> {
    authorize(&window, generation)?;
    let snapshot = tauri::async_runtime::spawn_blocking(move || snapshot(refresh))
        .await
        .map_err(|_| "تعذر تحميل الكتالوج.")??;
    authorize(&window, generation)?;
    Ok(snapshot)
}
fn snapshot(refresh: bool) -> Result<Snapshot, String> {
    let started = Instant::now();
    let unattempted = !REPORT
        .lock()
        .map_err(|_| "تعذر قراءة حالة الفحص.")?
        .attempted;
    if refresh || unattempted {
        request_scan();
    }
    let report = REPORT.lock().map_err(|_| "تعذر قراءة حالة الفحص.")?;
    let apps = crate::state::INSTALLED_APPS_CACHE
        .get_or_init(|| Mutex::new(vec![]))
        .lock()
        .map_err(|_| "تعذر قراءة قائمة التطبيقات.")?;
    let mut identities = IDENTITIES
        .lock()
        .map_err(|_| "تعذر تجهيز هويات التطبيقات.")?;
    let mut snapshot = view(&report, &apps, &mut identities);
    drop(identities);
    drop(apps);
    drop(report);
    snapshot.retrieval_us = started.elapsed().as_micros();
    // Counts serialized data only; no path, query or installed-app names in logs.
    snapshot.payload_bytes = serde_json::to_vec(&snapshot)
        .map_err(|_| "تعذر تجهيز القائمة.")?
        .len();
    // Including this number may change its own digit count; converge to the exact size.
    loop {
        let size = serde_json::to_vec(&snapshot)
            .map_err(|_| "تعذر تجهيز القائمة.")?
            .len();
        if size == snapshot.payload_bytes {
            break;
        }
        snapshot.payload_bytes = size;
    }
    crate::diagnostics::record(
        "launcher_catalog_snapshot",
        &format!(
            "revision={} entries={} retrieval_us={} payload_bytes={} refresh={refresh}",
            snapshot.revision,
            snapshot.entries.len(),
            snapshot.retrieval_us,
            snapshot.payload_bytes
        ),
    );
    Ok(snapshot)
}
pub(crate) fn settings_snapshot(refresh: bool) -> Result<Snapshot, String> {
    snapshot(refresh)
}

#[cfg(not(test))]
fn request_scan() {
    crate::services::trigger_app_scan();
}
#[cfg(test)]
fn request_scan() {} // Tests exercise ScanLease with local flags, never enumerate the user's apps.

#[tauri::command]
pub async fn launcher_catalog_icons(
    app: AppHandle,
    window: WebviewWindow,
    generation: u64,
    ids: Vec<String>,
) -> Result<BTreeMap<String, String>, String> {
    authorize(&window, generation)?;
    if ids.len() > 7
        || ids.iter().any(|id| {
            id.len() != 20
                || !id.starts_with("app-")
                || !id.as_bytes()[4..].iter().all(u8::is_ascii_hexdigit)
        })
    {
        return Err("Invalid visible icon request.".into());
    }
    let targets = {
        let apps = crate::state::INSTALLED_APPS_CACHE
            .get_or_init(|| Mutex::new(vec![]))
            .lock()
            .map_err(|_| "Catalog unavailable.")?;
        IDENTITIES
            .lock()
            .map_err(|_| "Identities unavailable.")?
            .targets(&apps, &ids)
    };
    let mut icons = BTreeMap::new();
    for (id, path, name) in targets {
        authorize(&window, generation)?;
        if let Ok(Some(icon)) = read_icon(app.clone(), path, name).await {
            if safe_icon(&icon) {
                icons.insert(id, icon);
            }
        }
    }
    authorize(&window, generation)?;
    Ok(icons)
}
#[cfg(not(test))]
async fn read_icon(app: AppHandle, path: String, name: String) -> Result<Option<String>, String> {
    // Same icon cache/extraction as Dock; request only at most seven visible ids.
    crate::commands::get_app_icon(app, path, Some(name), None).await
}
#[cfg(test)]
async fn read_icon(_: AppHandle, _: String, _: String) -> Result<Option<String>, String> {
    Ok(None)
}
fn safe_icon(icon: &str) -> bool {
    icon.len() <= 64 * 1024 && icon.starts_with("data:image/png;base64,")
}

#[cfg(test)]
mod tests {
    use super::*;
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
    #[test]
    fn identities_come_from_catalog_paths_not_display_names_or_browser_exes() {
        let mut ids = Identities::default();
        let apps = vec![
            app("Design", "pwa.one"),
            app("Design", "pwa.two"),
            app("Design", "pkg_id!App"),
            app("Other", "PWA.ONE"),
        ];
        let first = ids.project(&apps);
        assert_eq!(first.len(), 3);
        assert_ne!(first[0].id, first[1].id);
        let update = ids.project(&[apps[2].clone(), apps[1].clone(), apps[0].clone()]);
        assert_eq!(first[0].id, update[2].id);
        assert_eq!(first[1].id, update[1].id);
    }
    #[test]
    fn snapshots_hide_paths_executables_and_window_metadata() {
        let apps = vec![app("Editor", r"C:\Users\private\editor.exe")];
        let mut ids = Identities::default();
        let snapshot = view(
            &Report {
                has_snapshot: true,
                ..Default::default()
            },
            &apps,
            &mut ids,
        );
        let encoded = serde_json::to_string(&snapshot).unwrap();
        for private in [
            "Users",
            "private",
            "editor.exe",
            "executable",
            "hwnd",
            "path",
        ] {
            assert!(!encoded.contains(private));
        }
    }
    #[test]
    fn initial_loading_empty_error_and_stale_snapshots_are_distinct() {
        let mut ids = Identities::default();
        let loading = view(
            &Report {
                scanning: true,
                ..Default::default()
            },
            &[],
            &mut ids,
        );
        assert!(!loading.initialized && loading.loading);
        let empty = view(
            &Report {
                has_snapshot: true,
                ..Default::default()
            },
            &[],
            &mut ids,
        );
        assert!(empty.initialized && !empty.loading && empty.error.is_none());
        let failed = view(
            &Report {
                error: Some("failure".into()),
                ..Default::default()
            },
            &[],
            &mut ids,
        );
        assert!(!failed.initialized && failed.error.is_some());
        let stale = view(
            &Report {
                has_snapshot: true,
                scanning: true,
                ..Default::default()
            },
            &[app("Editor", "a")],
            &mut ids,
        );
        assert!(stale.stale && !stale.entries.is_empty());
    }
    #[test]
    fn icon_ids_can_only_resolve_current_catalog_targets() {
        let mut ids = Identities::default();
        let apps = vec![app("One", "a"), app("Two", "b")];
        let entries = ids.project(&apps);
        assert_eq!(
            ids.targets(&apps, &[entries[1].id.clone()]),
            vec![(entries[1].id.clone(), "b".into(), "Two".into())]
        );
        assert!(ids.targets(&[], &[entries[1].id.clone()]).is_empty());
        assert!(ids.targets(&apps, &["C:\\unknown.exe".into()]).is_empty());
    }
    #[test]
    fn launch_identity_resolves_exact_duplicate_name_pwa_and_aumid_catalog_entries() {
        let mut ids = Identities::default();
        let apps = vec![
            app("Design", r"C:\Menu\One.lnk"),
            app("Design", r"C:\Menu\Two.lnk"),
            app("Design", "Pack_pub!SpecificApp"),
        ];
        let entries = ids.project(&apps);
        for (entry, source) in entries.iter().zip(&apps) {
            assert_eq!(ids.resolve(&apps, &entry.id), Some(source.path.clone()));
        }
        assert_eq!(ids.resolve(&apps[1..], &entries[0].id), None);
        assert_eq!(ids.resolve(&apps, "Design"), None);
        assert_eq!(ids.resolve(&apps, r"C:\Menu\One.lnk"), None);
        assert_eq!(ids.resolve(&apps, "app-ffffffffffffffff"), None);
        let old = entries[0].id.clone();
        ids.project(&apps[1..]);
        assert_eq!(ids.resolve(&apps, &old), None);
    }
    #[test]
    fn icon_payloads_are_bounded_and_not_remote_or_svg() {
        assert!(safe_icon("data:image/png;base64,AAAA"));
        for value in [
            "https://remote/icon.png",
            "data:image/svg+xml,<svg>",
            "file:///secret",
        ] {
            assert!(!safe_icon(value));
        }
        assert!(!safe_icon(&format!(
            "data:image/png;base64,{}",
            "A".repeat(64 * 1024)
        )));
    }
}
