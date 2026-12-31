use crate::paths;
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Vault {
    pub id: String,
    pub name: String,
    pub path: String,
    #[serde(rename = "gitRemote")]
    pub git_remote: Option<String>,
    #[serde(rename = "gitBranch")]
    pub git_branch: String,
    #[serde(rename = "autoSync")]
    pub auto_sync: bool,
    #[serde(rename = "lastOpened")]
    pub last_opened: u64,
    /// The emoji beside the vault's name (issue 184). A list from before
    /// 4.13.0 has none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    #[serde(default)]
    pub vaults: Vec<Vault>,
    #[serde(rename = "activeVaultId", default)]
    pub active_vault_id: Option<String>,
    #[serde(rename = "setupComplete", default)]
    pub setup_complete: bool,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            vaults: vec![],
            active_vault_id: None,
            setup_complete: false,
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Matches the JS store.js generateId():
///   Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
fn generate_id() -> String {
    let now = now_ms();
    let mut rng = rand::thread_rng();
    let suffix: String = (0..6)
        .map(|_| {
            let n: u32 = rng.gen_range(0..36);
            char::from_digit(n, 36).unwrap_or('0')
        })
        .collect();
    format!("{}{}", to_base36(now), suffix)
}

fn to_base36(mut n: u64) -> String {
    if n == 0 {
        return "0".into();
    }
    let mut buf = Vec::new();
    while n > 0 {
        let r = (n % 36) as u32;
        buf.push(char::from_digit(r, 36).unwrap());
        n /= 36;
    }
    buf.iter().rev().collect()
}

pub fn read_config() -> AppConfig {
    let path = paths::config_file();
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(parsed) = serde_json::from_str::<AppConfig>(&raw) {
            return parsed;
        }
    }
    AppConfig::default()
}

pub fn write_config(cfg: &AppConfig) {
    let path = paths::config_file();
    if let Ok(s) = serde_json::to_string_pretty(cfg) {
        let _ = fs::write(path, s);
    }
}

pub fn get_config() -> AppConfig {
    read_config()
}

pub fn is_setup_complete() -> bool {
    read_config().setup_complete
}

pub fn get_vaults() -> Vec<Vault> {
    read_config().vaults
}

pub fn get_active_vault() -> Option<Vault> {
    let cfg = read_config();
    let id = cfg.active_vault_id?;
    cfg.vaults.into_iter().find(|v| v.id == id)
}

#[derive(Debug, Deserialize)]
pub struct CreateVaultInput {
    pub name: String,
    #[serde(rename = "vaultPath")]
    pub vault_path: String,
    #[serde(rename = "gitRemote", default)]
    pub git_remote: Option<String>,
    #[serde(rename = "gitBranch", default)]
    pub git_branch: Option<String>,
    #[serde(rename = "autoSync", default)]
    pub auto_sync: Option<bool>,
}

pub fn create_vault(input: CreateVaultInput) -> Vault {
    let mut cfg = read_config();
    let id = generate_id();

    // Expand `~` to the home directory before persisting. Storing literal
    // tilde paths is a footgun: every fs op below us treats `~` as a regular
    // directory name and creates `cwd/~/...`.
    let resolved = paths::expand_tilde(&input.vault_path)
        .to_string_lossy()
        .into_owned();

    let _ = fs::create_dir_all(&resolved);

    let vault = Vault {
        id: id.clone(),
        name: input.name,
        path: resolved,
        git_remote: input.git_remote.filter(|s| !s.is_empty()),
        git_branch: input.git_branch.unwrap_or_else(|| "main".into()),
        auto_sync: input.auto_sync.unwrap_or(false),
        last_opened: now_ms(),
        icon: None,
    };

    cfg.vaults.push(vault.clone());
    cfg.active_vault_id = Some(id);
    cfg.setup_complete = true;
    write_config(&cfg);

    vault
}

pub fn update_vault(id: &str, updates: &Value) -> Option<Vault> {
    let mut cfg = read_config();
    let idx = cfg.vaults.iter().position(|v| v.id == id)?;

    // Apply patch by serializing → merging → deserializing.
    let mut current = serde_json::to_value(&cfg.vaults[idx]).ok()?;
    if let (Value::Object(cur), Value::Object(patch)) = (&mut current, updates) {
        for (k, v) in patch {
            cur.insert(k.clone(), v.clone());
        }
    }
    let merged: Vault = serde_json::from_value(current).ok()?;
    cfg.vaults[idx] = merged.clone();
    write_config(&cfg);
    Some(merged)
}

/// Give a vault in the list its icon, or take it away.
pub fn set_icon(id: &str, icon: Option<String>) -> Option<Vault> {
    let mut cfg = read_config();
    let vault = cfg.vaults.iter_mut().find(|v| v.id == id)?;
    let changed = vault.icon != icon;
    vault.icon = icon;
    let vault = vault.clone();
    if changed {
        write_config(&cfg);
    }
    Some(vault)
}

pub fn delete_vault(id: &str) -> bool {
    let mut cfg = read_config();
    cfg.vaults.retain(|v| v.id != id);
    if cfg.active_vault_id.as_deref() == Some(id) {
        cfg.active_vault_id = cfg.vaults.first().map(|v| v.id.clone());
    }
    if cfg.vaults.is_empty() {
        cfg.setup_complete = false;
    }
    write_config(&cfg);
    // Its sync settings go with it: they hold the address and password of
    // the server it synced with.
    let mut settings = load_settings();
    if forget_vault_sync(&mut settings, id) {
        save_settings(&Value::Object(settings));
    }
    true
}

/// Whether a vault was ever set up to sync with S3 storage, and may have a key saved.
pub fn has_s3_sync(id: &str) -> bool {
    let settings = load_settings();
    let own = settings.get("vaultSync").and_then(|all| all.get(id)).and_then(|own| own.get("s3Sync"));
    own.and_then(|s3| s3.get("accessKeyId")).and_then(Value::as_str).is_some_and(|key| !key.trim().is_empty())
}

/// Take a vault's own sync settings out of the settings. True when there
/// were some.
fn forget_vault_sync(settings: &mut Map<String, Value>, id: &str) -> bool {
    settings
        .get_mut("vaultSync")
        .and_then(Value::as_object_mut)
        .is_some_and(|all| all.remove(id).is_some())
}

pub fn set_active_vault(id: &str) -> Option<Vault> {
    let mut cfg = read_config();
    let idx = cfg.vaults.iter().position(|v| v.id == id)?;
    cfg.vaults[idx].last_opened = now_ms();
    cfg.active_vault_id = Some(id.into());
    let v = cfg.vaults[idx].clone();
    write_config(&cfg);
    Some(v)
}

pub fn load_settings() -> Map<String, Value> {
    let path = paths::settings_file();
    if let Ok(raw) = fs::read_to_string(path) {
        if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(&raw) {
            return map;
        }
    }
    Map::new()
}

pub fn save_settings(settings: &Value) -> bool {
    let path = paths::settings_file();
    serde_json::to_string_pretty(settings)
        .ok()
        .and_then(|s| fs::write(path, s).ok())
        .is_some()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_vault_list_from_before_icons_is_read_and_written_as_it_was() {
        let old = json!({
            "id": "a", "name": "Work", "path": "/notes", "gitRemote": null,
            "gitBranch": "main", "autoSync": false, "lastOpened": 5,
        });
        let vault: Vault = serde_json::from_value(old.clone()).unwrap();
        assert_eq!(vault.icon, None);
        assert_eq!(serde_json::to_value(&vault).unwrap(), old);
    }

    #[test]
    fn a_removed_vaults_sync_settings_are_forgotten() {
        let settings = json!({
            "theme": "nord",
            "vaultSync": { "work": { "extraSyncProvider": "webdav" }, "home": { "extraSyncProvider": "none" } },
        });
        let mut settings = settings.as_object().unwrap().clone();
        assert!(forget_vault_sync(&mut settings, "work"));
        assert_eq!(
            Value::Object(settings.clone()),
            json!({ "theme": "nord", "vaultSync": { "home": { "extraSyncProvider": "none" } } })
        );
        // Nothing to forget: the settings are left alone.
        assert!(!forget_vault_sync(&mut settings, "work"));
        assert!(!forget_vault_sync(&mut Map::new(), "work"));
        let odd = json!({ "vaultSync": "not a list" });
        assert!(!forget_vault_sync(&mut odd.as_object().unwrap().clone(), "work"));
    }
}
