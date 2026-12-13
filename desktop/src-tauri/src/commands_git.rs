// Shells out to the `git` binary. Mirrors desktop/main/sync/git.js exactly.

use crate::auth::credentials_for_vault;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

#[derive(Debug, Serialize, Default)]
pub struct GitStatus {
    #[serde(rename = "isRepo")]
    pub is_repo: bool,
    pub changes: usize,
    pub branch: Option<String>,
    pub remote: Option<String>,
    pub ahead: usize,
    pub behind: usize,
}

#[derive(Debug, Serialize)]
pub struct GitLogEntry {
    pub hash: String,
    pub author: String,
    pub date: String,
    pub message: String,
}

struct GitRunResult {
    stdout: String,
    success: bool,
    stderr: String,
}

/// Run `git <args>` in `cwd`. If `token` is given, uses GIT_ASKPASS so push/pull/clone
/// can authenticate over HTTPS without leaking the token to the URL or process tree.
fn run_git(args: &[&str], cwd: &Path, token: Option<&str>) -> GitRunResult {
    let mut cmd = Command::new("git");

    // The release build on Windows has no console, and Windows opens a new
    // console window for every console program such an app starts, so each git
    // call flashed a terminal. With this flag git gets a console that has no
    // window, and the ssh or askpass it starts in turn share it.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    // Disable every credential helper (libsecret, manager, store, gnome-keyring,
    // etc.) and any custom askpass for THIS invocation. We pass auth via
    // GIT_ASKPASS + URL when we have a token; if we don't, git must fail fast
    // instead of popping the system credential helper's GUI prompt.
    cmd.args(&["-c", "credential.helper="]);
    cmd.args(&["-c", "core.askPass="]);
    cmd.args(&["-c", "credential.modalPrompt=false"]);
    cmd.args(args).current_dir(cwd);

    let mut env_overrides: Vec<(String, String)> = Vec::new();
    let mut askpass_to_clean: Option<PathBuf> = None;

    // Disable interactive SSH/terminal prompts. Also blank SSH_ASKPASS so any
    // SSH-based fallback can't pop ssh-askpass either.
    cmd.env(
        "GIT_SSH_COMMAND",
        "ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new",
    );
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    cmd.env("SSH_ASKPASS", "");
    cmd.env("DISPLAY", std::env::var("DISPLAY").unwrap_or_default());
    // Some GNOME setups inject `seahorse` as the default SSH askpass; clear it.
    cmd.env_remove("SSH_ASKPASS_REQUIRE");

    if let Some(t) = token {
        let pid = std::process::id();
        let tmp = env::temp_dir();
        let is_win = cfg!(target_os = "windows");
        let askpass = if is_win {
            tmp.join(format!("noteriv-askpass-{pid}.bat"))
        } else {
            tmp.join(format!("noteriv-askpass-{pid}.sh"))
        };

        let body = if is_win {
            format!("@echo {t}\r\n")
        } else {
            format!("#!/bin/sh\necho \"{t}\"\n")
        };
        if fs::write(&askpass, body).is_ok() {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&askpass, fs::Permissions::from_mode(0o700));
            }
            env_overrides.push(("GIT_ASKPASS".into(), askpass.to_string_lossy().into_owned()));
            env_overrides.push(("GIT_TERMINAL_PROMPT".into(), "0".into()));
            askpass_to_clean = Some(askpass);
        }
    }

    for (k, v) in &env_overrides {
        cmd.env(k, v);
    }

    let timeout = if token.is_some() {
        Duration::from_secs(60)
    } else {
        Duration::from_secs(30)
    };

    let result = run_with_timeout(cmd, timeout);

    if let Some(p) = askpass_to_clean {
        let _ = fs::remove_file(p);
    }

    result
}

fn run_with_timeout(mut cmd: Command, timeout: Duration) -> GitRunResult {
    use std::process::Stdio;
    use wait_timeout::ChildExt;

    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            return GitRunResult {
                stdout: String::new(),
                stderr: e.to_string(),
                success: false,
            }
        }
    };

    // Both pipes are read while git runs. A pipe holds only so much (64 KB on
    // Linux), and with nobody reading it git stops when it is full and never
    // exits: a commit of a few thousand new notes, a status with that many
    // changes or an old version of a long note ended in a timeout.
    let stdout = read_in_background(child.stdout.take());
    let stderr = read_in_background(child.stderr.take());

    let status = match child.wait_timeout(timeout) {
        Ok(Some(s)) => s,
        Ok(None) => {
            // Timed out — kill it. The readers end when the pipes close.
            let _ = child.kill();
            let _ = child.wait();
            return GitRunResult {
                stdout: String::new(),
                stderr: format!("git command timed out after {}s", timeout.as_secs()),
                success: false,
            };
        }
        Err(e) => {
            let _ = child.kill();
            let _ = child.wait();
            return GitRunResult {
                stdout: String::new(),
                stderr: e.to_string(),
                success: false,
            };
        }
    };

    let stdout = stdout.join().unwrap_or_default();
    let stderr = stderr.join().unwrap_or_default();

    GitRunResult {
        stdout: stdout.trim().to_string(),
        stderr: stderr.trim().to_string(),
        success: status.success(),
    }
}

/// Read a pipe to its end on a thread of its own.
fn read_in_background<R>(pipe: Option<R>) -> std::thread::JoinHandle<String>
where
    R: std::io::Read + Send + 'static,
{
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        if let Some(mut pipe) = pipe {
            let _ = pipe.read_to_end(&mut bytes);
        }
        String::from_utf8_lossy(&bytes).into_owned()
    })
}

/// Mask the user-info part of every URL in `text`. Git echoes remote URLs in
/// its errors ("unable to access 'https://user:token@host/...'"), and the sync
/// commands pass an authenticated URL, so raw stderr must not reach the UI.
fn redact_credentials(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(i) = rest.find("://") {
        let (head, tail) = rest.split_at(i + 3);
        out.push_str(head);
        let end = tail
            .find(|c: char| c == '/' || c.is_whitespace() || c == '\'' || c == '"')
            .unwrap_or(tail.len());
        match tail[..end].rfind('@') {
            Some(at) => {
                out.push_str("***@");
                rest = &tail[at + 1..];
            }
            None => rest = tail,
        }
    }
    out.push_str(rest);
    out
}

/// A failed git invocation's message, safe to show to the user.
fn git_error(r: &GitRunResult) -> String {
    if r.stderr.is_empty() {
        "git command failed".into()
    } else {
        redact_credentials(&r.stderr)
    }
}

/// True when a pull failed only because the branch doesn't exist on the
/// remote yet — the normal state of a freshly created, empty repository.
fn remote_branch_missing(r: &GitRunResult) -> bool {
    r.stderr.contains("couldn't find remote ref")
}

/// Older versions pushed with `-u <authenticated URL>`, which saved that URL
/// (token included) as the branch's upstream in .git/config. Point the branch
/// back at the `origin` remote so the token no longer sits there in plain text.
fn repair_upstream(p: &Path, branch: &str) {
    let key = format!("branch.{branch}.remote");
    let r = run_git(&["config", "--get", &key], p, None);
    if r.success && r.stdout.contains("://") {
        let _ = run_git(&["config", &key, "origin"], p, None);
    }
}

fn ok_or_err(r: GitRunResult) -> Result<String, String> {
    if r.success {
        Ok(r.stdout)
    } else {
        Err(if r.stderr.is_empty() {
            "git command failed".into()
        } else {
            r.stderr
        })
    }
}

/// True if a rebase (interactive or `am`-style) is currently in progress in `dir`.
/// A half-finished rebase leaves HEAD detached; committing on top of it is how
/// auto-sync used to silently wedge a repo (local "Sync" commits pile up forever
/// while every push fails), so sync must detect and recover from it.
fn rebase_in_progress(dir: &Path) -> bool {
    let git_dir = git_dir(dir);
    git_dir.join("rebase-merge").exists() || git_dir.join("rebase-apply").exists()
}

fn git_dir(dir: &Path) -> PathBuf {
    let r = run_git(&["rev-parse", "--git-dir"], dir, None);
    if r.success && !r.stdout.is_empty() {
        dir.join(r.stdout)
    } else {
        dir.join(".git")
    }
}

/// True while a merge, cherry-pick or revert that somebody started by hand is
/// unfinished. Its conflicts are theirs to settle.
fn merge_in_progress(dir: &Path) -> bool {
    let git_dir = git_dir(dir);
    ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"]
        .iter()
        .any(|name| git_dir.join(name).exists())
}

/// The files git still lists as being in a conflict.
fn unmerged_paths(dir: &Path) -> Vec<String> {
    let r = run_git(&["diff", "--name-only", "--diff-filter=U", "-z"], dir, None);
    if !r.success {
        return Vec::new();
    }
    r.stdout
        .split('\0')
        .filter(|path| !path.is_empty())
        .map(str::to_string)
        .collect()
}

/// Up to 3.0.7 a pull could apply an old stash that was never its own (see
/// `stash_local_changes`). When that stash no longer fitted, git listed the
/// file as in conflict and kept it listed, although no merge was running, and
/// from then on every pull and every sync was refused: "Pulling is not
/// possible because you have unmerged files".
///
/// Such a vault is taken as it is on disk: the files are what the person has
/// been reading and writing since. The other side of the old conflict stays
/// where it was, in the stash and in the history.
fn settle_leftover_conflict(dir: &Path) {
    if merge_in_progress(dir) || rebase_in_progress(dir) {
        return;
    }
    let paths = unmerged_paths(dir);
    if paths.is_empty() {
        return;
    }
    let mut args = vec!["add", "--"];
    args.extend(paths.iter().map(String::as_str));
    let _ = run_git(&args, dir, None);
}

/// The stash on top of the list, or nothing when the list is empty.
fn top_stash(dir: &Path) -> Option<String> {
    let r = run_git(&["rev-parse", "--quiet", "--verify", "refs/stash"], dir, None);
    (r.success && !r.stdout.is_empty()).then_some(r.stdout)
}

/// Sets uncommitted changes aside so that a pull can run. Returns the stash
/// only when this call made one.
///
/// Git makes none when the only change is a new file it does not track yet,
/// which is what a new note is. Popping after that takes whatever older stash
/// is on the list, one this run never made, and puts changes from months ago
/// over the notes of today.
fn stash_local_changes(dir: &Path, label: &str) -> Result<Option<String>, String> {
    // A vault that was only just made has no commit to stash against, and git
    // refuses ("You do not have the initial commit yet"). Its first sync has
    // nothing to pull over either.
    if !run_git(&["rev-parse", "--quiet", "--verify", "HEAD"], dir, None).success {
        return Ok(None);
    }
    let before = top_stash(dir);
    let push = run_git(&["stash", "push", "-m", label], dir, None);
    if !push.success {
        return Err(git_error(&push));
    }
    let after = top_stash(dir);
    Ok(if after != before { after } else { None })
}

/// Puts back what `stash_local_changes` set aside.
fn restore_local_changes(dir: &Path, stash: &str) -> Result<(), String> {
    // Only ever our own: if something else put a stash on top meanwhile, a
    // plain pop would take that one.
    if top_stash(dir).as_deref() != Some(stash) {
        return Err(not_restored());
    }
    if run_git(&["stash", "pop"], dir, None).success {
        return Ok(());
    }
    // A change that no longer fits is written into the file with git's
    // conflict markers, so it is in the vault, and git keeps the stash too.
    if !unmerged_paths(dir).is_empty() {
        return Ok(());
    }
    // Otherwise nothing was applied: the changes exist only in the stash.
    // Committing now would record the vault without them.
    Err(not_restored())
}

fn not_restored() -> String {
    "your changes from before the pull could not be put back into the vault. \
     They are safe in git's stash: run \"git stash list\" in the vault's folder."
        .into()
}

/// True when HEAD is attached to a branch (not detached / mid-rebase).
fn on_branch(dir: &Path) -> bool {
    run_git(&["symbolic-ref", "--quiet", "HEAD"], dir, None).success
}

fn current_branch(dir: &Path) -> String {
    let r = run_git(&["branch", "--show-current"], dir, None);
    if r.success && !r.stdout.is_empty() {
        return r.stdout;
    }
    let r = run_git(&["symbolic-ref", "--short", "HEAD"], dir, None);
    if r.success && !r.stdout.is_empty() {
        return r.stdout;
    }
    let r = run_git(&["remote", "show", "origin"], dir, None);
    if r.success {
        for line in r.stdout.lines() {
            if let Some(rest) = line.trim().strip_prefix("HEAD branch:") {
                return rest.trim().to_string();
            }
        }
    }
    "main".into()
}

#[tauri::command]
pub async fn git_is_installed() -> bool {
    run_git(&["--version"], &env::current_dir().unwrap_or(PathBuf::from(".")), None).success
}

#[tauri::command]
pub async fn git_is_repo(dir: String) -> bool {
    run_git(&["rev-parse", "--is-inside-work-tree"], Path::new(&dir), None).success
}

#[tauri::command]
pub async fn git_init(dir: String) -> Result<bool, String> {
    let p = Path::new(&dir);
    let already = run_git(&["rev-parse", "--is-inside-work-tree"], p, None).success;
    if !already {
        let r = run_git(&["init"], p, None);
        if !r.success {
            return Err(r.stderr);
        }
    }
    let gi = p.join(".gitignore");
    if !gi.exists() {
        let _ = fs::write(&gi, ".DS_Store\nThumbs.db\n.trash/\n*.tmp\n");
    }
    Ok(true)
}

#[derive(Debug, Deserialize)]
pub struct SetRemoteInput {
    pub dir: String,
    pub url: String,
}

#[tauri::command]
pub async fn git_set_remote(args: SetRemoteInput) -> Result<bool, String> {
    let p = Path::new(&args.dir);
    let url = args.url.trim().trim_end_matches('/');
    let existing = run_git(&["remote", "get-url", "origin"], p, None);
    if url.is_empty() {
        // Clearing the remote in settings has to remove it from the repo too,
        // or `git status` keeps reporting one and sync keeps trying to use it.
        if existing.success {
            ok_or_err(run_git(&["remote", "remove", "origin"], p, None))?;
        }
    } else if existing.success {
        if existing.stdout != url {
            ok_or_err(run_git(&["remote", "set-url", "origin", url], p, None))?;
        }
    } else {
        ok_or_err(run_git(&["remote", "add", "origin", url], p, None))?;
    }
    Ok(true)
}

#[tauri::command]
pub async fn git_status(dir: String) -> GitStatus {
    let p = Path::new(&dir);
    let is_repo = run_git(&["rev-parse", "--is-inside-work-tree"], p, None).success;
    if !is_repo {
        return GitStatus::default();
    }
    let branch = current_branch(p);
    let remote_r = run_git(&["remote", "get-url", "origin"], p, None);
    let remote = if remote_r.success {
        Some(remote_r.stdout.clone())
    } else {
        None
    };
    let status_out = run_git(&["status", "--porcelain"], p, None);
    let changes = if status_out.success && !status_out.stdout.is_empty() {
        status_out.stdout.lines().filter(|l| !l.is_empty()).count()
    } else {
        0
    };
    let mut ahead = 0usize;
    let mut behind = 0usize;
    if remote.is_some() {
        let a = run_git(
            &["rev-list", "--count", &format!("origin/{branch}..HEAD")],
            p,
            None,
        );
        if a.success {
            ahead = a.stdout.parse().unwrap_or(0);
        }
        let b = run_git(
            &["rev-list", "--count", &format!("HEAD..origin/{branch}")],
            p,
            None,
        );
        if b.success {
            behind = b.stdout.parse().unwrap_or(0);
        }
    }
    GitStatus {
        is_repo: true,
        changes,
        branch: Some(branch),
        remote,
        ahead,
        behind,
    }
}

#[derive(Debug, Deserialize)]
pub struct GitSyncInput {
    pub dir: String,
    #[serde(default)]
    pub message: Option<String>,
    #[serde(rename = "vaultId", default)]
    pub vault_id: Option<String>,
}

#[tauri::command]
pub async fn git_sync(args: GitSyncInput) -> Result<bool, String> {
    let _guard = crate::commands_fs::lock_file_mutations();
    let p = Path::new(&args.dir);
    let creds = credentials_for_vault(args.vault_id.as_deref());
    let token_ref = creds.as_ref().map(|c| c.token.as_str());

    let msg = args.message.unwrap_or_else(|| {
        format!("Sync notes {}", Utc::now().format("%Y-%m-%d"))
    });

    let branch = current_branch(p);
    repair_upstream(p, &branch);
    let remote_r = run_git(&["remote", "get-url", "origin"], p, None);
    let remote = if remote_r.success {
        Some(remote_r.stdout.clone())
    } else {
        None
    };

    // Recover from a rebase a previous sync (or a crash) left half-finished.
    // Without this, the add/commit below would stack commits onto a detached
    // HEAD and the repo would silently stop syncing. Abort so we resume clean.
    if rebase_in_progress(p) {
        let _ = run_git(&["rebase", "--abort"], p, None);
    }
    settle_leftover_conflict(p);

    if let Some(r) = remote.as_deref() {
        let pull_url = match &creds {
            Some(c) => c.auth_url(r),
            None => "origin".into(),
        };
        let has_changes = run_git(&["status", "--porcelain"], p, None);
        let stash = if has_changes.success && !has_changes.stdout.is_empty() {
            stash_local_changes(p, "noteriv-sync-stash").map_err(|e| {
                format!("Sync failed: local changes could not be set aside for the pull. {e}")
            })?
        } else {
            None
        };
        let pull = run_git(&["pull", "--rebase", &pull_url, &branch], p, token_ref);
        // A conflicting rebase stops mid-way and leaves HEAD detached. Don't
        // commit on top of it: abort, restore the stash, and surface the
        // conflict so the user knows sync needs manual attention.
        if !pull.success && rebase_in_progress(p) {
            let _ = run_git(&["rebase", "--abort"], p, None);
            if let Some(stash) = stash.as_deref() {
                let _ = restore_local_changes(p, stash);
            }
            return Err(format!(
                "Sync paused: remote changes conflict with local edits and need manual resolution. {}",
                git_error(&pull)
            ));
        }
        if let Some(stash) = stash.as_deref() {
            restore_local_changes(p, stash).map_err(|e| format!("Sync paused: {e}"))?;
        }
        // Authentication, network and "repository not found" failures used to
        // be dropped here, so a misconfigured remote looked like a successful
        // sync. An empty remote has no branch to pull yet; that one is fine.
        if !pull.success && !remote_branch_missing(&pull) {
            return Err(format!("Sync failed while pulling: {}", git_error(&pull)));
        }
    }

    // Never commit/push from a detached HEAD: current_branch() guesses a branch
    // name when detached, so an unguarded push would target the wrong ref and
    // silently no-op while local commits accumulate. Bail and surface it.
    if !on_branch(p) {
        return Err(
            "Sync paused: repository is in a detached HEAD state and needs manual attention.".into(),
        );
    }

    ok_or_err(run_git(&["add", "-A"], p, None))?;
    let st = run_git(&["status", "--porcelain"], p, None);
    if st.success && !st.stdout.is_empty() {
        ok_or_err(run_git(&["commit", "-m", &msg], p, None))?;
    }
    if let Some(r) = remote.as_deref() {
        let push_url = match &creds {
            Some(c) => c.auth_url(r),
            None => "origin".into(),
        };
        // No `-u`: with an authenticated URL it would store the token in
        // .git/config as the branch's upstream.
        let push = run_git(&["push", &push_url, &branch], p, token_ref);
        if !push.success {
            return Err(format!("Sync failed while pushing: {}", git_error(&push)));
        }
    }
    Ok(true)
}

#[derive(Debug, Deserialize)]
pub struct GitDirVaultInput {
    pub dir: String,
    #[serde(rename = "vaultId", default)]
    pub vault_id: Option<String>,
}

#[tauri::command]
pub async fn git_pull(args: GitDirVaultInput) -> Result<bool, String> {
    let _guard = crate::commands_fs::lock_file_mutations();
    let p = Path::new(&args.dir);
    let creds = credentials_for_vault(args.vault_id.as_deref());
    let branch = current_branch(p);
    repair_upstream(p, &branch);
    settle_leftover_conflict(p);
    let has_changes = run_git(&["status", "--porcelain"], p, None);
    let stash = if has_changes.success && !has_changes.stdout.is_empty() {
        stash_local_changes(p, "noteriv-pull-stash")?
    } else {
        None
    };
    let result = if let Some(c) = creds.as_ref() {
        let remote = match run_git(&["remote", "get-url", "origin"], p, None) {
            r if r.success => r.stdout,
            r => {
                // Nothing was pulled, so the changes go straight back.
                if let Some(stash) = stash.as_deref() {
                    let _ = restore_local_changes(p, stash);
                }
                return Err(git_error(&r));
            }
        };
        let auth = c.auth_url(&remote);
        run_git(&["pull", &auth, &branch, "--rebase"], p, Some(&c.token))
    } else {
        run_git(&["pull", "origin", &branch, "--rebase"], p, None)
    };
    // A rebase that stopped on a conflict is undone first, as in `git_sync`:
    // the changes that were set aside only fit on the commit they came from.
    if !result.success && rebase_in_progress(p) {
        let _ = run_git(&["rebase", "--abort"], p, None);
    }
    let restored = match stash.as_deref() {
        Some(stash) => restore_local_changes(p, stash),
        None => Ok(()),
    };
    if !result.success && !remote_branch_missing(&result) {
        return Err(git_error(&result));
    }
    restored.map_err(|e| format!("Pull paused: {e}"))?;
    // Where a change did not fit on what was pulled, the file now holds both
    // versions between git's conflict markers. Do not leave it listed as in
    // conflict as well: that is the state no later pull gets past.
    settle_leftover_conflict(p);
    Ok(true)
}

#[tauri::command]
pub async fn git_fetch(args: GitDirVaultInput) -> Result<bool, String> {
    let p = Path::new(&args.dir);
    let creds = credentials_for_vault(args.vault_id.as_deref());
    let res = if let Some(c) = creds.as_ref() {
        let remote = ok_or_err(run_git(&["remote", "get-url", "origin"], p, None))?;
        let auth = c.auth_url(&remote);
        run_git(&["fetch", &auth], p, Some(&c.token))
    } else {
        run_git(&["fetch", "origin"], p, None)
    };
    if !res.success {
        return Err(git_error(&res));
    }
    Ok(true)
}

#[derive(Debug, Deserialize)]
pub struct GitLogInput {
    pub dir: String,
    #[serde(default)]
    pub count: Option<u32>,
}

#[tauri::command]
pub async fn git_log(args: GitLogInput) -> Vec<GitLogEntry> {
    let p = Path::new(&args.dir);
    let count = args.count.unwrap_or(20);
    let r = run_git(
        &[
            "log",
            &format!("--max-count={count}"),
            "--pretty=format:%H||%an||%ar||%s",
        ],
        p,
        None,
    );
    if !r.success || r.stdout.is_empty() {
        return Vec::new();
    }
    r.stdout
        .lines()
        .filter_map(|line| {
            let parts: Vec<&str> = line.splitn(4, "||").collect();
            if parts.len() == 4 {
                Some(GitLogEntry {
                    hash: parts[0].into(),
                    author: parts[1].into(),
                    date: parts[2].into(),
                    message: parts[3].into(),
                })
            } else {
                None
            }
        })
        .collect()
}

#[derive(Debug, Deserialize)]
pub struct GitCloneInput {
    pub url: String,
    pub dir: String,
    #[serde(rename = "vaultId", default)]
    pub vault_id: Option<String>,
}

#[tauri::command]
pub async fn git_clone(args: GitCloneInput) -> Result<bool, String> {
    let target = PathBuf::from(&args.dir);
    let parent = target
        .parent()
        .ok_or_else(|| "invalid clone target".to_string())?;
    let folder_name = target
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .ok_or_else(|| "invalid clone target name".to_string())?;
    let _ = fs::create_dir_all(parent);

    let creds = credentials_for_vault(args.vault_id.as_deref());
    if let Some(c) = creds.as_ref() {
        let auth = c.auth_url(&args.url);
        ok_or_err(run_git(&["clone", &auth, &folder_name], parent, Some(&c.token)))?;
        ok_or_err(run_git(
            &["remote", "set-url", "origin", &args.url],
            &target,
            None,
        ))?;
    } else {
        ok_or_err(run_git(&["clone", &args.url, &folder_name], parent, None))?;
    }
    Ok(true)
}

#[derive(Debug, Deserialize)]
pub struct GitFileLogInput {
    pub dir: String,
    #[serde(rename = "filePath")]
    pub file_path: String,
}

fn relative_unix(dir: &Path, file: &Path) -> String {
    pathdiff(dir, file).replace('\\', "/")
}

fn pathdiff(base: &Path, target: &Path) -> String {
    // Best-effort relative path; falls back to the absolute target.
    let a = dunce::canonicalize(base).unwrap_or_else(|_| base.to_path_buf());
    let b = dunce::canonicalize(target).unwrap_or_else(|_| target.to_path_buf());
    let stripped = b.strip_prefix(&a).ok();
    match stripped {
        Some(p) => p.to_string_lossy().into_owned(),
        None => target.to_string_lossy().into_owned(),
    }
}

#[tauri::command]
pub async fn git_file_log(args: GitFileLogInput) -> Vec<GitLogEntry> {
    let p = Path::new(&args.dir);
    let rel = relative_unix(Path::new(&args.dir), Path::new(&args.file_path));
    let r = run_git(
        &[
            "log",
            "--follow",
            "--pretty=format:%H|%an|%ad|%s",
            "--",
            &rel,
        ],
        p,
        None,
    );
    if !r.success || r.stdout.is_empty() {
        return Vec::new();
    }
    r.stdout
        .lines()
        .filter_map(|line| {
            let parts: Vec<&str> = line.splitn(4, '|').collect();
            if parts.len() == 4 {
                Some(GitLogEntry {
                    hash: parts[0].into(),
                    author: parts[1].into(),
                    date: parts[2].into(),
                    message: parts[3].into(),
                })
            } else {
                None
            }
        })
        .collect()
}

#[derive(Debug, Deserialize)]
pub struct GitShowFileInput {
    pub dir: String,
    #[serde(rename = "filePath")]
    pub file_path: String,
    pub hash: String,
}

#[tauri::command]
pub async fn git_show_file(args: GitShowFileInput) -> Option<String> {
    let p = Path::new(&args.dir);
    let rel = relative_unix(Path::new(&args.dir), Path::new(&args.file_path));
    let r = run_git(&["show", &format!("{}:{}", args.hash, rel)], p, None);
    if r.success {
        Some(r.stdout)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A scratch directory, removed when the test ends.
    struct Scratch(PathBuf);

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    impl std::ops::Deref for Scratch {
        type Target = PathBuf;
        fn deref(&self) -> &PathBuf {
            &self.0
        }
    }

    fn scratch(name: &str) -> Scratch {
        let suffix = format!(
            "{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let dir = std::env::temp_dir().join(format!("noteriv-git-{name}-{suffix}"));
        fs::create_dir_all(&dir).unwrap();
        Scratch(dir)
    }

    fn git(dir: &Path, args: &[&str]) -> GitRunResult {
        run_git(args, dir, None)
    }

    /// A vault repo on `main` with one committed note and a local identity.
    fn vault(name: &str) -> Scratch {
        let dir = scratch(name);
        assert!(git(&dir, &["init", "-b", "main"]).success);
        git(&dir, &["config", "user.email", "test@example.com"]);
        git(&dir, &["config", "user.name", "Test"]);
        fs::write(dir.join("note.md"), "hello").unwrap();
        git(&dir, &["add", "-A"]);
        assert!(git(&dir, &["commit", "-m", "init"]).success);
        dir
    }

    fn sync(dir: &Path) -> Result<bool, String> {
        tauri::async_runtime::block_on(git_sync(GitSyncInput {
            dir: dir.to_string_lossy().into_owned(),
            message: Some("test sync".into()),
            vault_id: None,
        }))
    }

    #[test]
    fn reads_more_output_than_a_pipe_holds() {
        let dir = vault("large-output");
        // A status line for each of these comes to well over 64 KB. Few files
        // with long names, so that a slow disk does not make git itself slow.
        let padding = "a-note-with-a-long-name-".repeat(4);
        for i in 0..800 {
            fs::write(dir.join(format!("{padding}{i:04}.md")), "x").unwrap();
        }
        // A command that was left waiting comes back as a failure: "git
        // command timed out after 30s".
        let status = git(&dir, &["status", "--porcelain"]);
        assert!(status.success, "{}", status.stderr);
        assert_eq!(status.stdout.lines().count(), 800);
        assert!(status.stdout.len() > 64 * 1024);

        // The commit prints a line for every new file.
        assert!(git(&dir, &["add", "-A"]).success);
        let commit = git(&dir, &["commit", "-m", "many notes"]);
        assert!(commit.success, "{}", commit.stderr);
        assert!(commit.stdout.len() > 64 * 1024);
    }

    #[test]
    fn redacts_credentials_in_urls() {
        assert_eq!(
            redact_credentials("fatal: unable to access 'https://oauth2:glpat-SECRET@gitlab.com/a/b.git/': 403"),
            "fatal: unable to access 'https://***@gitlab.com/a/b.git/': 403"
        );
        assert_eq!(
            redact_credentials("https://user:p@ss@host/x and https://other@h2/y"),
            "https://***@host/x and https://***@h2/y"
        );
        assert_eq!(
            redact_credentials("fatal: repository 'https://gitlab.com/a/b.git/' not found"),
            "fatal: repository 'https://gitlab.com/a/b.git/' not found"
        );
        assert_eq!(redact_credentials("no urls here"), "no urls here");
    }

    #[test]
    fn sync_reports_an_unreachable_remote() {
        let dir = vault("unreachable");
        let missing = dir.join("does-not-exist.git");
        git(&dir, &["remote", "add", "origin", &missing.to_string_lossy()]);
        let err = sync(&dir).expect_err("a missing remote must fail the sync");
        assert!(err.starts_with("Sync failed while pulling"), "{err}");
    }

    #[test]
    fn sync_pushes_to_an_empty_remote() {
        let dir = vault("empty-remote");
        let remote = scratch("empty-remote-bare");
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
        assert_eq!(sync(&dir), Ok(true));
        let pushed = git(&remote, &["log", "--oneline", "main"]);
        assert!(pushed.success && pushed.stdout.contains("init"), "{}", pushed.stdout);
    }

    #[test]
    fn sync_repairs_an_upstream_that_stored_a_token() {
        let dir = vault("upstream");
        let remote = scratch("upstream-bare");
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
        git(&dir, &["config", "branch.main.remote", "https://oauth2:SECRET@gitlab.example.com/a/b.git"]);
        assert_eq!(sync(&dir), Ok(true));
        assert_eq!(git(&dir, &["config", "--get", "branch.main.remote"]).stdout, "origin");
    }

    fn pull(dir: &Path) -> Result<bool, String> {
        tauri::async_runtime::block_on(git_pull(GitDirVaultInput {
            dir: dir.to_string_lossy().into_owned(),
            vault_id: None,
        }))
    }

    const STATE: &str = ".noteriv/workspace.json";
    const CURRENT_STATE: &str = "{\"tabs\":[\"current\"]}\n";

    /// A vault with a remote that is up to date, and on its stash list an
    /// entry some earlier run left behind. That entry changes the same line of
    /// the app's state file as a later commit, so it no longer fits.
    /// Returns the vault, the remote and the id of the old stash.
    fn vault_with_an_old_stash(name: &str) -> (Scratch, Scratch, String) {
        let dir = vault(name);
        let remote = scratch(&format!("{name}-bare"));
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
        fs::create_dir_all(dir.join(".noteriv")).unwrap();
        fs::write(dir.join(STATE), "{\"tabs\":[\"first\"]}\n").unwrap();
        git(&dir, &["add", "-A"]);
        assert!(git(&dir, &["commit", "-m", "state"]).success);
        fs::write(dir.join(STATE), "{\"tabs\":[\"left in a stash\"]}\n").unwrap();
        assert!(git(&dir, &["stash", "push", "-m", "noteriv-sync-stash"]).success);
        fs::write(dir.join(STATE), CURRENT_STATE).unwrap();
        git(&dir, &["add", "-A"]);
        assert!(git(&dir, &["commit", "-m", "newer state"]).success);
        assert!(git(&dir, &["push", "origin", "main"]).success);
        let stash = git(&dir, &["rev-parse", "refs/stash"]).stdout;
        assert_eq!(stash.len(), 40, "{stash}");
        (dir, remote, stash)
    }

    fn unmerged(dir: &Path) -> String {
        git(dir, &["ls-files", "--unmerged"]).stdout
    }

    fn on_remote(remote: &Path, path: &str) -> String {
        let r = git(remote, &["show", &format!("main:{path}")]);
        assert!(r.success, "{path} is not on the remote: {}", r.stderr);
        r.stdout
    }

    // Up to 3.0.7 a run asked "is anything changed?", stashed, pulled and then
    // popped. A new note alone is a change, but git stashes nothing for it, so
    // the pop took whatever older stash was on the list. When that one did not
    // fit, the vault was left in a conflict and no later sync got past its pull.
    #[test]
    fn pull_leaves_an_older_stash_alone() {
        let (dir, _remote, stash) = vault_with_an_old_stash("pull-old-stash");
        fs::write(dir.join("new note.md"), "written today").unwrap();

        assert_eq!(pull(&dir), Ok(true));

        assert_eq!(unmerged(&dir), "");
        assert_eq!(git(&dir, &["rev-parse", "refs/stash"]).stdout, stash);
        assert_eq!(fs::read_to_string(dir.join(STATE)).unwrap(), CURRENT_STATE);
        assert_eq!(fs::read_to_string(dir.join("new note.md")).unwrap(), "written today");
    }

    #[test]
    fn sync_leaves_an_older_stash_alone() {
        let (dir, remote, stash) = vault_with_an_old_stash("sync-old-stash");
        fs::write(dir.join("new note.md"), "written today").unwrap();

        assert_eq!(sync(&dir), Ok(true));

        assert_eq!(unmerged(&dir), "");
        assert_eq!(git(&dir, &["rev-parse", "refs/stash"]).stdout, stash);
        assert_eq!(on_remote(&remote, "new note.md"), "written today");
        // Not the old stash's text, and no conflict markers.
        assert_eq!(on_remote(&remote, STATE), CURRENT_STATE.trim());
    }

    /// The state the old pull left a vault in: the old stash applied over a
    /// file it no longer fits, and the app has since written the file again.
    fn leave_in_conflict(dir: &Path) {
        assert!(!git(dir, &["stash", "pop"]).success);
        assert!(!unmerged(dir).is_empty());
        fs::write(dir.join(STATE), "{\"tabs\":[\"written by the app since\"]}\n").unwrap();
        fs::write(dir.join("new note.md"), "written while stuck").unwrap();
    }

    #[test]
    fn sync_recovers_a_vault_an_old_stash_left_in_conflict() {
        let (dir, remote, stash) = vault_with_an_old_stash("sync-stuck");
        leave_in_conflict(&dir);

        assert_eq!(sync(&dir), Ok(true));

        assert_eq!(unmerged(&dir), "");
        assert_eq!(git(&dir, &["status", "--porcelain"]).stdout, "");
        assert_eq!(on_remote(&remote, "new note.md"), "written while stuck");
        assert_eq!(on_remote(&remote, STATE), "{\"tabs\":[\"written by the app since\"]}");
        // The old stash is not ours to drop.
        assert_eq!(git(&dir, &["rev-parse", "refs/stash"]).stdout, stash);
    }

    #[test]
    fn pull_recovers_a_vault_an_old_stash_left_in_conflict() {
        let (dir, _remote, stash) = vault_with_an_old_stash("pull-stuck");
        leave_in_conflict(&dir);

        assert_eq!(pull(&dir), Ok(true));

        assert_eq!(unmerged(&dir), "");
        assert_eq!(
            fs::read_to_string(dir.join(STATE)).unwrap(),
            "{\"tabs\":[\"written by the app since\"]}\n"
        );
        assert_eq!(fs::read_to_string(dir.join("new note.md")).unwrap(), "written while stuck");
        assert_eq!(git(&dir, &["rev-parse", "refs/stash"]).stdout, stash);
    }

    #[test]
    fn first_sync_of_a_vault_with_no_commit_yet() {
        // What `git_init` leaves: a repository and files, nothing committed.
        let dir = scratch("first-sync");
        assert!(git(&dir, &["init", "-b", "main"]).success);
        git(&dir, &["config", "user.email", "test@example.com"]);
        git(&dir, &["config", "user.name", "Test"]);
        let remote = scratch("first-sync-bare");
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
        fs::write(dir.join("first note.md"), "hello").unwrap();

        assert_eq!(stash_local_changes(&dir, "test"), Ok(None));
        assert_eq!(sync(&dir), Ok(true));
        assert_eq!(on_remote(&remote, "first note.md"), "hello");
        assert_eq!(pull(&dir), Ok(true));
    }

    // A vault that was stuck and whose file still holds git's conflict markers
    // is synced with them in it: the markers are the only place both versions
    // can be seen, and no screen of the app offers to choose between them.
    #[test]
    fn a_stuck_vault_is_synced_as_it_is_on_disk_markers_included() {
        let (dir, remote, _stash) = vault_with_an_old_stash("stuck-markers");
        assert!(!git(&dir, &["stash", "pop"]).success);
        let on_disk = fs::read_to_string(dir.join(STATE)).unwrap();
        assert!(on_disk.contains("<<<<<<<") && on_disk.contains("left in a stash"), "{on_disk}");

        assert_eq!(sync(&dir), Ok(true));

        assert_eq!(unmerged(&dir), "");
        assert_eq!(on_remote(&remote, STATE), on_disk.trim());
    }

    #[test]
    fn a_new_note_alone_makes_no_stash() {
        let (dir, _remote, old) = vault_with_an_old_stash("no-stash");
        fs::write(dir.join("new note.md"), "written today").unwrap();
        assert_eq!(stash_local_changes(&dir, "test"), Ok(None));
        assert_eq!(top_stash(&dir), Some(old));
    }

    #[test]
    fn changes_that_cannot_be_put_back_stop_the_run() {
        let dir = vault("not-restored");
        fs::write(dir.join("note.md"), "set aside").unwrap();
        let stash = stash_local_changes(&dir, "test").unwrap().expect("a stash of the edit");
        // Something else writes the same file before the stash comes back.
        fs::write(dir.join("note.md"), "written meanwhile").unwrap();

        let err = restore_local_changes(&dir, &stash).expect_err("the pop cannot apply");
        assert!(err.contains("git's stash"), "{err}");
        assert_eq!(top_stash(&dir), Some(stash));
        assert_eq!(fs::read_to_string(dir.join("note.md")).unwrap(), "written meanwhile");
    }

    #[test]
    fn a_stash_put_on_top_by_something_else_is_not_popped() {
        let dir = vault("foreign-on-top");
        fs::write(dir.join("note.md"), "ours").unwrap();
        let ours = stash_local_changes(&dir, "test").unwrap().expect("a stash of the edit");
        fs::write(dir.join("note.md"), "theirs").unwrap();
        assert!(git(&dir, &["stash", "push", "-m", "somebody else"]).success);
        let theirs = top_stash(&dir).unwrap();
        assert_ne!(ours, theirs);

        assert!(restore_local_changes(&dir, &ours).is_err());
        assert_eq!(top_stash(&dir), Some(theirs));
        assert_eq!(fs::read_to_string(dir.join("note.md")).unwrap(), "hello");
    }

    #[test]
    fn pull_does_not_leave_a_file_listed_as_in_conflict() {
        let dir = vault("pull-conflict");
        let remote = scratch("pull-conflict-bare");
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
        assert!(git(&dir, &["push", "origin", "main"]).success);

        // Another device changes the note's only line, and so does this one.
        let other = scratch("pull-conflict-other");
        assert!(git(&other, &["clone", &remote.to_string_lossy(), "."]).success);
        git(&other, &["config", "user.email", "other@example.com"]);
        git(&other, &["config", "user.name", "Other"]);
        fs::write(other.join("note.md"), "written elsewhere").unwrap();
        git(&other, &["add", "-A"]);
        assert!(git(&other, &["commit", "-m", "elsewhere"]).success);
        assert!(git(&other, &["push", "origin", "main"]).success);
        fs::write(dir.join("note.md"), "written here").unwrap();

        assert_eq!(pull(&dir), Ok(true));

        assert_eq!(unmerged(&dir), "");
        let note = fs::read_to_string(dir.join("note.md")).unwrap();
        assert!(note.contains("written elsewhere") && note.contains("written here"), "{note}");
        // The next sync gets past its pull.
        assert_eq!(sync(&dir), Ok(true));
    }

    #[test]
    fn a_merge_somebody_started_by_hand_is_left_alone() {
        let dir = vault("hand-merge");
        assert!(git(&dir, &["checkout", "-b", "side"]).success);
        fs::write(dir.join("note.md"), "side").unwrap();
        assert!(git(&dir, &["commit", "-am", "side"]).success);
        assert!(git(&dir, &["checkout", "main"]).success);
        fs::write(dir.join("note.md"), "main").unwrap();
        assert!(git(&dir, &["commit", "-am", "main"]).success);
        assert!(!git(&dir, &["merge", "side"]).success);
        let before = unmerged(&dir);
        assert!(!before.is_empty());

        settle_leftover_conflict(&dir);

        assert_eq!(unmerged(&dir), before);
    }

    #[test]
    fn sync_carries_an_edit_across_a_pull_and_leaves_no_stash() {
        let dir = vault("carry");
        let remote = scratch("carry-bare");
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
        assert!(git(&dir, &["push", "origin", "main"]).success);

        // Another device adds a note.
        let other = scratch("carry-other");
        assert!(git(&other, &["clone", &remote.to_string_lossy(), "."]).success);
        git(&other, &["config", "user.email", "other@example.com"]);
        git(&other, &["config", "user.name", "Other"]);
        fs::write(other.join("from elsewhere.md"), "theirs").unwrap();
        git(&other, &["add", "-A"]);
        assert!(git(&other, &["commit", "-m", "elsewhere"]).success);
        assert!(git(&other, &["push", "origin", "main"]).success);

        // This one has an edit that is not committed yet.
        fs::write(dir.join("note.md"), "hello, edited").unwrap();

        assert_eq!(sync(&dir), Ok(true));

        assert!(!git(&dir, &["rev-parse", "--quiet", "--verify", "refs/stash"]).success);
        assert_eq!(fs::read_to_string(dir.join("from elsewhere.md")).unwrap(), "theirs");
        assert_eq!(on_remote(&remote, "note.md"), "hello, edited");
    }

    #[test]
    fn clearing_the_remote_removes_it() {
        let dir = vault("clear-remote");
        let set = |url: &str| {
            tauri::async_runtime::block_on(git_set_remote(SetRemoteInput {
                dir: dir.to_string_lossy().into_owned(),
                url: url.into(),
            }))
        };
        assert_eq!(set("https://gitlab.example.com/a/b.git/"), Ok(true));
        assert_eq!(
            git(&dir, &["remote", "get-url", "origin"]).stdout,
            "https://gitlab.example.com/a/b.git"
        );
        assert_eq!(set("  "), Ok(true));
        assert!(!git(&dir, &["remote", "get-url", "origin"]).success);
    }
}
