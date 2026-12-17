// GitHub auth: token storage (OS keyring, falls back to encrypted-on-disk),
// validate, list repos, create repo, open token page.

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::fs;
use tauri_plugin_opener::OpenerExt;

use crate::paths;

// ============================================================
// Token storage — disk only.
//
// We deliberately do NOT use the OS keyring. The Linux secret-service
// implementations (gnome-keyring, kwallet) routinely pop a modal
// keyring-unlock dialog the first time a new app reads or writes — which
// fires for *every* git sync until unlocked. Disk-only matches Electron's
// safeStorage fallback path (base64 on disk) and never prompts.
// ============================================================

fn fallback_load() -> HashMap<String, String> {
    let path = paths::token_file();
    fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str::<HashMap<String, String>>(&s).ok())
        .unwrap_or_default()
}

/// One-time importer: legacy Electron tokens.enc had values either as Electron
/// safeStorage envelopes (unreadable from Rust) or as plain base64 (the JS
/// fallback). For each entry that's plain base64, re-store via keyring and mark
/// it migrated. Entries that look like safeStorage blobs are dropped — the user
/// will need to re-paste their token. We write a marker file so we only run
/// once per machine.
pub fn migrate_legacy_tokens() {
    let marker = paths::user_data_dir().join(".tokens-migrated");
    if marker.exists() {
        return;
    }
    let path = paths::token_file();
    if !path.exists() {
        let _ = fs::write(&marker, "");
        return;
    }
    let raw = match fs::read_to_string(&path) {
        Ok(s) => s,
        Err(_) => {
            let _ = fs::write(&marker, "");
            return;
        }
    };
    let map: HashMap<String, String> = match serde_json::from_str(&raw) {
        Ok(m) => m,
        Err(_) => {
            let _ = fs::write(&marker, "");
            return;
        }
    };

    let mut migrated = HashMap::new();
    let mut count = 0usize;
    for (vault_id, value) in map.iter() {
        // Plain base64 of an ASCII-printable token is recoverable. safeStorage
        // envelopes start with v10/v11 prefixes (Linux/Mac) or DPAPI bytes
        // (Windows) — those decode to non-ASCII and fail to parse as a token.
        if let Ok(decoded) = B64.decode(value.as_bytes()) {
            if let Ok(s) = String::from_utf8(decoded) {
                let looks_like_token = !s.is_empty()
                    && s.chars().all(|c| c.is_ascii_graphic())
                    && (s.starts_with("ghp_")
                        || s.starts_with("github_pat_")
                        || s.starts_with("gho_")
                        || s.starts_with("ghu_")
                        || s.starts_with("ghs_")
                        || s.len() >= 30);
                if looks_like_token {
                    save_token_internal(vault_id, &s);
                    count += 1;
                    continue;
                }
            }
        }
        // Couldn't migrate — keep the raw (unreadable) entry so we know one
        // existed but the user must re-paste.
        migrated.insert(vault_id.clone(), value.clone());
    }
    if count > 0 {
        log::info!("[auth] migrated {count} legacy token(s) to disk store");
    }
    let _ = fs::write(&marker, "");
}

fn fallback_save(map: &HashMap<String, String>) {
    let path = paths::token_file();
    if let Ok(s) = serde_json::to_string(map) {
        let _ = fs::write(path, s);
    }
}

/// Credentials for HTTPS git auth. `username` is the value sent before the
/// token: "oauth2" for GitHub/GitLab, your login for Gitea/Forgejo,
/// "x-token-auth" for Bitbucket. An empty username falls back to "oauth2".
#[derive(Clone)]
pub struct GitCredentials {
    pub username: String,
    pub token: String,
}

impl GitCredentials {
    /// The git settings that log in to `remote`, for git to read from its
    /// environment. See `git_auth_config`.
    pub fn git_config(&self, remote: &str) -> Vec<(String, String)> {
        git_auth_config(remote, &self.username, &self.token)
    }
}

pub fn save_credentials_internal(vault_id: &str, username: &str, token: &str) {
    let mut map = fallback_load();
    let envelope = serde_json::json!({ "u": username, "t": token }).to_string();
    map.insert(vault_id.into(), B64.encode(envelope));
    fallback_save(&map);
}

/// Back-compat helper for the token-only migration path (no username).
pub fn save_token_internal(vault_id: &str, token: &str) {
    save_credentials_internal(vault_id, "", token);
}

pub fn get_credentials(vault_id: &str) -> Option<GitCredentials> {
    let map = fallback_load();
    let raw = map.get(vault_id)?;
    if raw.is_empty() {
        return None;
    }
    let decoded = B64.decode(raw.as_bytes()).ok()?;
    let s = String::from_utf8(decoded).ok()?;
    if s.is_empty() {
        return None;
    }
    // New format: a JSON envelope { "u": username, "t": token }.
    if let Ok(v) = serde_json::from_str::<Value>(&s) {
        if let Some(t) = v.get("t").and_then(|x| x.as_str()) {
            if !t.is_empty() {
                let u = v.get("u").and_then(|x| x.as_str()).unwrap_or("").to_string();
                return Some(GitCredentials { username: u, token: t.to_string() });
            }
        }
    }
    // Legacy format: the whole string is a bare token (e.g. an old GitHub PAT).
    Some(GitCredentials { username: String::new(), token: s })
}

pub fn get_token(vault_id: &str) -> Option<String> {
    get_credentials(vault_id).map(|c| c.token)
}

pub fn remove_token(vault_id: &str) -> bool {
    let mut map = fallback_load();
    map.remove(vault_id);
    fallback_save(&map);
    true
}

// ============================================================
// IPC commands
// ============================================================

#[derive(Debug, Deserialize)]
pub struct SaveTokenInput {
    #[serde(rename = "vaultId")]
    pub vault_id: String,
    pub token: String,
    /// Auth username (optional). Defaults to "oauth2" when omitted/blank.
    #[serde(default)]
    pub username: Option<String>,
}

#[tauri::command]
pub async fn auth_save_token(args: SaveTokenInput) -> bool {
    save_credentials_internal(
        &args.vault_id,
        args.username.as_deref().unwrap_or(""),
        &args.token,
    );
    true
}

#[tauri::command]
pub async fn auth_has_token(vault_id: String) -> bool {
    get_token(&vault_id).is_some()
}

#[tauri::command]
pub async fn auth_remove_token(vault_id: String) -> bool {
    remove_token(&vault_id)
}

#[derive(Debug, Serialize)]
pub struct GitHubUser {
    pub valid: bool,
    pub username: Option<String>,
    pub name: Option<String>,
    pub avatar: Option<String>,
    pub error: Option<String>,
}

async fn gh_request(
    method: &str,
    url_path: &str,
    token: Option<&str>,
    body: Option<Value>,
) -> Result<Value, String> {
    let url = format!("https://api.github.com{}", url_path);
    let client = reqwest::Client::builder()
        .user_agent("Noteriv")
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;

    let mut req = match method {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        "PATCH" => client.patch(&url),
        "DELETE" => client.delete(&url),
        _ => return Err(format!("unsupported method {method}")),
    };
    req = req.header("Accept", "application/vnd.github+json");
    if let Some(t) = token {
        req = req.header("Authorization", format!("Bearer {t}"));
    }
    if let Some(b) = body {
        req = req.json(&b);
    }

    let resp = req.send().await.map_err(|e| e.to_string())?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();

    if status.is_client_error() || status.is_server_error() {
        let msg = serde_json::from_str::<Map<String, Value>>(&text)
            .ok()
            .and_then(|m| m.get("message").and_then(|v| v.as_str().map(String::from)))
            .unwrap_or_else(|| format!("HTTP {}", status.as_u16()));
        return Err(msg);
    }

    Ok(serde_json::from_str(&text).unwrap_or(Value::Null))
}

#[tauri::command]
pub async fn auth_validate_token(token: String) -> GitHubUser {
    match gh_request("GET", "/user", Some(&token), None).await {
        Ok(v) => GitHubUser {
            valid: true,
            username: v.get("login").and_then(|s| s.as_str()).map(String::from),
            name: v
                .get("name")
                .and_then(|s| s.as_str())
                .or_else(|| v.get("login").and_then(|s| s.as_str()))
                .map(String::from),
            avatar: v.get("avatar_url").and_then(|s| s.as_str()).map(String::from),
            error: None,
        },
        Err(e) => GitHubUser {
            valid: false,
            username: None,
            name: None,
            avatar: None,
            error: Some(e),
        },
    }
}

#[derive(Debug, Deserialize)]
pub struct ListReposInput {
    pub token: String,
    #[serde(default)]
    pub page: Option<u32>,
}

#[derive(Debug, Serialize)]
pub struct GitHubRepo {
    pub name: String,
    #[serde(rename = "fullName")]
    pub full_name: String,
    pub private: bool,
    #[serde(rename = "cloneUrl")]
    pub clone_url: String,
    #[serde(rename = "sshUrl")]
    pub ssh_url: String,
    pub description: Option<String>,
    #[serde(rename = "updatedAt")]
    pub updated_at: Option<String>,
}

#[tauri::command]
pub async fn auth_list_repos(args: ListReposInput) -> Result<Vec<GitHubRepo>, String> {
    let page = args.page.unwrap_or(1);
    let path = format!(
        "/user/repos?sort=updated&per_page=30&page={page}&affiliation=owner,collaborator"
    );
    let v = gh_request("GET", &path, Some(&args.token), None).await?;
    let arr = v.as_array().cloned().unwrap_or_default();
    Ok(arr
        .into_iter()
        .map(|r| GitHubRepo {
            name: str_field(&r, "name"),
            full_name: str_field(&r, "full_name"),
            private: r.get("private").and_then(|b| b.as_bool()).unwrap_or(false),
            clone_url: str_field(&r, "clone_url"),
            ssh_url: str_field(&r, "ssh_url"),
            description: r.get("description").and_then(|s| s.as_str()).map(String::from),
            updated_at: r.get("updated_at").and_then(|s| s.as_str()).map(String::from),
        })
        .collect())
}

fn str_field(v: &Value, k: &str) -> String {
    v.get(k)
        .and_then(|s| s.as_str())
        .map(String::from)
        .unwrap_or_default()
}

#[derive(Debug, Deserialize)]
pub struct CreateRepoInput {
    pub token: String,
    pub name: String,
    #[serde(rename = "isPrivate", default)]
    pub is_private: Option<bool>,
    #[serde(default)]
    pub description: Option<String>,
}

#[tauri::command]
pub async fn auth_create_repo(args: CreateRepoInput) -> Result<GitHubRepo, String> {
    let body = serde_json::json!({
        "name": args.name,
        "private": args.is_private.unwrap_or(true),
        "description": args.description.unwrap_or_else(|| "Notes vault managed by Noteriv".into()),
        "auto_init": true,
    });
    let v = gh_request("POST", "/user/repos", Some(&args.token), Some(body)).await?;
    Ok(GitHubRepo {
        name: str_field(&v, "name"),
        full_name: str_field(&v, "full_name"),
        private: v.get("private").and_then(|b| b.as_bool()).unwrap_or(false),
        clone_url: str_field(&v, "clone_url"),
        ssh_url: str_field(&v, "ssh_url"),
        description: v.get("description").and_then(|s| s.as_str()).map(String::from),
        updated_at: v.get("updated_at").and_then(|s| s.as_str()).map(String::from),
    })
}

#[tauri::command]
pub async fn auth_open_token_page(app: tauri::AppHandle) -> bool {
    let _ = app.opener().open_url(
        "https://github.com/settings/tokens/new?scopes=repo&description=Noteriv",
        None::<&str>,
    );
    true
}

#[tauri::command]
pub async fn auth_get_user(vault_id: String) -> Option<GitHubUser> {
    let token = get_token(&vault_id)?;
    let user = auth_validate_token(token).await;
    if user.valid {
        Some(user)
    } else {
        None
    }
}

/// Convert a git SSH URL to its HTTPS equivalent.
///   git@github.com:user/repo.git      -> https://github.com/user/repo.git
///   ssh://git@github.com/user/repo.git -> https://github.com/user/repo.git
fn ssh_to_https(remote: &str) -> Option<String> {
    if let Some(rest) = remote.strip_prefix("git@") {
        if let Some(idx) = rest.find(':') {
            let host = &rest[..idx];
            let path = &rest[idx + 1..];
            return Some(format!("https://{host}/{path}"));
        }
    }
    if let Some(rest) = remote.strip_prefix("ssh://git@") {
        return Some(format!("https://{rest}"));
    }
    None
}

/// The start of an SSH address, the way `url.<base>.insteadOf` matches it:
/// `git@host:` or `ssh://git@host/`.
fn ssh_prefix(remote: &str) -> Option<String> {
    if let Some(rest) = remote.strip_prefix("git@") {
        let host = &rest[..rest.find(':')?];
        return Some(format!("git@{host}:"));
    }
    if let Some(rest) = remote.strip_prefix("ssh://git@") {
        let host = &rest[..rest.find('/')?];
        return Some(format!("ssh://git@{host}/"));
    }
    None
}

/// The git settings that log in to an HTTPS remote with a token, as
/// `(key, value)` pairs.
///
/// Up to 3.4.0 the token went into the address git was called with
/// (`https://oauth2:TOKEN@host/...`). Git writes a pull's arguments into the
/// vault's reflog, so the token was kept in `.git/logs` in plain text, and
/// while git ran any program could read it from the process list. A remote
/// named by its address also never moved `origin/<branch>`.
///
/// Now git adds a Basic `Authorization` header itself, for this host only,
/// and the setting reaches it through its environment (`GIT_CONFIG_COUNT`),
/// which other users' programs cannot read.
///
/// The username defaults to "oauth2" (GitHub and GitLab); Gitea and Forgejo
/// want the login, Bitbucket "x-token-auth". A token cannot log in over SSH,
/// so an SSH remote is reached over HTTPS while a token is saved, as before.
/// Plain `http://` gets nothing: the token is not sent unencrypted.
pub fn git_auth_config(remote_url: &str, username: &str, token: &str) -> Vec<(String, String)> {
    if token.is_empty() {
        return Vec::new();
    }
    let https = ssh_to_https(remote_url).unwrap_or_else(|| remote_url.to_string());
    let Ok(url) = url::Url::parse(&https) else {
        return Vec::new();
    };
    let Some(host) = url.host_str() else {
        return Vec::new();
    };
    if url.scheme() != "https" {
        return Vec::new();
    }
    let base = match url.port() {
        Some(port) => format!("https://{host}:{port}/"),
        None => format!("https://{host}/"),
    };
    let user = if username.is_empty() { "oauth2" } else { username };
    let basic = B64.encode(format!("{user}:{token}"));
    let mut config = vec![(
        format!("http.{base}.extraHeader"),
        format!("Authorization: Basic {basic}"),
    )];
    if let Some(prefix) = ssh_prefix(remote_url) {
        config.push((format!("url.{base}.insteadOf"), prefix));
    }
    config
}

pub fn credentials_for_vault(vault_id: Option<&str>) -> Option<GitCredentials> {
    vault_id.and_then(get_credentials)
}

#[cfg(test)]
mod tests {
    use super::git_auth_config;
    use base64::{engine::general_purpose::STANDARD as B64, Engine as _};

    fn header(login: &str) -> String {
        format!("Authorization: Basic {}", B64.encode(login))
    }

    fn pair(key: &str, value: &str) -> (String, String) {
        (key.to_string(), value.to_string())
    }

    #[test]
    fn empty_token_sets_nothing() {
        assert!(git_auth_config("https://github.com/u/r.git", "", "").is_empty());
    }

    #[test]
    fn blank_username_defaults_to_oauth2() {
        // Works for GitHub and GitLab.
        assert_eq!(
            git_auth_config("https://gitlab.com/u/r.git", "", "glpat-xyz"),
            [pair("http.https://gitlab.com/.extraHeader", &header("oauth2:glpat-xyz"))]
        );
    }

    #[test]
    fn explicit_username_is_used() {
        // Gitea/Forgejo want <login>:<token>.
        assert_eq!(
            git_auth_config("https://forgejo.example.com/u/r.git", "alice", "tok"),
            [pair("http.https://forgejo.example.com/.extraHeader", &header("alice:tok"))]
        );
    }

    #[test]
    fn bitbucket_token_username() {
        assert_eq!(
            git_auth_config("https://bitbucket.org/u/r.git", "x-token-auth", "tok"),
            [pair("http.https://bitbucket.org/.extraHeader", &header("x-token-auth:tok"))]
        );
    }

    #[test]
    fn ssh_remote_is_reached_over_https_when_a_token_is_saved() {
        assert_eq!(
            git_auth_config("git@gitlab.com:u/r.git", "", "tok"),
            [
                pair("http.https://gitlab.com/.extraHeader", &header("oauth2:tok")),
                pair("url.https://gitlab.com/.insteadOf", "git@gitlab.com:"),
            ]
        );
        assert_eq!(
            git_auth_config("ssh://git@gitlab.com/u/r.git", "", "tok"),
            [
                pair("http.https://gitlab.com/.extraHeader", &header("oauth2:tok")),
                pair("url.https://gitlab.com/.insteadOf", "ssh://git@gitlab.com/"),
            ]
        );
    }

    #[test]
    fn self_hosted_host_and_port_preserved() {
        assert_eq!(
            git_auth_config("https://git.mycorp.internal:8443/team/notes.git", "ci", "tok"),
            [pair("http.https://git.mycorp.internal:8443/.extraHeader", &header("ci:tok"))]
        );
    }

    #[test]
    fn plain_http_gets_no_token() {
        assert!(git_auth_config("http://git.lan/team/notes.git", "ci", "tok").is_empty());
    }

    #[test]
    fn the_token_is_never_in_a_key() {
        for (key, _) in git_auth_config("git@github.com:u/r.git", "u", "ghp_SECRET") {
            assert!(!key.contains("SECRET"), "{key}");
        }
    }
}
