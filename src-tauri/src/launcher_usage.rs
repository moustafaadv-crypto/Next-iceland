//! Explicitly opted-in Bloom launch history only. No process/activity monitoring.
use crate::launcher_pins::{
    normalized, resolve_identity, same_application, Identity, NativeProbe, Probe,
};
use crate::types::AppInfo;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeSet, io::Read, path::Path, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
const MAX_BYTES: u64 = 512 * 1024;
const MAX_RECORDS: usize = 128;
const MAX_EXCLUDED: usize = 64;
const MAX_COUNTER: u64 = 9_007_199_254_740_991;
static LOCK: Mutex<()> = Mutex::new(());
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Record {
    key: String,
    identity: Identity,
    name: String,
    count: u32,
    last: u64,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Exclusion {
    key: String,
    identity: Identity,
    name: String,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Document {
    version: u8,
    revision: u64,
    epoch: u64,
    recording: bool,
    suggestions: bool,
    records: Vec<Record>,
    excluded: Vec<Exclusion>,
}
impl Default for Document {
    fn default() -> Self {
        Self {
            version: 1,
            revision: 0,
            epoch: 0,
            recording: false,
            suggestions: true,
            records: vec![],
            excluded: vec![],
        }
    }
}
pub(crate) fn valid_key(key: &str) -> bool {
    valid_handle(key, "use-")
}
fn valid_handle(key: &str, prefix: &str) -> bool {
    key.len() == prefix.len() + 32
        && key.starts_with(prefix)
        && key.as_bytes()[prefix.len()..]
            .iter()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(c))
}
fn valid_identity(i: &Identity) -> bool {
    !i.locator.is_empty()
        && !i.target.is_empty()
        && i.locator.len() <= 32768
        && i.target.len() <= 32768
        && i.arguments.len() <= 32768
}
fn validate(d: &Document) -> Result<(), String> {
    if d.version != 1
        || d.revision > MAX_COUNTER
        || d.epoch > MAX_COUNTER
        || d.records.len() > MAX_RECORDS
        || d.excluded.len() > MAX_EXCLUDED
    {
        return Err("Unsupported or oversized local usage file. It was preserved.".into());
    }
    let mut keys = BTreeSet::new();
    let mut locators = BTreeSet::new();
    let mut targets = BTreeSet::new();
    for r in &d.records {
        if !valid_key(&r.key)
            || !keys.insert(&r.key)
            || !valid_identity(&r.identity)
            || r.name.trim().is_empty()
            || r.name.len() > 1024
            || r.count == 0
            || r.count > 1_000_000
            || r.last == 0
            || r.last > MAX_COUNTER
            || !locators.insert(&r.identity.locator)
            || !targets.insert((&r.identity.target, &r.identity.arguments))
        {
            return Err("Invalid local usage records. They were preserved.".into());
        }
    }
    let mut excluded_keys = BTreeSet::new();
    let mut excluded_locators = BTreeSet::new();
    for e in &d.excluded {
        if !valid_handle(&e.key, "exc-")
            || !excluded_keys.insert(&e.key)
            || !valid_identity(&e.identity)
            || e.name.trim().is_empty()
            || e.name.len() > 1024
            || !excluded_locators.insert(&e.identity.locator)
        {
            return Err("Invalid excluded applications. The file was preserved.".into());
        }
    }
    Ok(())
}
fn read(path: &Path) -> Result<Document, String> {
    let file = match std::fs::File::open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Document::default()),
        Err(_) => return Err("Could not read local usage settings.".into()),
    };
    let mut bytes = vec![];
    file.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "Could not read local usage settings.")?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("Local usage file is too large. It was preserved.".into());
    }
    let doc = serde_json::from_slice(&bytes)
        .map_err(|_| "Local usage file is invalid. It was preserved.")?;
    validate(&doc)?;
    Ok(doc)
}
fn save(path: &Path, d: &mut Document) -> Result<(), String> {
    d.revision = d
        .revision
        .checked_add(1)
        .filter(|n| *n <= MAX_COUNTER)
        .ok_or("Usage revision limit reached.")?;
    validate(d)?;
    let data = serde_json::to_vec(d).map_err(|_| "Could not prepare local usage data.")?;
    if data.len() as u64 > MAX_BYTES {
        return Err("Local usage data is too large. Previous data was preserved.".into());
    }
    if let Some(p) = path.parent() {
        std::fs::create_dir_all(p).map_err(|_| "Could not create local usage storage.")?;
    }
    crate::utils::atomic_write_file(path, &data)
        .map_err(|_| "Could not save local usage data. Previous data was preserved.".into())
}
fn file(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|p| p.join("launcher-usage.json"))
        .map_err(|_| "Local usage directory is unavailable.".into())
}
fn excluded(d: &Document, i: &Identity) -> bool {
    d.excluded.iter().any(|e| same_application(&e.identity, i))
}
pub(crate) struct Ticket {
    identity: Identity,
    name: String,
    target: String,
    epoch: u64,
}
fn prepare(d: &Document, app: &AppInfo, probe: &impl Probe) -> Option<Ticket> {
    if !d.recording {
        return None;
    }
    let c = probe.inspect(app)?;
    if excluded(d, &c.identity) {
        return None;
    }
    Some(Ticket {
        identity: c.identity,
        name: app.name.clone(),
        target: c.launch_target,
        epoch: d.epoch,
    })
}
fn confirm(
    d: &mut Document,
    ticket: Ticket,
    result: &crate::app_launch::Result<String>,
    now: u64,
    mut new_key: impl FnMut() -> Result<String, String>,
) -> Result<bool, String> {
    let Ok(actual) = result else { return Ok(false) };
    if !d.recording
        || d.epoch != ticket.epoch
        || excluded(d, &ticket.identity)
        || normalized(actual) != normalized(&ticket.target)
        || now == 0
        || now > MAX_COUNTER
    {
        return Ok(false);
    }
    let old = d
        .records
        .iter()
        .find(|r| {
            r.identity.target == ticket.identity.target
                && r.identity.arguments == ticket.identity.arguments
        })
        .cloned();
    let key = if let Some(ref r) = old {
        if r.identity == ticket.identity {
            r.key.clone()
        } else {
            new_key()?
        }
    } else {
        new_key()?
    };
    let count = old
        .as_ref()
        .map(|r| r.count.saturating_add(1).min(1_000_000))
        .unwrap_or(1);
    let last = old.as_ref().map(|r| r.last.max(now)).unwrap_or(now);
    d.records
        .retain(|r| !same_application(&r.identity, &ticket.identity));
    d.records.push(Record {
        key,
        identity: ticket.identity,
        name: ticket.name,
        count,
        last,
    });
    d.records.sort_by(|a, b| {
        b.last
            .cmp(&a.last)
            .then_with(|| a.identity.locator.cmp(&b.identity.locator))
    });
    d.records.truncate(MAX_RECORDS);
    Ok(true)
}
pub(crate) fn prepare_launch(app: &AppHandle, target: &str) -> Option<Ticket> {
    let _guard = LOCK.lock().ok()?;
    let d = read(&file(app).ok()?).ok()?;
    if !d.recording {
        return None;
    }
    let apps = crate::launcher_catalog::current_apps().ok()?;
    let locator = |p: &str| {
        let n = normalized(p);
        n.strip_prefix(r"shell:appsfolder\")
            .unwrap_or(&n)
            .to_owned()
    };
    let selected = apps.iter().find(|a| locator(&a.path) == locator(target))?;
    prepare(&d, selected, &NativeProbe)
}
fn binding_current(ticket: &Ticket, apps: &[AppInfo], probe: &impl Probe) -> bool {
    resolve_identity(&ticket.identity, apps, probe)
        .is_some_and(|(_, c)| normalized(&c.launch_target) == normalized(&ticket.target))
}
pub(crate) fn record_result(
    app: &AppHandle,
    ticket: Ticket,
    result: &crate::app_launch::Result<String>,
) {
    let Ok(_guard) = LOCK.lock() else { return };
    let Ok(path) = file(app) else { return };
    let Ok(mut d) = read(&path) else { return };
    // A shortcut/catalog binding changed during the OS request is uncertain.
    // Skip recording instead of attributing it to the previously resolved app.
    let Ok(apps) = crate::launcher_catalog::current_apps() else {
        return;
    };
    if !binding_current(&ticket, &apps, &NativeProbe) {
        return;
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis().min(MAX_COUNTER as u128) as u64)
        .unwrap_or(0);
    if confirm(&mut d, ticket, result, now, || {
        crate::launcher_pins::usage_key("use-")
    })
    .unwrap_or(false)
        && save(&path, &mut d).is_ok()
    {
        changed(app, d.revision);
    }
}
pub(crate) fn dock_source(label: &str) -> bool {
    label == "dock" || label.starts_with("dock-")
}
fn changed(app: &AppHandle, revision: u64) {
    let _ = app.emit(
        "launcher-usage-changed",
        serde_json::json!({"revision":revision}),
    );
}

#[derive(Serialize)]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub catalog_id: String,
    pub frequency: u32,
    pub last_launch_ms: u64,
    pub reason: String,
}
#[derive(Serialize)]
pub struct Home {
    pub revision: u64,
    pub recording: bool,
    pub suggestions_enabled: bool,
    pub suggestions: Vec<Entry>,
    pub recent: Vec<Entry>,
}
fn score(record: &Record, now: u64) -> u64 {
    u64::from(record.count.min(50)) * 10
        + 240u64.saturating_sub(now.saturating_sub(record.last) / 3_600_000)
}
// Future Workspace context belongs at this selection boundary, not in the recorder.
fn select<'a>(
    d: &'a Document,
    pinned: &[Identity],
    now: u64,
    available: impl Fn(&Identity) -> Option<(String, String)>,
) -> (
    Vec<(&'a Record, String, String)>,
    Vec<(&'a Record, String, String)>,
) {
    if !d.recording {
        return (vec![], vec![]);
    }
    let mut candidates: Vec<_> = d
        .records
        .iter()
        .filter(|r| {
            !excluded(d, &r.identity) && !pinned.iter().any(|p| same_application(p, &r.identity))
        })
        .filter_map(|r| available(&r.identity).map(|(id, name)| (r, id, name)))
        .collect();
    let stable = |a: &Record, b: &Record| {
        a.identity
            .target
            .cmp(&b.identity.target)
            .then_with(|| a.identity.arguments.cmp(&b.identity.arguments))
            .then_with(|| a.identity.locator.cmp(&b.identity.locator))
    };
    candidates.sort_by(|a, b| {
        score(b.0, now)
            .cmp(&score(a.0, now))
            .then_with(|| b.0.last.cmp(&a.0.last))
            .then_with(|| stable(a.0, b.0))
    });
    let suggestions = if d.suggestions {
        candidates
            .iter()
            .take(5)
            .map(|(r, id, name)| (*r, id.clone(), name.clone()))
            .collect()
    } else {
        vec![]
    };
    candidates.retain(|r| {
        !suggestions
            .iter()
            .any(|s| same_application(&s.0.identity, &r.0.identity))
    });
    candidates.sort_by(|a, b| b.0.last.cmp(&a.0.last).then_with(|| stable(a.0, b.0)));
    candidates.truncate(5);
    (suggestions, candidates)
}
#[tauri::command]
pub async fn launcher_usage_snapshot(
    app: AppHandle,
    window: WebviewWindow,
    generation: u64,
) -> Result<Home, String> {
    crate::launcher_window::authorize_read(&window, generation)?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _guard = LOCK.lock().map_err(|_| "Local usage is busy.")?;
        let d = read(&file(&app)?)?;
        let pins = crate::launcher_pins::global_identities(&app)?;
        let apps = crate::launcher_catalog::current_apps()?;
        let now = crate::utils::get_now_ms().max(0) as u64;
        let (suggestions, recent) = select(&d, &pins, now, |identity| {
            let (a, _) = resolve_identity(identity, &apps, &NativeProbe)?;
            Some((
                crate::launcher_catalog::id_for_path(&a.path)?,
                a.name.clone(),
            ))
        });
        let convert = |(r, id, name): (&Record, String, String)| Entry {
            id: r.key.clone(),
            name,
            catalog_id: id,
            frequency: r.count,
            last_launch_ms: r.last,
            reason: format!(
                "Based on {} successful Bloom launch{} and recent activity on this device.",
                r.count,
                if r.count == 1 { "" } else { "es" }
            ),
        };
        Ok::<_, String>(Home {
            revision: d.revision,
            recording: d.recording,
            suggestions_enabled: d.suggestions,
            suggestions: suggestions.into_iter().map(convert).collect(),
            recent: recent.into_iter().map(convert).collect(),
        })
    })
    .await
    .map_err(|_| "Could not load local usage.")??;
    crate::launcher_window::authorize_read(&window, generation)?;
    Ok(result)
}
pub(crate) fn resolve_launch(app: &AppHandle, key: &str) -> crate::app_launch::Result<String> {
    use crate::app_launch::{Code, LaunchError};
    let unavailable = || LaunchError::new(Code::Unavailable);
    if !valid_key(key) {
        return Err(LaunchError::new(Code::InvalidSelection));
    }
    let _guard = LOCK.lock().map_err(|_| unavailable())?;
    let d = read(&file(app).map_err(|_| unavailable())?).map_err(|_| unavailable())?;
    if !d.recording {
        return Err(unavailable());
    }
    let r = d
        .records
        .iter()
        .find(|r| r.key == key && !excluded(&d, &r.identity))
        .ok_or_else(unavailable)?;
    let apps = crate::launcher_catalog::current_apps().map_err(|_| unavailable())?;
    resolve_identity(&r.identity, &apps, &NativeProbe)
        .map(|(_, c)| c.launch_target)
        .ok_or_else(unavailable)
}

#[derive(Serialize)]
pub struct ExcludedEntry {
    key: String,
    name: String,
}
#[derive(Serialize)]
pub struct Preferences {
    revision: u64,
    recording: bool,
    suggestions: bool,
    history_count: usize,
    excluded: Vec<ExcludedEntry>,
    catalog: Vec<crate::launcher_catalog::Entry>,
    catalog_loading: bool,
}
fn preferences(
    d: &Document,
    catalog: Vec<crate::launcher_catalog::Entry>,
    catalog_loading: bool,
) -> Preferences {
    Preferences {
        revision: d.revision,
        recording: d.recording,
        suggestions: d.suggestions,
        history_count: d.records.len(),
        excluded: d
            .excluded
            .iter()
            .map(|e| ExcludedEntry {
                key: e.key.clone(),
                name: e.name.clone(),
            })
            .collect(),
        catalog,
        catalog_loading,
    }
}
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Action {
    Recording { enabled: bool },
    Suggestions { enabled: bool },
    Clear,
    Exclude { id: String },
    Include { key: String },
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Mutation {
    expected_revision: u64,
    action: Action,
}
fn settings_allowed(label: &str) -> bool {
    label == "settings"
}
fn apply(
    d: &mut Document,
    action: Action,
    selected: Option<&AppInfo>,
    probe: &impl Probe,
    new_key: impl FnOnce() -> Result<String, String>,
) -> Result<(), String> {
    match action {
        Action::Recording { enabled } => {
            if d.recording != enabled {
                d.epoch = d.epoch.checked_add(1).ok_or("Usage epoch limit reached.")?;
                d.recording = enabled;
            }
        }
        Action::Suggestions { enabled } => d.suggestions = enabled,
        Action::Clear => {
            d.records.clear();
            d.epoch = d.epoch.checked_add(1).ok_or("Usage epoch limit reached.")?;
        }
        Action::Exclude { .. } => {
            let a = selected.ok_or("Choose an application from the current catalog.")?;
            let c = probe
                .inspect(a)
                .ok_or("This application identity is unavailable.")?;
            d.records
                .retain(|r| !same_application(&r.identity, &c.identity));
            if !excluded(d, &c.identity) {
                if d.excluded.len() >= MAX_EXCLUDED {
                    return Err("You can exclude up to 64 applications.".into());
                }
                d.excluded.push(Exclusion {
                    key: new_key()?,
                    identity: c.identity,
                    name: a.name.clone(),
                });
            }
            d.epoch = d.epoch.checked_add(1).ok_or("Usage epoch limit reached.")?;
        }
        Action::Include { key } => {
            if !valid_handle(&key, "exc-") {
                return Err("Invalid exclusion identity.".into());
            }
            d.excluded.retain(|e| e.key != key);
            d.epoch = d.epoch.checked_add(1).ok_or("Usage epoch limit reached.")?;
        }
    }
    validate(d)
}
#[tauri::command]
pub async fn launcher_usage_settings_snapshot(
    app: AppHandle,
    window: WebviewWindow,
    with_catalog: bool,
    refresh_catalog: bool,
) -> Result<Preferences, String> {
    if !settings_allowed(window.label()) {
        return Err("Usage preferences belong to Settings.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let catalog = if with_catalog {
            Some(crate::launcher_catalog::settings_snapshot(refresh_catalog)?)
        } else {
            None
        };
        let _guard = LOCK.lock().map_err(|_| "Local usage is busy.")?;
        let d = read(&file(&app)?)?;
        Ok(preferences(
            &d,
            catalog
                .as_ref()
                .map(|c| c.entries.clone())
                .unwrap_or_default(),
            catalog.map(|c| c.loading).unwrap_or(false),
        ))
    })
    .await
    .map_err(|_| "Could not read usage preferences.")?
}
#[tauri::command]
pub async fn launcher_usage_configure(
    app: AppHandle,
    window: WebviewWindow,
    request: Mutation,
) -> Result<Preferences, String> {
    if !settings_allowed(window.label()) {
        return Err("Usage consent can only be changed in Settings.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = LOCK.lock().map_err(|_| "Local usage is busy.")?;
        let path = file(&app)?;
        let mut d = read(&path)?;
        if request.expected_revision != d.revision {
            return Err("Usage data changed. Reload and try again.".into());
        }
        let selected = if let Action::Exclude { id } = &request.action {
            let path = crate::launcher_catalog::resolve_launch_id(id)
                .map_err(|_| "Application is no longer available.")?;
            crate::launcher_catalog::current_apps()?
                .into_iter()
                .find(|a| normalized(&a.path) == normalized(&path))
        } else {
            None
        };
        apply(
            &mut d,
            request.action,
            selected.as_ref(),
            &NativeProbe,
            || crate::launcher_pins::usage_key("exc-"),
        )?;
        save(&path, &mut d)?;
        changed(&app, d.revision);
        Ok(preferences(&d, vec![], false))
    })
    .await
    .map_err(|_| "Could not save usage preferences.")?
}
#[cfg(test)]
#[path = "launcher_usage_tests.rs"]
mod tests;
