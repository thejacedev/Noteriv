use crate::store::{self, AppConfig, CreateVaultInput, Vault};
use crate::watcher::WatcherState;
use crate::AppState;
use serde::Deserialize;
use serde_json::{Map, Value};
use tauri::{AppHandle, Manager, State};

#[tauri::command]
pub async fn vault_get_config() -> AppConfig {
    store::get_config()
}

#[tauri::command]
pub async fn vault_is_setup_complete() -> bool {
    store::is_setup_complete()
}

#[tauri::command]
pub async fn vault_get_all() -> Vec<Vault> {
    store::get_vaults()
}

#[tauri::command]
pub async fn vault_get_active() -> Option<Vault> {
    store::get_active_vault().map(with_own_icon)
}

/// A vault that is being opened, with the icon its own file says it has
/// (issue 184): that may have been written there by hand, or have come with
/// the folder. A vault with no such file, or one that cannot be read, keeps
/// the icon it has in the list.
fn with_own_icon(vault: Vault) -> Vault {
    let folder = std::path::Path::new(&vault.path);
    if crate::vault_name::saved(folder).is_none() {
        return vault;
    }
    let icon = crate::vault_name::saved_icon(folder);
    if icon == vault.icon {
        return vault;
    }
    store::set_icon(&vault.id, icon).unwrap_or(vault)
}

#[tauri::command]
pub async fn vault_create(data: CreateVaultInput) -> Vault {
    let vault = store::create_vault(data);
    vaults_changed();
    vault
}

/// The vaults are also listed in the menu of the app's icon, where that is
/// turned on (issue 174).
fn vaults_changed() {
    #[cfg(target_os = "linux")]
    crate::desktop_actions::vaults_changed();
}

/// Whether the app has a menu entry the vaults can be listed in. Null where
/// there is no such thing: outside Linux, and in a Flatpak.
#[tauri::command]
pub async fn vault_menu_entry() -> Option<bool> {
    #[cfg(target_os = "linux")]
    return crate::desktop_actions::Places::here().map(|places| crate::desktop_actions::has_entry(&places));
    #[cfg(not(target_os = "linux"))]
    None
}

/// The name a folder had as a vault, for one that is about to be opened as a
/// vault (issue 173). The page cannot read it: the folder is not a vault yet.
#[tauri::command]
pub async fn vault_saved_name(folder: String) -> Option<String> {
    crate::vault_name::saved(&crate::paths::expand_tilde(&folder))
}

/// Keep a new vault's name in it. The setup asks for this once the vault is
/// done: a repository is only cloned into an empty folder.
#[tauri::command]
pub async fn vault_keep_name(id: String) {
    if let Some(vault) = store::get_vaults().into_iter().find(|vault| vault.id == id) {
        crate::vault_name::save(std::path::Path::new(&vault.path), &vault.name);
    }
}

/// The user's home folder, for the setup to offer `<home>/Noteriv/<name>`
/// as a vault's place. The page has no other way to know it.
#[tauri::command]
pub async fn vault_home_folder() -> Option<String> {
    crate::paths::home_dir().map(|home| home.to_string_lossy().into_owned())
}

#[derive(Debug, Deserialize)]
pub struct UpdateVaultInput {
    pub id: String,
    pub updates: Value,
}

#[tauri::command]
pub async fn vault_update(args: UpdateVaultInput) -> Option<Vault> {
    let vault = store::update_vault(&args.id, &args.updates)?;
    if args.updates.get("name").is_some() {
        crate::vault_name::save(std::path::Path::new(&vault.path), &vault.name);
        vaults_changed();
    }
    if let Some(icon) = args.updates.get("icon") {
        let icon = icon.as_str().and_then(crate::vault_name::icon_of);
        crate::vault_name::remember(std::path::Path::new(&vault.path), &vault.name);
        crate::vault_name::save_icon(std::path::Path::new(&vault.path), icon.as_deref());
        return store::set_icon(&args.id, icon);
    }
    Some(vault)
}

#[tauri::command]
pub async fn vault_delete(app: AppHandle, id: String, force: Option<bool>) -> Result<bool, String> {
    // A vault's saved SelfHost key goes with it. When the credential store
    // can't be reached, the app asks first and `force` leaves the key there.
    if let Err(e) = crate::selfhost::selfhost_disconnect(id.clone()).await {
        if force != Some(true) {
            return Err(e);
        }
        crate::selfhost::forget(&id).await;
    }
    // The key of its S3 storage goes the same way.
    if store::has_s3_sync(&id) {
        if let Err(e) = crate::sync_s3::s3_forget_key(id.clone()).await {
            if force != Some(true) {
                return Err(e);
            }
        }
    }
    let _ = crate::auth::remove_token(&id);
    let ok = store::delete_vault(&id);
    vaults_changed();
    // Also restart watcher so we don't leave it pointing at a deleted vault.
    let state: State<AppState> = app.state();
    let lock_result = state.watcher.lock();
    if let Ok(mut w) = lock_result {
        match store::get_active_vault() {
            Some(active) => {
                let _ = w.start(&active.path, app.clone());
            }
            None => w.stop(),
        }
    }
    Ok(ok)
}

#[tauri::command]
pub async fn vault_set_active(app: AppHandle, id: String) -> Option<Vault> {
    let v = store::set_active_vault(&id)?;
    crate::vault_name::remember(std::path::Path::new(&v.path), &v.name);
    let v = with_own_icon(v);
    let state: State<AppState> = app.state();
    let lock_result = state.watcher.lock();
    if let Ok(mut w) = lock_result {
        let _ = WatcherState::restart(&mut w, &v.path, app.clone());
    }
    Some(v)
}

#[tauri::command]
pub async fn settings_load() -> Map<String, Value> {
    store::load_settings()
}

#[tauri::command]
pub async fn settings_save(settings: Value) -> bool {
    #[cfg(target_os = "linux")]
    let listed = crate::desktop_actions::is_on(&store::load_settings());
    let saved = store::save_settings(&settings);
    // Turned on or off: the vaults go into the app's menu entry, or out of it.
    #[cfg(target_os = "linux")]
    if saved && listed != settings.as_object().is_some_and(crate::desktop_actions::is_on) {
        crate::desktop_actions::refresh();
    }
    saved
}
