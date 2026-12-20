//! Launcher hotkey policy. No Windows calls, windows, search or shell actions.
use std::collections::{BTreeMap, HashMap};

pub const ENABLED_KEY: &str = "bloom-launcher-enabled";
pub const SHORTCUT_KEY: &str = "bloom-launcher-shortcut";
// Reserve 0x8000..0xbfff for Clipboard on the same owner thread.
pub const MAX_LAUNCHER_HOTKEY_ID: i32 = 0x7fff;
pub const DEFAULT_SHORTCUT: &str = "Ctrl+Shift+Space";

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Shortcut {
    pub text: String,
    pub modifiers: u32,
    pub key: u32,
}

pub fn parse(value: &str) -> Result<Shortcut, String> {
    if value.len() > 64 {
        return Err("Shortcut is too long.".into());
    }
    let parts: Vec<_> = value.split('+').map(str::trim).collect();
    if !(2..=4).contains(&parts.len()) {
        return Err("Choose Ctrl, Alt or Shift plus one key.".into());
    }
    let mut modifiers = 0;
    for part in &parts[..parts.len() - 1] {
        let flag = match part.to_ascii_lowercase().as_str() {
            "ctrl" => 2,
            "alt" => 1,
            "shift" => 4,
            _ => return Err(
                "Unsupported modifier. Windows-key combinations are reserved for Windows and Dock."
                    .into(),
            ),
        };
        if modifiers & flag != 0 {
            return Err("Duplicate modifier.".into());
        }
        modifiers |= flag;
    }
    let last = parts.last().unwrap().to_ascii_uppercase();
    let key = match last.as_str() {
        "SPACE" => 0x20,
        _ if last.len() == 1 && last.as_bytes()[0].is_ascii_alphanumeric() => {
            last.as_bytes()[0] as u32
        }
        _ => last
            .strip_prefix('F')
            .and_then(|value| value.parse::<u32>().ok())
            .filter(|value| (1..=11).contains(value))
            .map(|value| 0x6f + value)
            .ok_or("Use Space, A–Z, 0–9 or F1–F11. F12 and system keys are not supported.")?,
    };
    // Avoid Shift-only typing and these reserved window-management shortcuts.
    if modifiers == 4 || (modifiers == 1 && (key == 0x20 || key == 0x73)) {
        return Err(
            "This combination is reserved or too disruptive. Add Ctrl or choose another key."
                .into(),
        );
    }
    let mut names: Vec<String> = [(2, "Ctrl"), (1, "Alt"), (4, "Shift")]
        .into_iter()
        .filter(|(flag, _)| modifiers & flag != 0)
        .map(|(_, name)| name.into())
        .collect();
    names.push(if key == 0x20 {
        "Space".into()
    } else if key >= 0x70 {
        format!("F{}", key - 0x6f)
    } else {
        (key as u8 as char).to_string()
    });
    Ok(Shortcut {
        text: names.join("+"),
        modifiers,
        key,
    })
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub enabled: bool,
    pub shortcut: String,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            enabled: false,
            shortcut: DEFAULT_SHORTCUT.into(),
        }
    }
}

impl Config {
    fn validated(&self) -> Result<Self, String> {
        Ok(Self {
            enabled: self.enabled,
            shortcut: parse(&self.shortcut)?.text,
        })
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct RawConfig {
    pub enabled: Option<serde_json::Value>,
    pub shortcut: Option<serde_json::Value>,
}

impl RawConfig {
    pub fn from_settings(settings: &HashMap<String, serde_json::Value>) -> Self {
        Self {
            enabled: settings.get(ENABLED_KEY).cloned(),
            shortcut: settings.get(SHORTCUT_KEY).cloned(),
        }
    }
    pub fn decode(&self) -> Result<Config, String> {
        let enabled = match self.enabled.as_ref().and_then(|v| v.as_str()) {
            None if self.enabled.is_none() => false,
            Some("true") => true,
            Some("false") => false,
            _ => return Err("bloom-launcher-enabled must be the string true or false.".into()),
        };
        let shortcut = match &self.shortcut {
            None => DEFAULT_SHORTCUT.to_string(),
            Some(serde_json::Value::String(value)) => value.clone(),
            _ => return Err("bloom-launcher-shortcut must be a string.".into()),
        };
        Config { enabled, shortcut }.validated()
    }
    pub fn patch(&self, settings: &mut HashMap<String, serde_json::Value>) {
        for (key, value) in [(ENABLED_KEY, &self.enabled), (SHORTCUT_KEY, &self.shortcut)] {
            if let Some(value) = value {
                settings.insert(key.into(), value.clone());
            } else {
                settings.remove(key);
            }
        }
    }
}

impl From<&Config> for RawConfig {
    fn from(value: &Config) -> Self {
        Self {
            enabled: Some(serde_json::Value::String(value.enabled.to_string())),
            shortcut: Some(serde_json::Value::String(value.shortcut.clone())),
        }
    }
}

pub trait Registrar {
    fn register(&mut self, id: i32, shortcut: &Shortcut) -> Result<(), String>;
    fn unregister(&mut self, id: i32) -> Result<(), String>;
}

pub trait Store {
    fn read(&self) -> Result<RawConfig, String>;
    /// Compare the pair and commit both string values in one file transaction.
    fn commit(&mut self, expected: &RawConfig, next: &RawConfig) -> Result<(), String>;
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct Status {
    pub config: Option<Config>,
    pub active_shortcut: Option<String>,
    pub registered: bool,
    pub cleanup_pending: usize,
    pub activations: u64,
    pub error: Option<String>,
    pub running: bool,
    pub pending: bool,
    pub revision: u64,
}

impl Default for Status {
    fn default() -> Self {
        Self {
            config: Some(Config::default()),
            active_shortcut: None,
            registered: false,
            cleanup_pending: 0,
            activations: 0,
            error: None,
            running: false,
            pending: false,
            revision: 0,
        }
    }
}

#[derive(Default)]
pub struct Engine {
    pub status: Status,
    observed: Option<RawConfig>,
    active: Option<i32>,
    registrations: BTreeMap<i32, Shortcut>,
    next_id: i32,
    stopped: bool,
}

impl Engine {
    fn refresh_status(&mut self) {
        self.status.active_shortcut = self
            .active
            .and_then(|id| self.registrations.get(&id))
            .map(|s| s.text.clone());
        self.status.registered = self.status.active_shortcut.is_some() && !self.stopped;
        self.status.cleanup_pending = self.registrations.len() - usize::from(self.active.is_some());
    }
    fn remove(&mut self, registrar: &mut impl Registrar, id: i32) -> Result<(), String> {
        registrar.unregister(id)?;
        self.registrations.remove(&id);
        Ok(())
    }
    fn transition(
        &mut self,
        registrar: &mut impl Registrar,
        store: &mut impl Store,
        request: Option<Config>,
    ) -> Result<bool, String> {
        if self.stopped {
            return Err("Hotkey service is stopping.".into());
        }
        if self.status.cleanup_pending != 0 {
            return Err("A registration could not be released. Restart Bloom Next before changing shortcuts.".into());
        }
        let before = store.read()?;
        self.status.config = before.decode().ok();
        if request.is_none() && self.observed.as_ref() == Some(&before) {
            return Ok(false);
        }
        self.observed = Some(before.clone());
        let persist = request.is_some();
        let desired = match request {
            Some(config) => config.validated()?,
            None => before.decode()?,
        };
        let shortcut = parse(&desired.shortcut)?;
        let old = self.active;
        let unchanged = match old {
            Some(id) => desired.enabled && self.registrations.get(&id) == Some(&shortcut),
            None => !desired.enabled,
        };
        let candidate = if unchanged {
            old
        } else if desired.enabled {
            // Never reuse ids: queued WM_HOTKEY from an old binding stays stale,
            // even after disabling and re-enabling exactly the same chord.
            if self.next_id >= MAX_LAUNCHER_HOTKEY_ID {
                return Err("Registration identifiers exhausted; restart Bloom Next.".into());
            }
            self.next_id += 1;
            registrar.register(self.next_id, &shortcut)?;
            self.registrations.insert(self.next_id, shortcut);
            Some(self.next_id)
        } else {
            None
        };
        let after = if persist {
            RawConfig::from(&desired)
        } else {
            before.clone()
        };
        if persist && before != after {
            if let Err(error) = store.commit(&before, &after) {
                if !unchanged {
                    if let Some(id) = candidate {
                        if let Err(cleanup) = self.remove(registrar, id) {
                            return Err(format!("{error} Cleanup also failed: {cleanup}"));
                        }
                    }
                }
                return Err(error);
            }
        }
        if !unchanged {
            if let Some(id) = old {
                if let Err(error) = self.remove(registrar, id) {
                    let mut detail = format!("Could not release the previous shortcut: {error}");
                    if persist && after != before {
                        if let Err(rollback) = store.commit(&after, &before) {
                            detail.push_str(&format!(" Settings rollback failed: {rollback}"));
                        }
                    }
                    if let Some(id) = candidate {
                        if let Err(cleanup) = self.remove(registrar, id) {
                            detail
                                .push_str(&format!(" New registration cleanup failed: {cleanup}"));
                        }
                    }
                    self.observed = Some(store.read()?);
                    self.status.config = self.observed.as_ref().and_then(|raw| raw.decode().ok());
                    return Err(detail);
                }
            }
        }
        self.active = candidate;
        self.observed = Some(after.clone());
        self.status.config = after.decode().ok();
        Ok(true)
    }
    pub fn apply(
        &mut self,
        registrar: &mut impl Registrar,
        store: &mut impl Store,
        request: Option<Config>,
    ) {
        let result = self.transition(registrar, store, request);
        match result {
            Ok(true) => self.status.error = None,
            Ok(false) => {} // A duplicate external event must not erase a conflict.
            Err(error) => self.status.error = Some(error),
        }
        self.refresh_status();
    }
    pub fn pressed(&mut self, id: i32, modifiers: u32, key: u32) -> bool {
        if self.stopped || self.active != Some(id) {
            return false;
        }
        if !self
            .registrations
            .get(&id)
            .is_some_and(|s| s.modifiers == modifiers && s.key == key)
        {
            return false;
        }
        self.status.activations = self.status.activations.saturating_add(1);
        true
    }
    pub fn shutdown(&mut self, registrar: &mut impl Registrar) {
        self.stopped = true;
        self.active = None;
        for id in self.registrations.keys().copied().collect::<Vec<_>>() {
            if let Err(error) = self.remove(registrar, id) {
                self.status.error = Some(format!("Hotkey cleanup failed: {error}"));
            }
        }
        self.refresh_status();
    }
}

#[cfg(test)]
#[path = "hotkey_tests.rs"]
mod tests;
