//! SelfHost connection state stays outside the vault. Only an opaque reference,
//! the public origin and a revision pin go on disk. Secrets live in the OS
//! credential store when requested and available, or only in this process.
mod api;
mod files;
mod sync;

use anyhow::{ensure, Context, Result};
use api::{digest, Commit, Remote};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::OnceLock,
};
use tauri::Manager;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tokio::sync::Mutex;
use zeroize::Zeroizing;

#[derive(Serialize, Deserialize)]
struct Link {
    path: PathBuf,
    url: String,
    vault: String,
    session_only: bool,
    pin: Option<sync::Pin>,
}

impl Link {
    fn slot(&self, id: &str) -> Result<String> {
        // Bind credentials to the selected server, local directory and vault.
        // Editing metadata must never redirect a saved token to another host.
        Ok(digest(&serde_json::to_vec(&(
            id,
            &self.path,
            &self.url,
            &self.vault,
        ))?))
    }
}

fn record(id: &str) -> PathBuf {
    crate::paths::user_data_dir()
        .join("sync")
        .join(format!("selfhost-{}.json", digest(id.as_bytes())))
}

fn load(id: &str) -> Result<Option<Link>> {
    let file = record(id);
    if !file.try_exists()? {
        return Ok(None);
    }
    Ok(Some(serde_json::from_slice(&fs::read(file)?)?))
}

fn save(id: &str, link: &Link) -> Result<()> {
    files::write(&record(id), &serde_json::to_vec(link)?, true)
}

fn local(id: &str) -> Result<(crate::store::Vault, PathBuf)> {
    let vault = crate::store::get_vaults()
        .into_iter()
        .find(|v| v.id == id)
        .context("Unknown vault.")?;
    ensure!(
        vault.git_remote.as_deref().unwrap_or("").is_empty(),
        "Remove the Git remote before using SelfHost."
    );
    let root = dunce::canonicalize(&vault.path).context("The vault directory is unavailable.")?;
    ensure!(root.is_dir(), "Choose a vault directory.");
    let data = dunce::canonicalize(crate::paths::user_data_dir())?;
    ensure!(
        !root.starts_with(&data) && !data.starts_with(&root),
        "Cannot sync the app's private data directory."
    );
    for other in crate::store::get_vaults()
        .into_iter()
        .filter(|v| v.id != id)
    {
        if let Ok(path) = dunce::canonicalize(&other.path) {
            ensure!(
                !root.starts_with(&path) && !path.starts_with(&root),
                "This folder overlaps another local vault, {}.",
                other.name
            );
        }
    }
    Ok((vault, root))
}

type Sessions = HashMap<String, Zeroizing<String>>;

// Also serialize automatic, manual and reconnect operations across windows.
fn sessions() -> &'static Mutex<Sessions> {
    static STATE: OnceLock<Mutex<Sessions>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Each vault's file hashes from its last sync while the app runs, so a sync
/// reads only the files that changed. Used only under the `sessions` lock.
fn hash_caches() -> &'static std::sync::Mutex<HashMap<String, files::HashCache>> {
    static STATE: OnceLock<std::sync::Mutex<HashMap<String, files::HashCache>>> = OnceLock::new();
    STATE.get_or_init(Default::default)
}

fn entry(slot: &str) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new("com.noteriv.SelfHost", slot)
}

async fn unlock(cache: &mut Sessions, id: &str, link: &Link) -> Result<Zeroizing<String>> {
    let slot = link.slot(id)?;
    if !cache.contains_key(&slot) {
        ensure!(
            !link.session_only,
            "Session ended. Re-enter the device token and vault key in Sync settings."
        );
        let name = slot.clone();
        let value = tokio::task::spawn_blocking(move || entry(&name)?.get_password()).await?
            .map_err(|_| anyhow::anyhow!("Could not unlock SelfHost. Unlock your system credential store or re-enter your credentials."))?;
        cache.insert(slot.clone(), Zeroizing::new(value));
    }
    Ok(cache[&slot].clone())
}

async fn connected(cache: &mut Sessions, id: &str) -> Result<(Link, Remote)> {
    let link = load(id)?.context("Connect this vault in Sync settings first.")?;
    let secret = unlock(cache, id, &link).await?;
    let (token, key) = secret
        .split_once('\n')
        .context("Invalid SelfHost credentials.")?;
    let remote = Remote::new(&link.url, token, key)?;
    ensure!(
        remote.vault == link.vault,
        "The stored key belongs to a different vault."
    );
    Ok((link, remote))
}

fn display(e: anyhow::Error) -> String {
    format!("{e:#}")
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkInput {
    vault_id: String,
    url: String,
    token: String,
    key: String,
    create: bool,
    remember: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    url: String,
    revision: Option<u64>,
    session_only: bool,
    needs_unlock: bool,
}

fn info(link: &Link, unlocked: bool) -> Info {
    Info {
        url: link.url.clone(),
        revision: link.pin.as_ref().map(|p| p.commit.revision),
        session_only: link.session_only,
        needs_unlock: link.session_only && !unlocked,
    }
}

#[tauri::command]
pub async fn selfhost_info(id: String) -> Result<Option<Info>, String> {
    let Some(link) = load(&id).map_err(display)? else {
        return Ok(None);
    };
    let cached = sessions()
        .lock()
        .await
        .contains_key(&link.slot(&id).map_err(display)?);
    Ok(Some(info(&link, cached)))
}

#[tauri::command]
pub fn selfhost_generate(device: bool) -> (String, String) {
    let secret = api::generate(if device { "nd1_" } else { "nv1_" });
    let hash = digest(secret.as_bytes());
    (secret, hash)
}

async fn link(app: tauri::AppHandle, args: LinkInput) -> Result<Info> {
    let mut cache = sessions().lock().await;
    let id = &args.vault_id;
    let (_, path) = local(id)?;
    let url = api::origin(&args.url)?;
    let token = Zeroizing::new(args.token);
    let key = Zeroizing::new(args.key);
    let remote = Remote::new(&url, &token, &key)?;
    let old = load(id)?;
    if let Some(previous) = &old {
        ensure!(!args.create && previous.vault == remote.vault && previous.url == url && previous.path == path,
            "This folder already has a connection. Disconnect it before changing the server or vault.");
    }
    for other in crate::store::get_vaults()
        .into_iter()
        .filter(|v| v.id != *id)
    {
        if load(&other.id)?.is_some_and(|link| link.vault == remote.vault) {
            anyhow::bail!(
                "{} already uses this SelfHost key on this computer.",
                other.name
            );
        }
    }
    // A plugin must not silently pair a local vault with a server and key it controls.
    if old.is_none() {
        let confirmed = app.dialog()
            .message(format!(
                "Sync the files in {} with {}? Only continue if you trust this server address and chose the vault key yourself.",
                path.display(), url
            ))
            .title("Connect Notervv SelfHost")
            .buttons(MessageDialogButtons::OkCancel)
            .blocking_show();
        ensure!(confirmed, "Connection cancelled.");
    }
    if args.create {
        remote
            .publish(None, &api::Tree::new())
            .await?
            .context("Vault already exists. Join with this key instead.")?;
    } else {
        remote.tree(&remote.commit(None).await?).await?;
    }
    let had_saved_credentials = old.as_ref().is_some_and(|link| !link.session_only);
    let mut link = Link {
        url,
        path,
        vault: remote.vault,
        session_only: false,
        pin: old.and_then(|l| l.pin),
    };
    let slot = link.slot(id)?;
    let secret = Zeroizing::new(format!("{}\n{}", token.as_str(), key.as_str()));
    link.session_only = if args.remember {
        let name = slot.clone();
        let value = secret.clone();
        tokio::task::spawn_blocking(move || entry(&name)?.set_password(&value))
            .await?
            .is_err()
    } else {
        true
    };
    ensure!(
        !link.session_only || !had_saved_credentials,
        "Unlock your system credential store before updating saved credentials."
    );
    save(id, &link)?;
    cache.insert(slot, secret);
    Ok(info(&link, true))
}

#[tauri::command]
pub async fn selfhost_link(app: tauri::AppHandle, args: LinkInput) -> Result<Info, String> {
    link(app, args).await.map_err(display)
}

#[tauri::command]
pub async fn selfhost_disconnect(id: String) -> Result<(), String> {
    let mut cache = sessions().lock().await;
    let Some(link) = load(&id).map_err(display)? else {
        return Ok(());
    };
    let slot = link.slot(&id).map_err(display)?;
    if !link.session_only {
        let name = slot.clone();
        let result = tokio::task::spawn_blocking(move || entry(&name)?.delete_credential())
            .await
            .map_err(|e| e.to_string())?;
        if !matches!(result, Ok(()) | Err(keyring::Error::NoEntry)) {
            return Err("Unlock the system credential store to remove the saved key.".into());
        }
    }
    cache.remove(&slot);
    if let Ok(mut all) = hash_caches().lock() {
        all.remove(&id);
    }
    fs::remove_file(record(&id)).map_err(|e| e.to_string())
}

/// Drop this app's record of a vault's connection without touching the
/// credential store, for a vault removed while the store can't be reached.
pub(crate) async fn forget(id: &str) {
    let mut cache = sessions().lock().await;
    if let Ok(Some(link)) = load(id) {
        if let Ok(slot) = link.slot(id) {
            cache.remove(&slot);
        }
    }
    if let Ok(mut all) = hash_caches().lock() {
        all.remove(id);
    }
    let _ = fs::remove_file(record(id));
}

#[tauri::command]
pub async fn selfhost_reveal(app: tauri::AppHandle, id: String) -> Result<Option<String>, String> {
    let link = load(&id)
        .map_err(display)?
        .ok_or("No SelfHost connection.")?;
    // Rendered notes and plugins must not be able to silently export a stored key.
    let confirmed = app.dialog().message(format!("Show the private vault key for {} in Settings? Anyone with this key can decrypt the vault.", link.path.display()))
        .title("Show SelfHost key").buttons(MessageDialogButtons::OkCancel).blocking_show();
    if !confirmed {
        return Ok(None);
    }
    let mut cache = sessions().lock().await;
    let secret = unlock(&mut cache, &id, &link).await.map_err(display)?;
    Ok(secret.split_once('\n').map(|(_, key)| key.to_owned()))
}

#[tauri::command]
pub async fn selfhost_history(id: String, before: Option<u64>) -> Result<Vec<Commit>, String> {
    let mut cache = sessions().lock().await;
    let (_, remote) = connected(&mut cache, &id).await.map_err(display)?;
    remote.history(before).await.map_err(display)
}

#[tauri::command]
pub async fn selfhost_restore(
    app: tauri::AppHandle,
    id: String,
    revision: u64,
) -> Result<Option<String>, String> {
    let Some(parent) = crate::commands_dialog::dialog_open_folder(app.clone()).await else {
        return Ok(None);
    };
    let parent = dunce::canonicalize(&parent).map_err(|e| e.to_string())?;
    if !app.state::<crate::AppState>().scope.is_allowed(&parent)
        || crate::store::get_vaults()
            .iter()
            .any(|v| dunce::canonicalize(&v.path).is_ok_and(|p| parent.starts_with(p)))
    {
        return Err("Choose a recovery location outside your vaults and app data.".into());
    }
    let mut cache = sessions().lock().await;
    let (_, remote) = connected(&mut cache, &id).await.map_err(display)?;
    sync::restore(&remote, revision, &parent)
        .await
        .map(Some)
        .map_err(display)
}

pub(crate) async fn run(id: &str, path: &str) -> Result<(crate::sync_webdav::Outcome, u64)> {
    let mut cache = sessions().lock().await;
    let (vault, root) = local(id)?;
    let (mut link, remote) = connected(&mut cache, id).await?;
    ensure!(
        vault.path == path && root == link.path,
        "Vault folder changed. Reconnect SelfHost."
    );
    let mut hashes = hash_caches()
        .lock()
        .ok()
        .and_then(|mut all| all.remove(id))
        .unwrap_or_default();
    let result = sync::sync(&remote, Path::new(&root), link.pin.as_ref(), &mut hashes).await;
    if let Ok(mut all) = hash_caches().lock() {
        all.insert(id.to_owned(), hashes);
    }
    let (pin, outcome) = result?;
    let revision = pin.commit.revision;
    link.pin = Some(pin);
    save(id, &link)?;
    Ok((outcome, revision))
}

#[cfg(test)]
mod tests;
