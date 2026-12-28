//! M7.1 global Launcher pins. This file is independent of Dock/settings storage.
//! Persisted locators/shortcut targets are Rust-owned, never frontend/catalog ids.
use crate::types::AppInfo;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeSet, io::Read, path::Path, sync::Mutex};
use tauri::{AppHandle, Manager, WebviewWindow};

const MAX_PINS: usize = 64;
const MAX_BYTES: u64 = 512 * 1024;
const MAX_REVISION: u64 = 9_007_199_254_740_991;
static STORE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Identity {
    pub(crate) locator: String,
    pub(crate) target: String,
    pub(crate) arguments: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Pin {
    key: String,
    name: String,
    identity: Identity,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Document {
    version: u8,
    revision: u64,
    global: Vec<Pin>,
}
impl Default for Document {
    fn default() -> Self {
        Self {
            version: 1,
            revision: 0,
            global: vec![],
        }
    }
}
pub(crate) fn valid_key(key: &str) -> bool {
    key.len() == 36
        && key.starts_with("pin-")
        && key.as_bytes()[4..]
            .iter()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(c))
}
pub(crate) fn normalized(value: &str) -> String {
    value.replace('/', "\\").to_lowercase()
}
fn validate(doc: &Document) -> Result<(), String> {
    let mut keys = BTreeSet::new();
    let mut apps = BTreeSet::new();
    let mut locators = BTreeSet::new();
    if doc.version != 1 || doc.revision > MAX_REVISION || doc.global.len() > MAX_PINS {
        return Err(
            "Unsupported or invalid Launcher pins file. Existing pins were preserved.".into(),
        );
    }
    for pin in &doc.global {
        if !valid_key(&pin.key)
            || pin.name.trim().is_empty()
            || pin.name.len() > 1024
            || pin.identity.locator.is_empty()
            || pin.identity.target.is_empty()
            || pin.identity.locator.len() > 32768
            || pin.identity.target.len() > 32768
            || pin.identity.arguments.len() > 32768
            || !keys.insert(&pin.key)
            || !apps.insert((&pin.identity.target, &pin.identity.arguments))
            || !locators.insert(&pin.identity.locator)
        {
            return Err("Invalid or duplicate Launcher pins. Existing data was preserved.".into());
        }
    }
    Ok(())
}
fn read(path: &Path) -> Result<Document, String> {
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Document::default()),
        Err(_) => return Err("Could not read Launcher pins.".into()),
    };
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "Could not read Launcher pins.")?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("Launcher pins file is too large. It was not changed.".into());
    }
    let doc: Document = serde_json::from_slice(&bytes)
        .map_err(|_| "Launcher pins file is invalid. It was not changed.")?;
    validate(&doc)?;
    Ok(doc)
}
pub(crate) struct Candidate {
    pub(crate) identity: Identity,
    pub(crate) launch_target: String,
}
pub(crate) trait Probe {
    fn inspect(&self, app: &AppInfo) -> Option<Candidate>;
}
fn resolve<'a>(
    pin: &Pin,
    apps: &'a [AppInfo],
    probe: &impl Probe,
) -> Option<(&'a AppInfo, Candidate)> {
    resolve_identity(&pin.identity, apps, probe)
}

pub(crate) fn resolve_identity<'a>(
    identity: &Identity,
    apps: &'a [AppInfo],
    probe: &impl Probe,
) -> Option<(&'a AppInfo, Candidate)> {
    // No name/executable-name matching, moved-file guessing or catalog-id fallback.
    apps.iter()
        .filter(|app| normalized(&app.path) == identity.locator)
        .find_map(|app| {
            let candidate = probe.inspect(app)?;
            (candidate.identity == *identity).then_some((app, candidate))
        })
}
pub(crate) fn same_application(a: &Identity, b: &Identity) -> bool {
    a.locator == b.locator || (a.target == b.target && a.arguments == b.arguments)
}
pub(crate) fn global_identities(app: &AppHandle) -> Result<Vec<Identity>, String> {
    let _guard = STORE_LOCK.lock().map_err(|_| "Pins unavailable.")?;
    Ok(read(&path(app)?)?
        .global
        .into_iter()
        .map(|p| p.identity)
        .collect())
}
pub(crate) fn usage_key(prefix: &str) -> Result<String, String> {
    new_key().map(|key| key.replacen("pin-", prefix, 1))
}

#[derive(Serialize)]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub catalog_id: Option<String>,
}
#[derive(Serialize)]
pub struct Snapshot {
    pub revision: u64,
    pub entries: Vec<Entry>,
    pub shortcut: Option<String>,
}
fn view(
    doc: &Document,
    apps: &[AppInfo],
    probe: &impl Probe,
    shortcut: Option<String>,
) -> Snapshot {
    Snapshot {
        revision: doc.revision,
        shortcut,
        entries: doc
            .global
            .iter()
            .map(|pin| {
                let current = resolve(pin, apps, probe);
                Entry {
                    id: pin.key.clone(),
                    name: current
                        .as_ref()
                        .map(|(a, _)| a.name.clone())
                        .unwrap_or_else(|| pin.name.clone()),
                    catalog_id: current
                        .and_then(|(app, _)| crate::launcher_catalog::id_for_path(&app.path)),
                }
            })
            .collect(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Action {
    Pin { id: String },
    Unpin { key: String },
    Reorder { order: Vec<String> },
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Mutation {
    generation: u64,
    expected_revision: u64,
    action: Action,
}
fn apply(
    doc: &mut Document,
    action: &Action,
    selected: Option<&AppInfo>,
    probe: &impl Probe,
    mut new_key: impl FnMut() -> Result<String, String>,
) -> Result<bool, String> {
    match action {
        Action::Pin { .. } => {
            let app = selected
                .ok_or("Application is no longer in the catalog. Refresh and try again.")?;
            let candidate = probe
                .inspect(app)
                .ok_or("This application cannot be pinned safely at its current location.")?;
            if let Some(existing) = doc.global.iter().find(|p| {
                p.identity.locator == candidate.identity.locator
                    || (p.identity.target == candidate.identity.target
                        && p.identity.arguments == candidate.identity.arguments)
            }) {
                if existing.identity != candidate.identity {
                    return Err("This saved pin has a different application binding. Remove the unavailable pin before pinning this entry again.".into());
                }
                return Ok(false);
            }
            if doc.global.len() >= MAX_PINS {
                return Err("You can pin up to 64 applications.".into());
            }
            let key = new_key()?;
            if !valid_key(&key) || doc.global.iter().any(|p| p.key == key) {
                return Err("Could not allocate a pin identity.".into());
            }
            doc.global.push(Pin {
                key,
                name: app.name.clone(),
                identity: candidate.identity,
            });
        }
        Action::Unpin { key } => {
            if !valid_key(key) {
                return Err("Invalid pin.".into());
            }
            let old = doc.global.len();
            doc.global.retain(|p| &p.key != key);
            return Ok(doc.global.len() != old);
        }
        Action::Reorder { order } => {
            let requested: BTreeSet<_> = order.iter().collect();
            if order.len() != doc.global.len()
                || requested.len() != order.len()
                || requested != doc.global.iter().map(|p| &p.key).collect()
            {
                return Err("Pin order changed. Reload pins before reordering.".into());
            }
            if order.iter().eq(doc.global.iter().map(|p| &p.key)) {
                return Ok(false);
            }
            doc.global = order
                .iter()
                .map(|key| doc.global.iter().find(|p| &p.key == key).unwrap().clone())
                .collect();
        }
    }
    Ok(true)
}
fn transact(
    path: &Path,
    expected: u64,
    action: &Action,
    selected: Option<&AppInfo>,
    probe: &impl Probe,
    new_key: impl FnMut() -> Result<String, String>,
    authorize: impl Fn() -> Result<(), String>,
) -> Result<Document, String> {
    let mut doc = read(path)?;
    if expected != doc.revision {
        return Err("Pins changed in another request. Reload pins and try again.".into());
    }
    if apply(&mut doc, action, selected, probe, new_key)? {
        doc.revision = doc
            .revision
            .checked_add(1)
            .filter(|r| *r <= MAX_REVISION)
            .ok_or("Pin revision limit reached.")?;
        validate(&doc)?;
        let bytes = serde_json::to_vec(&doc).map_err(|_| "Could not prepare Launcher pins.")?;
        if bytes.len() as u64 > MAX_BYTES {
            return Err("Launcher pins are too large to save.".into());
        }
        authorize()?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|_| "Could not create the Launcher pins directory.")?;
        }
        crate::utils::atomic_write_file(path, &bytes)
            .map_err(|_| "Could not save Launcher pins. Your previous pins were preserved.")?;
    }
    Ok(doc)
}

fn path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|p| p.join("launcher-pins.json"))
        .map_err(|_| "Launcher pins directory is unavailable.".into())
}
/// The same in-memory settings the hotkey service registers from. Reading the
/// file here can fail while another save replaces it, hiding a working shortcut.
fn shortcut() -> Option<String> {
    let config = {
        let settings = crate::state::SETTINGS_CACHE.get()?.lock().ok()?;
        crate::hotkey::RawConfig::from_settings(&settings)
    };
    config
        .decode()
        .ok()
        .map(|c| c.shortcut)
}
#[tauri::command]
pub async fn launcher_pins_snapshot(
    app: AppHandle,
    window: WebviewWindow,
    generation: u64,
) -> Result<Snapshot, String> {
    crate::launcher_window::authorize_read(&window, generation)?;
    let reply = tauri::async_runtime::spawn_blocking(move || {
        let _guard = STORE_LOCK.lock().map_err(|_| "Launcher pins are busy.")?;
        let doc = read(&path(&app)?)?;
        let apps = crate::launcher_catalog::current_apps()?;
        Ok::<_, String>(view(&doc, &apps, &NativeProbe, shortcut()))
    })
    .await
    .map_err(|_| "Could not load Launcher pins.")??;
    crate::launcher_window::authorize_read(&window, generation)?;
    Ok(reply)
}
#[tauri::command]
pub async fn launcher_pins_mutate(
    app: AppHandle,
    window: WebviewWindow,
    request: Mutation,
) -> Result<Snapshot, String> {
    crate::launcher_window::authorize_read(&window, request.generation)?;
    if request.expected_revision > MAX_REVISION {
        return Err("Invalid pin revision.".into());
    }
    let generation = request.generation;
    let worker_window = window.clone();
    let reply = tauri::async_runtime::spawn_blocking(move || {
        let _guard = STORE_LOCK.lock().map_err(|_| "Launcher pins are busy.")?;
        let selected_path = if let Action::Pin { id } = &request.action {
            Some(
                crate::launcher_catalog::resolve_launch_id(id)
                    .map_err(|_| "Application is no longer available.")?,
            )
        } else {
            None
        };
        let apps = crate::launcher_catalog::current_apps()?;
        let selected = selected_path
            .as_ref()
            .and_then(|path| apps.iter().find(|a| &a.path == path));
        let doc = transact(
            &path(&app)?,
            request.expected_revision,
            &request.action,
            selected,
            &NativeProbe,
            new_key,
            || crate::launcher_window::authorize_read(&worker_window, generation),
        )?;
        Ok::<_, String>(view(&doc, &apps, &NativeProbe, shortcut()))
    })
    .await
    .map_err(|_| "Could not update Launcher pins.")??;
    crate::launcher_window::authorize_read(&window, generation)?;
    Ok(reply)
}
pub(crate) fn resolve_launch(app: &AppHandle, key: &str) -> crate::app_launch::Result<String> {
    use crate::app_launch::{Code, LaunchError};
    let unavailable = || LaunchError::new(Code::Unavailable);
    if !valid_key(key) {
        return Err(LaunchError::new(Code::InvalidSelection));
    }
    let _guard = STORE_LOCK.lock().map_err(|_| unavailable())?;
    let doc = read(&path(app).map_err(|_| unavailable())?).map_err(|_| unavailable())?;
    let pin = doc
        .global
        .iter()
        .find(|p| p.key == key)
        .ok_or_else(unavailable)?;
    let apps = crate::launcher_catalog::current_apps().map_err(|_| unavailable())?;
    resolve(pin, &apps, &NativeProbe)
        .map(|(_, c)| c.launch_target)
        .ok_or_else(unavailable)
}

pub(crate) struct NativeProbe;
fn executable_target(path: &str) -> bool {
    crate::launcher_launch::valid_target(path) && path.to_lowercase().ends_with(".exe")
}
#[cfg(not(test))]
impl Probe for NativeProbe {
    fn inspect(&self, app: &AppInfo) -> Option<Candidate> {
        if !crate::launcher_launch::valid_target(&app.path) {
            return None;
        }
        let locator = normalized(&app.path);
        let lower = app.path.to_lowercase();
        if !app.path.contains(['\\', '/', ':']) || lower.starts_with("shell:appsfolder\\") {
            let id = if lower.starts_with("shell:appsfolder\\") {
                &app.path[17..]
            } else {
                &app.path
            };
            return Some(Candidate {
                identity: Identity {
                    locator,
                    target: format!("aumid:{}", id.to_lowercase()),
                    arguments: String::new(),
                },
                launch_target: format!("shell:AppsFolder\\{id}"),
            });
        }
        let target = if app.path.starts_with('{') {
            unsafe { crate::tray::resolve_path(&app.path) }?
        } else {
            app.path.clone()
        };
        if !Path::new(&target).is_file() {
            return None;
        }
        if lower.ends_with(".lnk") {
            let (executable, arguments) = read_shortcut(&target)?;
            if !executable_target(&executable) || !Path::new(&executable).is_file() {
                return None;
            }
            Some(Candidate {
                identity: Identity {
                    locator,
                    target: normalized(&executable),
                    arguments,
                },
                launch_target: target,
            })
        } else {
            Some(Candidate {
                identity: Identity {
                    locator,
                    target: normalized(&target),
                    arguments: String::new(),
                },
                launch_target: target,
            })
        }
    }
}
#[cfg(not(test))]
fn read_shortcut(path: &str) -> Option<(String, String)> {
    use windows::core::Interface;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, IPersistFile, CLSCTX_ALL, COINIT_APARTMENTTHREADED, STGM,
    };
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
    unsafe {
        let initialized = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        if initialized.is_err() && initialized != windows::Win32::Foundation::RPC_E_CHANGED_MODE {
            return None;
        }
        let _com = crate::app_launch::ComGuard(initialized.is_ok());
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_ALL).ok()?;
        let persist: IPersistFile = link.cast().ok()?;
        let wide: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
        persist
            .Load(windows::core::PCWSTR(wide.as_ptr()), STGM(0))
            .ok()?;
        // Read the recorded target/arguments; NEVER Resolve/repair an old link.
        let mut target = [0u16; 32768];
        let mut args = [0u16; 32768];
        link.GetPath(&mut target, std::ptr::null_mut(), 0).ok()?;
        link.GetArguments(&mut args).ok()?;
        let target = String::from_utf16_lossy(&target[..target.iter().position(|c| *c == 0)?]);
        let args = String::from_utf16_lossy(&args[..args.iter().position(|c| *c == 0)?]);
        (!target.is_empty()).then_some((target, args))
    }
}
#[cfg(not(test))]
fn new_key() -> Result<String, String> {
    unsafe {
        windows::Win32::System::Com::CoCreateGuid()
            .map(|id| format!("pin-{:032x}", id.to_u128()))
            .map_err(|_| "Could not create a pin identity.".into())
    }
}
#[cfg(test)]
impl Probe for NativeProbe {
    fn inspect(&self, _: &AppInfo) -> Option<Candidate> {
        None
    }
}
#[cfg(test)]
fn new_key() -> Result<String, String> {
    Err("Native identities are disabled in unit tests.".into())
}

#[cfg(test)]
#[path = "launcher_pins_tests.rs"]
mod tests;
