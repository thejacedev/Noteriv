// Shells out to the `git` binary. Mirrors desktop/main/sync/git.js exactly.

use crate::auth::{credentials_for_vault, GitCredentials};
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
    /// The file as it was in the commit, by Git's name for it. Only in the
    /// log of one file; a merge has none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blob: Option<String>,
}

struct GitRunResult {
    stdout: String,
    success: bool,
    stderr: String,
}

/// The git settings that log in to a remote, as `(key, value)` pairs (see
/// `crate::auth::git_auth_config`).
type GitAuth = [(String, String)];

/// Run `git <args>` in `cwd`. `auth` logs in to the remote over HTTPS. It
/// reaches git through its environment, never its arguments: those can be
/// read by any program while git runs, and a pull writes them into the reflog.
fn run_git(args: &[&str], cwd: &Path, auth: Option<&GitAuth>) -> GitRunResult {
    let mut result = run_git_verbatim(args, cwd, auth);
    result.stdout = result.stdout.trim().to_string();
    result
}

/// `run_git` with what git prints as it is, down to the last line break: for
/// the text of a file.
fn run_git_verbatim(args: &[&str], cwd: &Path, auth: Option<&GitAuth>) -> GitRunResult {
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
    // etc.) and any askpass for THIS invocation. A saved token is the only
    // login git gets; without one it must fail fast instead of popping the
    // system credential helper's GUI prompt.
    cmd.args(&["-c", "credential.helper="]);
    cmd.args(&["-c", "core.askPass="]);
    cmd.args(&["-c", "credential.modalPrompt=false"]);
    cmd.args(args).current_dir(cwd);

    // Disable interactive SSH/terminal prompts. Also blank SSH_ASKPASS so any
    // SSH-based fallback can't pop ssh-askpass either.
    cmd.env(
        "GIT_SSH_COMMAND",
        "ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new",
    );
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    cmd.env("SSH_ASKPASS", "");
    cmd.env_remove("GIT_ASKPASS");
    cmd.env("DISPLAY", std::env::var("DISPLAY").unwrap_or_default());
    // Some GNOME setups inject `seahorse` as the default SSH askpass; clear it.
    cmd.env_remove("SSH_ASKPASS_REQUIRE");
    // Git never waits for an editor here: a rebase this app continues keeps
    // the message it has. ":" is the value git itself takes as "no editor".
    cmd.env("GIT_EDITOR", ":");

    if let Some(config) = auth.filter(|config| !config.is_empty()) {
        set_login(&mut cmd, config, git_reads_config_count());
    }

    if let Ok(appdir) = env::var("APPDIR") {
        for (name, value) in without_appimage_paths(&appdir, |name| env::var(name).ok()) {
            match value {
                Some(value) => cmd.env(name, value),
                None => cmd.env_remove(name),
            };
        }
    }

    let timeout = if auth.is_some() {
        Duration::from_secs(60)
    } else {
        Duration::from_secs(30)
    };

    run_with_timeout(cmd, timeout)
}

/// Variables the AppImage's start-up script points into the AppImage's own
/// folder (`APPDIR`), for the app's own libraries and modules.
const APPIMAGE_PATH_VARS: [&str; 5] = [
    "LD_LIBRARY_PATH",
    "PATH",
    "PERLLIB",
    "PYTHONPATH",
    "PYTHONHOME",
];

/// The changes git needs to its environment when the app runs from an AppImage
/// unpacked at `appdir`: each variable in `APPIMAGE_PATH_VARS` without its
/// entries inside `appdir` (and without empty entries), or `None` to remove a
/// variable that has nothing left. Unchanged variables are not listed.
///
/// Git is the system's own program and must load the system's libraries. With
/// the AppImage's `LD_LIBRARY_PATH` its HTTPS helper loaded the system's
/// libcurl with the AppImage's older libnghttp2, stopped on a missing symbol,
/// and every pull and sync over HTTPS failed without reaching the remote.
fn without_appimage_paths(
    appdir: &str,
    get: impl Fn(&str) -> Option<String>,
) -> Vec<(&'static str, Option<String>)> {
    let appdir = appdir.trim_end_matches('/');
    // An empty or relative APPDIR, or "/", would match too much: leave all as it is.
    if !appdir.starts_with('/') {
        return Vec::new();
    }
    let inside = |entry: &str| entry == appdir || entry.starts_with(&format!("{appdir}/"));
    APPIMAGE_PATH_VARS
        .iter()
        .filter_map(|&name| {
            let value = get(name)?;
            let kept: Vec<&str> = value
                .split(':')
                .filter(|e| !e.is_empty() && !inside(e))
                .collect();
            let kept = kept.join(":");
            if kept == value {
                None
            } else if kept.is_empty() {
                Some((name, None))
            } else {
                Some((name, Some(kept)))
            }
        })
        .collect()
}

/// Hands `config` to git as settings in its environment.
///
/// Git 2.31 and later read `GIT_CONFIG_COUNT` and the numbered keys and
/// values after it; any the environment already holds stay in front. Older
/// git only reads `GIT_CONFIG_PARAMETERS`, the variable its own `-c` option fills in for the
/// programs it starts, as `'key=value'` entries.
fn set_login(cmd: &mut Command, config: &GitAuth, count_vars: bool) {
    if count_vars {
        let first = env::var("GIT_CONFIG_COUNT")
            .ok()
            .and_then(|n| n.trim().parse::<usize>().ok())
            .unwrap_or(0);
        for (i, (key, value)) in config.iter().enumerate() {
            cmd.env(format!("GIT_CONFIG_KEY_{}", first + i), key);
            cmd.env(format!("GIT_CONFIG_VALUE_{}", first + i), value);
        }
        cmd.env("GIT_CONFIG_COUNT", (first + config.len()).to_string());
    } else {
        let quote = |text: &str| format!("'{}'", text.replace('\'', "'\\''").replace('!', "'\\!'"));
        let mut entries: Vec<String> = env::var("GIT_CONFIG_PARAMETERS")
            .ok()
            .filter(|old| !old.trim().is_empty())
            .into_iter()
            .collect();
        entries.extend(config.iter().map(|(key, value)| quote(&format!("{key}={value}"))));
        cmd.env("GIT_CONFIG_PARAMETERS", entries.join(" "));
    }
}

/// True when the installed git reads `GIT_CONFIG_COUNT` (2.31 or later).
/// Asked once; a version that cannot be read counts as new.
fn git_reads_config_count() -> bool {
    static ANSWER: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ANSWER.get_or_init(|| {
        let r = run_git(&["--version"], &env::temp_dir(), None);
        git_version_reads_config_count(&r.stdout)
    })
}

/// For `git --version` output such as `git version 2.24.3 (Apple Git-128)`.
fn git_version_reads_config_count(version: &str) -> bool {
    let Some(number) = version.split_whitespace().nth(2) else {
        return true;
    };
    let mut parts = number.split('.').map(|part| part.parse::<u32>().ok());
    match (parts.next().flatten(), parts.next().flatten()) {
        (Some(major), Some(minor)) => (major, minor) >= (2, 31),
        _ => true,
    }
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
        stdout,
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
        redact_credentials(&login_refused(&r.stderr))
    }
}

/// Git asks for a username when the remote turns the login down (a wrong or
/// expired token, or none saved), and with prompts off it says only that it
/// "could not read Username". Said the way git says it for a login in the
/// address, which is what the help for sync failures looks for.
fn login_refused(stderr: &str) -> std::borrow::Cow<'_, str> {
    let asked = ["could not read Username for '", "could not read Password for '"]
        .iter()
        .find_map(|asked| stderr.split_once(asked).map(|(_, rest)| rest));
    match asked.and_then(|rest| rest.split_once('\'')) {
        Some((remote, _)) => format!(
            "fatal: Authentication failed for '{remote}': the remote did not accept the saved token, or none is saved"
        )
        .into(),
        None => stderr.into(),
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

/// A vault folder as the page names it, with a leading `~` made the home
/// folder. Git is never run in a folder given by a relative path: that would
/// be taken from the folder the app was started in, which on Windows is where
/// it is installed. Up to 3.4.0 a clone with the setup's default location
/// went to `<that folder>/~/Noteriv/<name>` while the vault pointed at an
/// empty folder in the home folder.
fn vault_dir(dir: &str) -> Result<PathBuf, String> {
    let path = crate::paths::expand_tilde(dir);
    if path.is_absolute() {
        Ok(path)
    } else {
        Err(format!("\"{dir}\" is not a full folder path."))
    }
}

/// True once the vault's branch has a commit.
fn has_commit(dir: &Path) -> bool {
    run_git(&["rev-parse", "--quiet", "--verify", "HEAD"], dir, None).success
}

/// The address of the vault's `origin`, when it has one.
fn origin_url(dir: &Path) -> Option<String> {
    let r = run_git(&["remote", "get-url", "origin"], dir, None);
    (r.success && !r.stdout.is_empty()).then_some(r.stdout)
}

/// The vault's saved login as git settings for `remote`, when there is one
/// that applies to it.
fn login_for(remote: &str, creds: Option<&GitCredentials>) -> Option<Vec<(String, String)>> {
    let config = creds?.git_config(remote);
    (!config.is_empty()).then_some(config)
}

/// Takes a login out of every line of the vault's reflogs.
///
/// Up to 3.4.0 a pull named the remote by an address that held the token,
/// and git wrote that command into `.git/logs/HEAD` and the branch's log:
/// `pull --rebase https://oauth2:TOKEN@github.com/...: Fast-forward`. Only
/// the address is changed, to `https://***@github.com/...`, and only in lines
/// that hold one with a login. The entries stay, because the reflog is how a
/// lost commit is found again. Expiring the reflogs instead would also empty
/// the stash list, which is where a pull keeps changes it could not put back.
fn scrub_reflogs(dir: &Path) {
    let r = run_git(&["rev-parse", "--git-path", "logs"], dir, None);
    if r.success && !r.stdout.is_empty() {
        scrub_log_files(&dir.join(&r.stdout));
    }
}

fn scrub_log_files(folder: &Path) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            scrub_log_files(&path);
            continue;
        }
        let Ok(text) = fs::read_to_string(&path) else {
            continue;
        };
        let clean: String = text
            .split_inclusive('\n')
            .map(redact_credentials)
            .collect();
        if clean != text {
            // Written beside the log and moved over it, so a crash leaves
            // either the old log or the new one, never half of one.
            let tmp = path.with_extension("noteriv-scrub");
            if fs::write(&tmp, &clean).is_ok() && fs::rename(&tmp, &path).is_err() {
                let _ = fs::remove_file(&tmp);
            }
        }
    }
}

/// This device's own files in a vault: its open tabs and side panels, the
/// debug log, and what the vault is called here. The first two hold this
/// machine's paths and change all the time.
///
/// Up to 3.4.0 Git sync committed them, so two machines overwrote each
/// other's tabs (another machine's paths then opened as broken tabs), and the
/// copy a pull set aside in the stash no longer fitted when it came back,
/// which left `noteriv-sync-stash` entries and a failed sync. They are now
/// kept out of commits on every machine (see `DeviceFiles`).
const DEVICE_FILES: &[&str] = &[".noteriv/workspace.json", ".noteriv/debug.log", ".noteriv/vault.json"];

/// Where the files in the vault's `.trash` came from (from 4.1.0). Never
/// committed, by any version: the `.gitignore` the app writes keeps `.trash/`
/// out, so these notes would reach other machines without their files, and
/// two machines trashing a "Plan.md" would both add `Plan.md.json`.
const NEVER_COMMITTED: &[&str] = &[".noteriv/trash-info/"];

/// True for one of `DEVICE_FILES`, as git names it from the top of the repository.
fn is_device_file(path: &str) -> bool {
    DEVICE_FILES
        .iter()
        .any(|file| path == *file || path.ends_with(&format!("/{file}")))
}

/// Lists `DEVICE_FILES` in the repository's `info/exclude`, which git reads
/// on this machine only and never commits, so `git add -A` passes them by.
fn exclude_device_files(dir: &Path) {
    let r = run_git(&["rev-parse", "--git-path", "info/exclude"], dir, None);
    if !r.success || r.stdout.is_empty() {
        return;
    }
    let path = dir.join(&r.stdout);
    let mut text = fs::read_to_string(&path).unwrap_or_default();
    let missing: Vec<String> = DEVICE_FILES
        .iter()
        .chain(NEVER_COMMITTED)
        .map(|file| format!("**/{file}"))
        .filter(|rule| !text.lines().any(|line| line.trim() == rule))
        .collect();
    if missing.is_empty() {
        return;
    }
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    text.push_str("# Noteriv: this device's own files, never synced\n");
    for rule in missing {
        text.push_str(&rule);
        text.push('\n');
    }
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(&path, text);
}

/// `DEVICE_FILES` set aside for a pull, and put back when it is over.
///
/// A vault synced before 3.4.1 still has them in its history, and a machine
/// on an older version keeps committing its own copy. So for the length of
/// a pull they are made exactly what the last commit holds: the stash then
/// leaves them alone, and a pull that changes or brings them back finds
/// nothing of this device's in the way (git writes over an ignored file
/// without asking). Afterwards this device's copy goes back on disk as it
/// was, and they leave the index: where the last commit still holds them,
/// the next commit takes them out of the history.
struct DeviceFiles<'a> {
    dir: &'a Path,
    /// Each file as it was on disk, or None where there was none.
    saved: Vec<(&'static str, Option<Vec<u8>>)>,
    done: bool,
}

impl<'a> DeviceFiles<'a> {
    fn set_aside(dir: &'a Path) -> Self {
        exclude_device_files(dir);
        let saved = DEVICE_FILES
            .iter()
            .map(|file| (*file, fs::read(dir.join(file)).ok()))
            .collect();
        let mut listed = vec!["ls-tree", "--name-only", "HEAD", "--"];
        listed.extend(DEVICE_FILES);
        let in_head = run_git(&listed, dir, None);
        let committed: Vec<&str> = DEVICE_FILES
            .iter()
            .copied()
            .filter(|file| in_head.success && in_head.stdout.lines().any(|l| l == *file))
            .collect();
        let others: Vec<&str> = DEVICE_FILES
            .iter()
            .copied()
            .filter(|file| !committed.contains(file))
            .collect();
        if !committed.is_empty() {
            let mut args = vec!["checkout", "HEAD", "--"];
            args.extend(&committed);
            let _ = run_git(&args, dir, None);
        }
        let mut args = vec!["rm", "--cached", "-q", "--ignore-unmatch", "--"];
        args.extend(&others);
        let _ = run_git(&args, dir, None);
        for file in others {
            let _ = fs::remove_file(dir.join(file));
        }
        DeviceFiles { dir, saved, done: false }
    }

    fn put_back(&mut self) {
        if self.done {
            return;
        }
        self.done = true;
        let mut args = vec!["rm", "--cached", "-q", "--ignore-unmatch", "--"];
        args.extend(DEVICE_FILES);
        let _ = run_git(&args, self.dir, None);
        for (file, bytes) in &self.saved {
            let path = self.dir.join(file);
            match bytes {
                Some(bytes) => {
                    if fs::read(&path).ok().as_ref() != Some(bytes) {
                        if let Some(parent) = path.parent() {
                            let _ = fs::create_dir_all(parent);
                        }
                        let _ = fs::write(&path, bytes);
                    }
                }
                None => {
                    let _ = fs::remove_file(&path);
                }
            }
        }
    }
}

impl Drop for DeviceFiles<'_> {
    fn drop(&mut self) {
        self.put_back();
    }
}

/// `git pull --rebase origin <branch>`, by the remote's name, so git keeps
/// `origin/<branch>` up to date and the reflog holds no address.
///
/// A rebase that stops only on `DEVICE_FILES` goes on without them. That
/// happens while another machine still commits its tabs and a commit here
/// that took them out, or changed them, is replayed on top: they leave the
/// history either way, so whose copy git had is beside the point.
fn pull_rebase(dir: &Path, branch: &str, auth: Option<&GitAuth>) -> GitRunResult {
    let mut pull = run_git(&["pull", "--rebase", "origin", branch], dir, auth);
    // One round per replayed commit; the bound only guards against a loop.
    for _ in 0..1000 {
        if pull.success || !rebase_in_progress(dir) {
            break;
        }
        let unmerged = unmerged_paths(dir);
        if unmerged.is_empty() || !unmerged.iter().all(|path| is_device_file(path)) {
            break;
        }
        let mut args = vec!["rm", "--cached", "-q", "--"];
        args.extend(unmerged.iter().map(String::as_str));
        let _ = run_git(&args, dir, None);
        let next = run_git(&["rebase", "--continue"], dir, None);
        // A commit that held nothing else is left with nothing in it.
        pull = if !next.success && rebase_in_progress(dir) && unmerged_paths(dir).is_empty() {
            run_git(&["rebase", "--skip"], dir, None)
        } else {
            next
        };
    }
    pull
}

/// For a vault that has a remote but no commit yet: a new, empty vault that
/// was given the address of notes kept elsewhere.
///
/// Its first pull used to stop on the `.gitignore` this app writes into
/// every repository it makes ("untracked working tree files would be
/// overwritten by merge"), and so did every sync after it, so the vault
/// stayed empty. Now the remote's branch becomes the vault's history without
/// a checkout: files on disk stay as they are, the remote's files that are
/// missing are written, and a file on both sides with other text counts as
/// changed here (the next commit keeps this one; the remote's stays in the
/// history). An empty remote leaves the vault as it is.
fn adopt_remote_branch(dir: &Path, auth: Option<&GitAuth>) -> Result<(), String> {
    let heads = run_git(&["ls-remote", "--symref", "origin", "HEAD"], dir, auth);
    if !heads.success {
        return Err(format!("Sync failed while pulling: {}", git_error(&heads)));
    }
    let Some(branch) = heads.stdout.lines().find_map(|line| {
        let rest = line.strip_prefix("ref: refs/heads/")?;
        Some(rest.split('\t').next().unwrap_or(rest).to_string())
    }) else {
        return Ok(());
    };
    // The vault's branch takes the remote's name: `git init` may have
    // called it something else.
    ok_or_err(run_git(&["symbolic-ref", "HEAD", &format!("refs/heads/{branch}")], dir, None))?;
    let fetch = run_git(&["fetch", "origin", &branch], dir, auth);
    if !fetch.success {
        if remote_branch_missing(&fetch) {
            return Ok(());
        }
        return Err(format!("Sync failed while pulling: {}", git_error(&fetch)));
    }
    ok_or_err(run_git(&["reset", "-q", "FETCH_HEAD"], dir, None))?;
    // `-q` passes over the files that are already on disk.
    let _ = run_git(&["checkout-index", "--all", "-q"], dir, None);
    Ok(())
}

#[tauri::command]
pub async fn git_is_installed() -> bool {
    run_git(&["--version"], &env::current_dir().unwrap_or(PathBuf::from(".")), None).success
}

#[tauri::command]
pub async fn git_is_repo(dir: String) -> bool {
    let Ok(p) = vault_dir(&dir) else {
        return false;
    };
    run_git(&["rev-parse", "--is-inside-work-tree"], &p, None).success
}

#[tauri::command]
pub async fn git_init(dir: String) -> Result<bool, String> {
    let p = &vault_dir(&dir)?;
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
    exclude_device_files(p);
    Ok(true)
}

#[derive(Debug, Deserialize)]
pub struct SetRemoteInput {
    pub dir: String,
    pub url: String,
}

#[tauri::command]
pub async fn git_set_remote(args: SetRemoteInput) -> Result<bool, String> {
    let p = &vault_dir(&args.dir)?;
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
    let Ok(p) = vault_dir(&dir) else {
        return GitStatus::default();
    };
    let p = p.as_path();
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
    let p = vault_dir(&args.dir)?;
    let creds = credentials_for_vault(args.vault_id.as_deref());
    sync_vault(&p, args.message, creds.as_ref())
}

fn sync_vault(
    p: &Path,
    message: Option<String>,
    creds: Option<&GitCredentials>,
) -> Result<bool, String> {
    let msg = message.unwrap_or_else(|| {
        format!("Sync notes {}", Utc::now().format("%Y-%m-%d"))
    });

    scrub_reflogs(p);
    let mut branch = current_branch(p);
    repair_upstream(p, &branch);
    let remote = origin_url(p);
    let login = remote.as_deref().and_then(|r| login_for(r, creds));
    let auth = login.as_deref();

    // Recover from a rebase a previous sync (or a crash) left half-finished.
    // Without this, the add/commit below would stack commits onto a detached
    // HEAD and the repo would silently stop syncing. Abort so we resume clean.
    if rebase_in_progress(p) {
        let _ = run_git(&["rebase", "--abort"], p, None);
    }
    settle_leftover_conflict(p);
    let mut device_files = DeviceFiles::set_aside(p);

    if remote.is_some() {
        if !has_commit(p) {
            adopt_remote_branch(p, auth)?;
            branch = current_branch(p);
        }
        let has_changes = run_git(&["status", "--porcelain"], p, None);
        let stash = if has_changes.success && !has_changes.stdout.is_empty() {
            stash_local_changes(p, "noteriv-sync-stash").map_err(|e| {
                format!("Sync failed: local changes could not be set aside for the pull. {e}")
            })?
        } else {
            None
        };
        let pull = pull_rebase(p, &branch, auth);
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

    device_files.put_back();
    ok_or_err(run_git(&["add", "-A"], p, None))?;
    let st = run_git(&["status", "--porcelain"], p, None);
    if st.success && !st.stdout.is_empty() {
        ok_or_err(run_git(&["commit", "-m", &msg], p, None))?;
    }
    if remote.is_some() {
        let push = run_git(&["push", "origin", &branch], p, auth);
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
    let p = vault_dir(&args.dir)?;
    let creds = credentials_for_vault(args.vault_id.as_deref());
    pull_vault(&p, creds.as_ref())
}

fn pull_vault(p: &Path, creds: Option<&GitCredentials>) -> Result<bool, String> {
    scrub_reflogs(p);
    let remote = run_git(&["remote", "get-url", "origin"], p, None);
    if !remote.success {
        return Err(git_error(&remote));
    }
    let login = login_for(&remote.stdout, creds);
    let auth = login.as_deref();
    let mut branch = current_branch(p);
    repair_upstream(p, &branch);
    settle_leftover_conflict(p);
    let _device_files = DeviceFiles::set_aside(p);
    if !has_commit(p) {
        adopt_remote_branch(p, auth)?;
        branch = current_branch(p);
    }
    let has_changes = run_git(&["status", "--porcelain"], p, None);
    let stash = if has_changes.success && !has_changes.stdout.is_empty() {
        stash_local_changes(p, "noteriv-pull-stash")?
    } else {
        None
    };
    let result = pull_rebase(p, &branch, auth);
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
    let p = &vault_dir(&args.dir)?;
    let creds = credentials_for_vault(args.vault_id.as_deref());
    let login = match creds.as_ref() {
        Some(c) => {
            let remote = ok_or_err(run_git(&["remote", "get-url", "origin"], p, None))?;
            login_for(&remote, Some(c))
        }
        None => None,
    };
    let res = run_git(&["fetch", "origin"], p, login.as_deref());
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
    let Ok(p) = vault_dir(&args.dir) else {
        return Vec::new();
    };
    let p = p.as_path();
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
                    blob: None,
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
    let target = vault_dir(&args.dir)?;
    let creds = credentials_for_vault(args.vault_id.as_deref());
    clone_vault(&args.url, &target, creds.as_ref())
}

fn clone_vault(url: &str, target: &Path, creds: Option<&GitCredentials>) -> Result<bool, String> {
    let parent = target
        .parent()
        .ok_or_else(|| "invalid clone target".to_string())?;
    let folder_name = target
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .ok_or_else(|| "invalid clone target name".to_string())?;
    let _ = fs::create_dir_all(parent);

    let login = login_for(url, creds);
    let clone = run_git(&["clone", "--", url, &folder_name], parent, login.as_deref());
    if !clone.success {
        return Err(git_error(&clone));
    }
    exclude_device_files(target);
    // Another machine's tabs and log, from a vault synced before 3.4.1: its
    // paths mean nothing here. Their removal is committed by the first sync.
    for file in DEVICE_FILES {
        let _ = fs::remove_file(target.join(file));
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
    let Ok(p) = vault_dir(&args.dir) else {
        return Vec::new();
    };
    let p = p.as_path();
    let rel = relative_unix(p, Path::new(&args.file_path));
    let r = run_git(
        &[
            "log",
            "--follow",
            "--raw",
            "--no-abbrev",
            "--pretty=format:%x00%H%x00%an%x00%aI%x00%s",
            "--",
            &rel,
        ],
        p,
        None,
    );
    if !r.success {
        return Vec::new();
    }
    parse_file_log(&r.stdout)
}

/// Whether a text names a commit or a file in Git, and nothing else: not a
/// branch, and not an option such as `--output=`, which `git show` would take.
fn is_object_id(id: &str) -> bool {
    (4..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Reads the log of one file. A NUL stands before each of a commit's four
/// fields: it is the one character that no name and no message can hold, so a
/// message cannot pass for another commit. Under the message is a line with
/// the file before and after, which a merge lacks:
/// `:<mode> <mode> <blob before> <blob after> <what happened>\t<path>`. A
/// commit that took the file away holds no version of it and is left out.
fn parse_file_log(log: &str) -> Vec<GitLogEntry> {
    let fields: Vec<&str> = log.split('\0').skip(1).collect();
    fields
        .chunks_exact(4)
        .filter(|commit| is_object_id(commit[0]))
        .filter_map(|commit| {
            let mut lines = commit[3].lines();
            let entry = GitLogEntry {
                hash: commit[0].into(),
                author: commit[1].into(),
                date: commit[2].into(),
                message: lines.next().unwrap_or_default().into(),
                blob: lines
                    .find(|line| line.starts_with(':'))
                    .and_then(|line| line.split(' ').nth(3))
                    .map(str::to_owned),
            };
            let gone = entry
                .blob
                .as_deref()
                .is_some_and(|blob| blob.bytes().all(|b| b == b'0'));
            (!gone).then_some(entry)
        })
        .collect()
}

#[derive(Debug, Deserialize)]
pub struct GitShowFileInput {
    pub dir: String,
    #[serde(rename = "filePath")]
    pub file_path: String,
    pub hash: String,
    #[serde(default)]
    pub blob: Option<String>,
}

#[tauri::command]
pub async fn git_show_file(args: GitShowFileInput) -> Option<String> {
    let p = vault_dir(&args.dir).ok()?;
    let p = p.as_path();
    let rel = relative_unix(p, Path::new(&args.file_path));
    // The blob is the file itself, whatever it was called in that commit.
    let object = match args.blob.as_deref() {
        Some(blob) if is_object_id(blob) => blob.into(),
        _ if is_object_id(&args.hash) => format!("{}:{}", args.hash, rel),
        _ => return None,
    };
    let r = run_git_verbatim(&["show", &object], p, None);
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

    #[test]
    fn the_log_of_a_file_names_what_each_commit_holds() {
        let dir = vault("file-log");
        fs::write(dir.join("note.md"), "hello\nagain | and\n").unwrap();
        git(&dir, &["commit", "-am", "second | change"]);
        git(&dir, &["mv", "note.md", "moved.md"]);
        git(&dir, &["commit", "-m", "renamed"]);
        let file = dir.join("moved.md").to_string_lossy().into_owned();
        let root = dir.to_string_lossy().into_owned();
        let log = tauri::async_runtime::block_on(git_file_log(GitFileLogInput {
            dir: root.clone(),
            file_path: file.clone(),
        }));
        assert_eq!(log[0].message, "renamed");
        assert_eq!(log[1].message, "second | change");
        assert_eq!(log.len(), 3);
        // As JavaScript reads it: 2026-12-25T07:33:50-05:00, or Z.
        assert!(log.iter().all(|e| e.date.as_bytes()[10] == b'T'), "{}", log[0].date);
        let text = |entry: &GitLogEntry, blob: Option<String>| {
            tauri::async_runtime::block_on(git_show_file(GitShowFileInput {
                dir: root.clone(),
                file_path: file.clone(),
                hash: entry.hash.clone(),
                blob,
            }))
        };
        // Before it was renamed there is no such file, but there is the blob.
        assert_eq!(text(&log[1], None), None);
        assert_eq!(text(&log[1], log[1].blob.clone()).as_deref(), Some("hello\nagain | and\n"));
        assert_eq!(text(&log[2], log[2].blob.clone()).as_deref(), Some("hello"));
        assert_eq!(text(&log[0], Some("--help".into())).as_deref(), Some("hello\nagain | and\n"));
    }

    #[test]
    fn a_commit_that_removes_a_file_is_no_version_of_it() {
        let zero = "0".repeat(40);
        let blob = "a".repeat(40);
        let log = format!(
            "\0{0}\0Me\02026-12-25T07:33:50-05:00\0Merge\n\0{1}\0Me\0d\0gone\n:100644 000000 {blob} {zero} D\tnote.md\n\0{2}\0Me\0d\0\n:000000 100644 {zero} {blob} A\tnote.md\n",
            "3".repeat(40),
            "2".repeat(40),
            "1".repeat(40),
        );
        let found = parse_file_log(&log);
        assert_eq!(found.iter().map(|e| &e.hash[..1]).collect::<Vec<_>>(), ["3", "1"]);
        assert_eq!(found[0].blob, None);
        assert_eq!(found[1].blob.as_deref(), Some(blob.as_str()));
        assert!(parse_file_log("").is_empty());
    }

    /// A vault can come from somewhere else. A commit's message once passed for
    /// a commit of its own, with an option for `git show` in place of its hash.
    #[test]
    fn a_commit_message_is_no_commit_and_no_option() {
        let dir = vault("crafted-message");
        let planted = dir.join("planted");
        let option = format!("--output={}", planted.display());
        fs::write(dir.join("note.md"), "more").unwrap();
        let message = format!("x\u{1e}{option}\u{1f}name\u{1f}date\u{1f}msg\u{1e}");
        assert!(git(&dir, &["commit", "-am", &message]).success);
        let root = dir.to_string_lossy().into_owned();
        let file = dir.join("note.md").to_string_lossy().into_owned();
        let log = tauri::async_runtime::block_on(git_file_log(GitFileLogInput {
            dir: root.clone(),
            file_path: file.clone(),
        }));
        assert_eq!(log.len(), 2);
        assert!(log.iter().all(|e| is_object_id(&e.hash)));
        assert_eq!(log[1].message, "init");
        let shown = tauri::async_runtime::block_on(git_show_file(GitShowFileInput {
            dir: root,
            file_path: file,
            hash: option,
            blob: None,
        }));
        assert_eq!(shown, None);
        let files: Vec<_> = fs::read_dir(&*dir).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert!(files.iter().all(|name| name == "note.md" || name == ".git"), "{files:?}");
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

    // A note the app writes often, such as a board. Up to 3.4.0 these tests
    // used `.noteriv/workspace.json`, which sync now sets aside (see
    // `DeviceFiles`), so a note stands in for it.
    const STATE: &str = "Board.md";
    const CURRENT_STATE: &str = "{\"tabs\":[\"current\"]}\n";

    /// A vault with a remote that is up to date, and on its stash list an
    /// entry some earlier run left behind. That entry changes the same line of
    /// a note as a later commit, so it no longer fits.
    /// Returns the vault, the remote and the id of the old stash.
    fn vault_with_an_old_stash(name: &str) -> (Scratch, Scratch, String) {
        let dir = vault(name);
        let remote = scratch(&format!("{name}-bare"));
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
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

    /// The text with `\n` line endings. Git for Windows writes the files it
    /// checks out with `\r\n` and commits them with `\n` (`core.autocrlf` is
    /// on there by default), so a file git has written can only be compared
    /// by its text.
    fn text(s: &str) -> String {
        s.replace("\r\n", "\n")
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
            text(&fs::read_to_string(dir.join(STATE)).unwrap()),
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
        assert_eq!(on_remote(&remote, STATE), text(on_disk.trim()));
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

    // ---- The folder a git command runs in (bug: a clone into `~`) ----

    #[test]
    fn a_vault_folder_must_be_a_full_path() {
        assert!(vault_dir("Noteriv/Main").is_err());
        assert!(vault_dir("./x").is_err());
        let home = vault_dir("~/Noteriv/Main").expect("the home folder is known in tests");
        assert!(home.is_absolute() && home.ends_with("Noteriv/Main"), "{home:?}");
        assert!(!home.to_string_lossy().contains('~'), "{home:?}");
        let full = std::env::temp_dir().join("x");
        assert_eq!(vault_dir(&full.to_string_lossy()), Ok(full));
    }

    #[test]
    fn a_clone_to_a_relative_folder_is_refused_and_makes_no_folder() {
        let name = format!("noteriv-relative-{}", std::process::id());
        let r = tauri::async_runtime::block_on(git_clone(GitCloneInput {
            url: "https://example.invalid/a.git".into(),
            dir: format!("{name}/Main"),
            vault_id: None,
        }));
        assert!(r.is_err());
        assert!(!Path::new(&name).exists());
    }

    // ---- The login (bug: the token in the reflog) ----

    #[test]
    fn a_login_reaches_git_through_its_environment() {
        let dir = vault("login-env");
        let login = crate::auth::git_auth_config("https://git.example.com/a/b.git", "alice", "SECRET");
        let seen = run_git(
            &["config", "--get-urlmatch", "http.extraHeader", "https://git.example.com/a/b.git"],
            &dir,
            Some(&login),
        );
        assert!(seen.success, "{}", seen.stderr);
        assert_eq!(seen.stdout.trim_end(), login[0].1);
        // Nothing of it in the repository's own settings.
        let config = fs::read_to_string(dir.join(".git/config")).unwrap();
        assert!(!config.contains("extraHeader"), "{config}");
    }

    #[test]
    fn older_git_gets_the_login_the_way_its_own_dash_c_passes_it_on() {
        let dir = vault("login-legacy");
        let login = crate::auth::git_auth_config("https://git.example.com/a/b.git", "o'neil!", "SECRET");
        let mut cmd = Command::new("git");
        cmd.args(["config", "--get-urlmatch", "http.extraHeader", "https://git.example.com/a/b.git"])
            .current_dir(&*dir)
            .env_remove("GIT_CONFIG_COUNT");
        set_login(&mut cmd, &login, false);
        let seen = run_with_timeout(cmd, Duration::from_secs(30));
        assert!(seen.success, "{}", seen.stderr);
        assert_eq!(seen.stdout.trim_end(), login[0].1);
    }

    fn appimage_env(appdir: &str, vars: &[(&str, &str)]) -> Vec<(&'static str, Option<String>)> {
        let vars: std::collections::HashMap<String, String> =
            vars.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        without_appimage_paths(appdir, |name| vars.get(name).cloned())
    }

    // As the AppImage's start-up script leaves them: its own folders first,
    // and a trailing ":" where the variable was not set before.
    #[test]
    fn git_from_an_appimage_gets_the_systems_paths_back() {
        let a = "/tmp/.mount_NoteriABC";
        let changes = appimage_env(
            a,
            &[
                ("LD_LIBRARY_PATH", &format!("{a}/usr/lib/:{a}/usr/lib/x86_64-linux-gnu/:{a}/lib64/:")),
                ("PATH", &format!("{a}/usr/bin/:{a}/usr/sbin/:/home/me/bin:/usr/local/bin:/usr/bin")),
                ("PERLLIB", &format!("{a}/usr/share/perl5/:{a}/usr/lib/perl5/:")),
                ("PYTHONHOME", &format!("{a}/usr/")),
                ("LD_PRELOAD", "/usr/lib64/libwayland-client.so.0"),
                ("HOME", "/home/me"),
            ],
        );
        assert_eq!(
            changes,
            vec![
                ("LD_LIBRARY_PATH", None),
                ("PATH", Some("/home/me/bin:/usr/local/bin:/usr/bin".to_string())),
                ("PERLLIB", None),
                ("PYTHONHOME", None),
            ]
        );
    }

    #[test]
    fn a_library_path_of_the_users_own_is_kept_in_its_order() {
        let a = "/tmp/appimage_extracted_1234/";
        let changes = appimage_env(
            a,
            &[("LD_LIBRARY_PATH", "/opt/mine/lib:/tmp/appimage_extracted_1234/usr/lib:/opt/other/lib")],
        );
        assert_eq!(changes, vec![("LD_LIBRARY_PATH", Some("/opt/mine/lib:/opt/other/lib".to_string()))]);
    }

    #[test]
    fn only_the_appimages_own_folder_is_left_out() {
        // A folder whose name merely starts the same is someone else's.
        let changes = appimage_env("/tmp/.mount_ab", &[("PATH", "/tmp/.mount_abc/bin:/usr/bin")]);
        assert_eq!(changes, vec![]);
        // Nothing to change outside an AppImage, or with an APPDIR that would
        // match everything.
        for appdir in ["", "/", "relative/dir"] {
            let changes = appimage_env(appdir, &[("PATH", "/usr/bin:/bin"), ("LD_LIBRARY_PATH", "/usr/lib")]);
            assert_eq!(changes, vec![], "{appdir:?}");
        }
    }

    #[test]
    fn a_refused_login_is_reported_as_one() {
        let refused = GitRunResult {
            success: false,
            stdout: String::new(),
            stderr: "fatal: could not read Username for 'https://git.example.com': terminal prompts disabled".into(),
        };
        let message = git_error(&refused);
        assert!(message.starts_with("fatal: Authentication failed for 'https://git.example.com'"), "{message}");
        let other = GitRunResult { stderr: "fatal: repository not found".into(), ..refused };
        assert_eq!(git_error(&other), "fatal: repository not found");
    }

    #[test]
    fn which_git_reads_config_count() {
        assert!(!git_version_reads_config_count("git version 2.24.3 (Apple Git-128)"));
        assert!(!git_version_reads_config_count("git version 2.30.2"));
        assert!(git_version_reads_config_count("git version 2.31.0"));
        assert!(git_version_reads_config_count("git version 2.45.1.windows.1"));
        assert!(git_version_reads_config_count("git version 3.0.0"));
        assert!(git_version_reads_config_count("something else"));
    }

    #[test]
    fn an_ssh_remote_is_reached_over_https_while_a_token_is_saved() {
        let dir = vault("login-ssh");
        let login = crate::auth::git_auth_config("git@gitlab.com:team/notes.git", "", "SECRET");
        git(&dir, &["remote", "add", "origin", "git@gitlab.com:team/notes.git"]);
        let url = run_git(&["ls-remote", "--get-url", "origin"], &dir, Some(&login));
        assert_eq!(url.stdout, "https://gitlab.com/team/notes.git");
        assert_eq!(git(&dir, &["ls-remote", "--get-url", "origin"]).stdout, "git@gitlab.com:team/notes.git");
    }

    /// Every file under `.git` that holds `needle`.
    fn files_holding(dir: &Path, needle: &str) -> Vec<PathBuf> {
        fn walk(folder: &Path, needle: &[u8], found: &mut Vec<PathBuf>) {
            for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
                let path = entry.path();
                if path.is_dir() {
                    walk(&path, needle, found);
                } else if let Ok(bytes) = fs::read(&path) {
                    if bytes.windows(needle.len()).any(|w| w == needle) {
                        found.push(path);
                    }
                }
            }
        }
        let mut found = Vec::new();
        walk(&dir.join(".git"), needle.as_bytes(), &mut found);
        found
    }

    #[test]
    fn sync_takes_a_token_out_of_old_reflog_lines_and_keeps_the_entries() {
        let (dir, _remote, stash) = vault_with_an_old_stash("scrub");
        let head = git(&dir, &["rev-parse", "HEAD"]).stdout;
        // What a pull up to 3.4.0 wrote.
        let line = format!(
            "{head} {head} Test <test@example.com> 1765900000 +0000\tpull --rebase https://oauth2:ghp_SECRET@github.com/u/notes.git main: Fast-forward\n"
        );
        for log in [".git/logs/HEAD", ".git/logs/refs/heads/main"] {
            let mut text = fs::read_to_string(dir.join(log)).unwrap();
            text.push_str(&line);
            fs::write(dir.join(log), text).unwrap();
        }
        let entries = git(&dir, &["reflog"]).stdout.lines().count();
        assert_eq!(files_holding(&dir, "ghp_SECRET").len(), 2);

        assert_eq!(sync(&dir), Ok(true));

        assert_eq!(files_holding(&dir, "ghp_SECRET"), Vec::<PathBuf>::new());
        let reflog = git(&dir, &["reflog"]).stdout;
        assert!(reflog.contains("pull --rebase https://***@github.com/u/notes.git main"), "{reflog}");
        assert!(reflog.lines().count() >= entries, "{reflog}");
        // The stash list is a reflog too, and stays whole.
        assert_eq!(git(&dir, &["rev-parse", "refs/stash"]).stdout, stash);
    }

    #[test]
    fn sync_and_pull_move_origin_along() {
        let dir = vault("tracking");
        let remote = scratch("tracking-bare");
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
        fs::write(dir.join("a.md"), "a").unwrap();
        assert_eq!(sync(&dir), Ok(true));
        assert_eq!(
            git(&dir, &["rev-parse", "origin/main"]).stdout,
            git(&dir, &["rev-parse", "HEAD"]).stdout
        );
        let other = peer(&remote, "tracking-other");
        commit_on(&other, "b.md", "b");
        assert_eq!(pull(&dir), Ok(true));
        assert_eq!(
            git(&dir, &["rev-parse", "origin/main"]).stdout,
            git(&dir, &["rev-parse", "HEAD"]).stdout
        );
    }

    // ---- This device's own files (bug: tabs synced between machines) ----

    const TABS: &str = ".noteriv/workspace.json";
    const LOG: &str = ".noteriv/debug.log";

    /// A second clone of `remote`, the way a machine on an older version
    /// keeps it: plain git, which commits whatever it has.
    fn peer(remote: &Path, name: &str) -> Scratch {
        let other = scratch(name);
        assert!(git(&other, &["clone", &remote.to_string_lossy(), "."]).success);
        git(&other, &["config", "user.email", "other@example.com"]);
        git(&other, &["config", "user.name", "Other"]);
        other
    }

    /// Pull, write `file`, commit everything and push, as such a machine's sync does.
    fn commit_on(dir: &Path, file: &str, text: &str) {
        let pull = git(dir, &["pull", "--rebase", "origin", "main"]);
        assert!(pull.success || remote_branch_missing(&pull), "{}", pull.stderr);
        if let Some(parent) = dir.join(file).parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(dir.join(file), text).unwrap();
        git(dir, &["add", "-A"]);
        assert!(git(dir, &["commit", "-m", &format!("{file}: {text}")]).success);
        assert!(git(dir, &["push", "origin", "main"]).success);
    }

    fn write(dir: &Path, file: &str, text: &str) {
        fs::create_dir_all(dir.join(file).parent().unwrap()).unwrap();
        fs::write(dir.join(file), text).unwrap();
    }

    fn read(dir: &Path, file: &str) -> Option<String> {
        fs::read_to_string(dir.join(file)).ok()
    }

    fn on_remote_or_none(remote: &Path, path: &str) -> Option<String> {
        let r = git(remote, &["show", &format!("main:{path}")]);
        r.success.then_some(r.stdout)
    }

    fn assert_settled(dir: &Path) {
        assert_eq!(unmerged(dir), "");
        assert!(!rebase_in_progress(dir));
        assert!(top_stash(dir).is_none(), "a stash was left: {:?}", top_stash(dir));
    }

    /// A vault whose `.gitignore` does not keep `.trash/` out commits the
    /// trash. The app clears a trashed file only while it has the modified
    /// time its note recorded, so the usual sync, which pulls another
    /// machine's commit before committing this one's, must leave it as it was.
    #[test]
    fn a_committed_trash_file_keeps_its_modified_time_through_a_sync() {
        let dir = vault("trash-mtime");
        let remote = scratch("trash-mtime-bare");
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
        assert!(git(&dir, &["push", "origin", "main"]).success);
        let other = peer(&remote, "trash-mtime-other");

        write(&dir, ".trash/Plan.md", "a trashed plan");
        let when = std::time::UNIX_EPOCH + std::time::Duration::from_millis(1_700_000_000_123);
        fs::File::options()
            .write(true)
            .open(dir.join(".trash/Plan.md"))
            .unwrap()
            .set_modified(when)
            .unwrap();
        commit_on(&other, "other.md", "from the other machine");

        assert_eq!(sync(&dir), Ok(true));
        assert_eq!(read(&dir, "other.md").as_deref(), Some("from the other machine"));
        assert_eq!(on_remote_or_none(&remote, ".trash/Plan.md").as_deref(), Some("a trashed plan"));
        let after = fs::metadata(dir.join(".trash/Plan.md")).unwrap().modified().unwrap();
        assert_eq!(after, when);

        // A trash file in a commit that a pull replays (one whose push did
        // not go through) is written again, and its time changes: seen with
        // git 2 on 2026-12-18. The app then keeps it until it is deleted by
        // hand, and still knows its folder (`trash-utils.ts`).
    }

    /// A vault with a remote, both holding the tabs file and the debug log
    /// the way a vault synced before 3.4.1 does.
    fn vault_that_synced_its_tabs(name: &str) -> (Scratch, Scratch) {
        let dir = vault(name);
        let remote = scratch(&format!("{name}-bare"));
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
        write(&dir, TABS, "{\"tabs\":[\"/home/me/notes/a.md\"]}");
        write(&dir, LOG, "<<<<<<< Updated upstream\n");
        git(&dir, &["add", "-A"]);
        assert!(git(&dir, &["commit", "-m", "tabs"]).success);
        assert!(git(&dir, &["push", "origin", "main"]).success);
        (dir, remote)
    }

    #[test]
    fn device_files_never_reach_a_commit() {
        let dir = vault("device-new");
        let remote = scratch("device-new-bare");
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
        write(&dir, TABS, "mine");
        write(&dir, LOG, "log");
        write(&dir, ".noteriv/bookmarks.json", "{}");
        write(&dir, ".noteriv/trash-info/Plan.md.json", "{}");

        assert_eq!(sync(&dir), Ok(true));

        assert_eq!(on_remote_or_none(&remote, TABS), None);
        assert_eq!(on_remote_or_none(&remote, LOG), None);
        // Nor where trashed files came from: the trash itself stays home.
        assert_eq!(on_remote_or_none(&remote, ".noteriv/trash-info/Plan.md.json"), None);
        assert!(dir.join(".noteriv/trash-info/Plan.md.json").exists());
        // Settings that belong to the vault still travel.
        assert_eq!(on_remote_or_none(&remote, ".noteriv/bookmarks.json").as_deref(), Some("{}"));
        assert_eq!(read(&dir, TABS).as_deref(), Some("mine"));
        assert_eq!(read(&dir, LOG).as_deref(), Some("log"));
        let exclude = fs::read_to_string(dir.join(".git/info/exclude")).unwrap();
        assert!(exclude.contains("**/.noteriv/workspace.json"), "{exclude}");
        // Written once, not on every run.
        assert_eq!(sync(&dir), Ok(true));
        let again = fs::read_to_string(dir.join(".git/info/exclude")).unwrap();
        assert_eq!(again, exclude);
        assert_eq!(git(&dir, &["status", "--porcelain"]).stdout, "");
    }

    /// The app writes the vault's name into a vault that synced for years
    /// (issue 173). Two machines may call it by different names, and neither
    /// name may stop a sync or reach the other.
    #[test]
    fn each_machine_keeps_its_own_name_for_a_vault() {
        const NAME: &str = ".noteriv/vault.json";
        let dir = vault("own-name");
        let remote = scratch("own-name-bare");
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
        assert_eq!(sync(&dir), Ok(true));
        let other = peer(&remote, "own-name-other");
        crate::vault_name::remember(&dir, "Notes");
        crate::vault_name::remember(&other, "Notes at work");

        write(&dir, "one.md", "from the first");
        assert_eq!(sync(&dir), Ok(true));
        write(&other, "two.md", "from the second");
        assert_eq!(sync(&other), Ok(true));
        assert_eq!(sync(&dir), Ok(true));

        assert_eq!(crate::vault_name::saved(&dir).as_deref(), Some("Notes"));
        assert_eq!(crate::vault_name::saved(&other).as_deref(), Some("Notes at work"));
        assert_eq!(read(&dir, "two.md").as_deref(), Some("from the second"));
        assert_eq!(read(&other, "one.md").as_deref(), Some("from the first"));
        assert_eq!(on_remote_or_none(&remote, NAME), None);
        for machine in [&dir, &other] {
            assert_eq!(git(machine, &["ls-files", NAME]).stdout, "");
            assert_eq!(git(machine, &["status", "--porcelain"]).stdout, "");
            assert_settled(machine);
        }

        // Somebody who commits by hand sent theirs: each still keeps its own.
        git(&other, &["add", "-f", NAME]);
        assert!(git(&other, &["commit", "-m", "by hand"]).success);
        assert!(git(&other, &["push", "origin", "main"]).success);
        assert_eq!(sync(&dir), Ok(true));
        assert_eq!(crate::vault_name::saved(&dir).as_deref(), Some("Notes"));
        assert_eq!(sync(&other), Ok(true));
        assert_eq!(crate::vault_name::saved(&other).as_deref(), Some("Notes at work"));
        assert_eq!(on_remote_or_none(&remote, NAME), None);
        assert_settled(&dir);
        assert_settled(&other);
    }

    #[test]
    fn sync_takes_device_files_out_of_the_history_and_keeps_this_copy() {
        let (dir, remote) = vault_that_synced_its_tabs("device-tracked");
        write(&dir, TABS, "this machine's tabs");

        assert_eq!(sync(&dir), Ok(true));

        assert_settled(&dir);
        assert_eq!(on_remote_or_none(&remote, TABS), None);
        assert_eq!(on_remote_or_none(&remote, LOG), None);
        assert_eq!(read(&dir, TABS).as_deref(), Some("this machine's tabs"));
        assert_eq!(read(&dir, LOG).as_deref(), Some("<<<<<<< Updated upstream\n"));
        assert_eq!(git(&dir, &["status", "--porcelain"]).stdout, "");
    }

    // The machines a person uses are rarely updated on the same day. One on
    // an older version keeps committing its own tabs; this one must never
    // stop on them, and keeps its own.
    #[test]
    fn a_machine_on_an_older_version_never_stops_this_one() {
        let (dir, remote) = vault_that_synced_its_tabs("device-old-peer");
        let old = peer(&remote, "device-old-peer-other");
        for round in 0..3 {
            commit_on(&old, TABS, &format!("old machine, round {round}"));
            let mine = format!("this machine, round {round}");
            write(&dir, TABS, &mine);
            write(&dir, "note.md", &format!("edited in round {round}"));

            assert_eq!(sync(&dir), Ok(true), "round {round}");

            assert_settled(&dir);
            assert_eq!(read(&dir, TABS), Some(mine), "round {round}");
            assert_eq!(on_remote(&remote, "note.md"), format!("edited in round {round}"));
            assert_eq!(on_remote_or_none(&remote, TABS), None, "round {round}");
        }
    }

    // A sync whose push did not go through leaves its commit, which took the
    // tabs out, to be replayed by the next pull over the other machine's
    // newer tabs: git stops the rebase there on a modify/delete conflict.
    #[test]
    fn a_replayed_commit_that_took_the_tabs_out_does_not_stop_the_pull() {
        let (dir, remote) = vault_that_synced_its_tabs("device-replay");
        let old = peer(&remote, "device-replay-other");
        exclude_device_files(&dir);
        git(&dir, &["rm", "--cached", "-q", "--", TABS, LOG]);
        write(&dir, "note.md", "a local edit");
        git(&dir, &["add", "-A"]);
        assert!(git(&dir, &["commit", "-m", "not pushed"]).success);
        commit_on(&old, TABS, "old machine's newer tabs");
        write(&dir, TABS, "this machine's tabs");

        assert_eq!(pull(&dir), Ok(true));
        assert_settled(&dir);
        assert_eq!(read(&dir, TABS).as_deref(), Some("this machine's tabs"));
        assert_eq!(read(&dir, "note.md").as_deref(), Some("a local edit"));

        assert_eq!(sync(&dir), Ok(true));
        assert_settled(&dir);
        assert_eq!(on_remote(&remote, "note.md"), "a local edit");
        assert_eq!(on_remote_or_none(&remote, TABS), None);
    }

    #[test]
    fn pull_keeps_this_device_tabs_when_the_other_changed_theirs() {
        let (dir, remote) = vault_that_synced_its_tabs("device-pull");
        let old = peer(&remote, "device-pull-other");
        commit_on(&old, TABS, "theirs");
        commit_on(&old, "from elsewhere.md", "theirs");
        write(&dir, TABS, "mine");

        assert_eq!(pull(&dir), Ok(true));

        assert_settled(&dir);
        assert_eq!(read(&dir, TABS).as_deref(), Some("mine"));
        assert_eq!(read(&dir, "from elsewhere.md").as_deref(), Some("theirs"));
    }

    #[test]
    fn a_clone_leaves_out_the_other_machine_tabs() {
        let (_dir, remote) = vault_that_synced_its_tabs("device-clone");
        let parent = scratch("device-clone-target");
        let target = parent.join("Main");

        assert_eq!(clone_vault(&remote.to_string_lossy(), &target, None), Ok(true));

        assert_eq!(read(&target, TABS), None);
        assert_eq!(read(&target, LOG), None);
        assert_eq!(read(&target, "note.md").as_deref(), Some("hello"));
        let exclude = fs::read_to_string(target.join(".git/info/exclude")).unwrap();
        assert!(exclude.contains("**/.noteriv/debug.log"), "{exclude}");
    }

    // ---- A new vault given a remote that already has notes ----

    /// What the app leaves when a new, empty vault is given a remote in
    /// Settings: `git_init` (a repository and a `.gitignore`), then the remote.
    fn new_vault_for(remote: &Path, name: &str, branch: &str) -> Scratch {
        let dir = scratch(name);
        assert!(git(&dir, &["init", "-b", branch]).success);
        git(&dir, &["config", "user.email", "test@example.com"]);
        git(&dir, &["config", "user.name", "Test"]);
        let init = tauri::async_runtime::block_on(git_init(dir.to_string_lossy().into_owned()));
        assert_eq!(init, Ok(true));
        git(&dir, &["remote", "add", "origin", &remote.to_string_lossy()]);
        dir
    }

    #[test]
    fn a_clone_goes_into_the_empty_folder_a_new_vault_leaves() {
        let (_first, remote) = remote_with_notes("clone-into-new");
        let home = scratch("clone-into-new-home");
        // What creating the vault does before the setup clones into it.
        let target = home.join("Noteriv").join("Main");
        fs::create_dir_all(&target).unwrap();

        assert_eq!(clone_vault(&remote.to_string_lossy(), &target, None), Ok(true));

        assert_eq!(read(&target, "Note.md").as_deref(), Some("from the first machine"));
        assert_eq!(read(&target, TABS), None);
        // The other machine's tabs are gone from the folder; the first sync
        // commits their removal. Nothing else differs from the remote.
        assert_eq!(
            git(&target, &["status", "--porcelain"]).stdout,
            format!("D {TABS}")
        );
        let left_over: Vec<_> = fs::read_dir(&*home).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(left_over, vec![std::ffi::OsString::from("Noteriv")]);
    }

    #[test]
    fn a_clone_into_a_folder_that_holds_notes_is_refused_and_leaves_them() {
        let (_first, remote) = remote_with_notes("clone-into-full");
        let target = scratch("clone-into-full-target").join("Main");
        write(&target, "Mine.md", "already here");

        let result = clone_vault(&remote.to_string_lossy(), &target, None);

        assert!(result.is_err(), "{result:?}");
        assert_eq!(read(&target, "Mine.md").as_deref(), Some("already here"));
        assert!(!target.join(".git").exists());
        assert_eq!(read(&target, "Note.md"), None);
    }

    /// A remote that another machine filled the way the app does.
    fn remote_with_notes(name: &str) -> (Scratch, Scratch) {
        let first = scratch(&format!("{name}-first"));
        assert!(git(&first, &["init", "-b", "main"]).success);
        let init = tauri::async_runtime::block_on(git_init(first.to_string_lossy().into_owned()));
        assert_eq!(init, Ok(true));
        git(&first, &["config", "user.email", "first@example.com"]);
        git(&first, &["config", "user.name", "First"]);
        write(&first, "Note.md", "from the first machine");
        write(&first, "Shared.md", "the remote's text");
        write(&first, TABS, "the first machine's tabs, from before 3.4.1");
        git(&first, &["add", "-A", "-f"]);
        assert!(git(&first, &["commit", "-m", "notes"]).success);
        let remote = scratch(&format!("{name}-bare"));
        assert!(git(&remote, &["init", "--bare", "-b", "main"]).success);
        git(&first, &["remote", "add", "origin", &remote.to_string_lossy()]);
        assert!(git(&first, &["push", "origin", "main"]).success);
        (first, remote)
    }

    #[test]
    fn a_new_vault_given_an_existing_remote_gets_its_notes() {
        let (_first, remote) = remote_with_notes("adopt-sync");
        // `git init` may name the branch otherwise than the remote does.
        let dir = new_vault_for(&remote, "adopt-sync", "master");
        write(&dir, "Mine.md", "written here first");
        write(&dir, "Shared.md", "this machine's text");
        write(&dir, TABS, "this machine's tabs");

        assert_eq!(sync(&dir), Ok(true));

        assert_settled(&dir);
        assert_eq!(current_branch(&dir), "main");
        assert_eq!(read(&dir, "Note.md").as_deref(), Some("from the first machine"));
        assert_eq!(read(&dir, TABS).as_deref(), Some("this machine's tabs"));
        assert_eq!(on_remote(&remote, "Mine.md"), "written here first");
        assert_eq!(on_remote(&remote, "Note.md"), "from the first machine");
        // Both sides had it: this machine's text is committed over the
        // remote's, which stays in the history.
        assert_eq!(on_remote(&remote, "Shared.md"), "this machine's text");
        let history = git(&remote, &["log", "--format=%s", "main"]).stdout;
        assert!(history.lines().any(|s| s == "notes"), "{history}");
        assert!(!git(&remote, &["rev-parse", "--verify", "--quiet", "master"]).success);
    }

    #[test]
    fn a_new_vault_given_an_existing_remote_gets_its_notes_on_open() {
        let (_first, remote) = remote_with_notes("adopt-pull");
        let dir = new_vault_for(&remote, "adopt-pull", "main");

        assert_eq!(pull(&dir), Ok(true));

        assert_settled(&dir);
        assert_eq!(read(&dir, "Note.md").as_deref(), Some("from the first machine"));
        assert_eq!(read(&dir, "Shared.md").as_deref(), Some("the remote's text"));
        assert_eq!(read(&dir, TABS), None);
        assert_eq!(sync(&dir), Ok(true));
        assert_eq!(on_remote_or_none(&remote, TABS), None);
    }

    // ---- Against a real HTTPS server that asks for a login ----
    //
    // Run by hand: NOTERIV_GIT_LIVE_URL (an empty repository on the server),
    // NOTERIV_GIT_LIVE_USER and NOTERIV_GIT_LIVE_TOKEN, plus GIT_SSL_CAINFO
    // for a test certificate, then
    // `cargo test -- --ignored commands_git::tests::live_`.

    fn live() -> Option<(String, GitCredentials)> {
        let url = env::var("NOTERIV_GIT_LIVE_URL").ok()?;
        let username = env::var("NOTERIV_GIT_LIVE_USER").ok()?;
        let token = env::var("NOTERIV_GIT_LIVE_TOKEN").ok()?;
        Some((url, GitCredentials { username, token }))
    }

    #[test]
    #[ignore]
    fn live_sync_over_https_leaves_no_token_in_the_vault() {
        let (url, creds) = live().expect("NOTERIV_GIT_LIVE_* are set");
        let a_parent = scratch("live-a");
        let a = a_parent.join("Main");
        let b_parent = scratch("live-b");
        let b = b_parent.join("Main");

        assert_eq!(clone_vault(&url, &a, Some(&creds)), Ok(true));
        git(&a, &["config", "user.email", "a@example.com"]);
        git(&a, &["config", "user.name", "A"]);
        write(&a, "from a.md", "a");
        write(&a, TABS, "a's tabs");
        assert_eq!(sync_vault(&a, Some("from a".into()), Some(&creds)), Ok(true));

        assert_eq!(clone_vault(&url, &b, Some(&creds)), Ok(true));
        git(&b, &["config", "user.email", "b@example.com"]);
        git(&b, &["config", "user.name", "B"]);
        assert_eq!(read(&b, "from a.md").as_deref(), Some("a"));
        assert_eq!(read(&b, TABS), None);
        write(&b, "from b.md", "b");
        write(&b, TABS, "b's tabs");
        assert_eq!(sync_vault(&b, Some("from b".into()), Some(&creds)), Ok(true));

        assert_eq!(pull_vault(&a, Some(&creds)), Ok(true));
        assert_eq!(read(&a, "from b.md").as_deref(), Some("b"));
        assert_eq!(sync_vault(&a, None, Some(&creds)), Ok(true));
        assert_eq!(read(&a, TABS).as_deref(), Some("a's tabs"));
        assert_eq!(read(&b, TABS).as_deref(), Some("b's tabs"));

        use base64::Engine as _;
        let basic = base64::engine::general_purpose::STANDARD
            .encode(format!("{}:{}", creds.username, creds.token));
        for vault in [&a, &b] {
            assert_eq!(files_holding(vault, &creds.token), Vec::<PathBuf>::new());
            assert_eq!(files_holding(vault, &basic), Vec::<PathBuf>::new());
            assert_eq!(
                git(vault, &["rev-parse", "origin/main"]).stdout,
                git(vault, &["rev-parse", "HEAD"]).stdout
            );
            assert_settled(vault);
        }
        // Without the login the server says no.
        let refused = pull_vault(&a, None).unwrap_err();
        assert!(refused.contains("Authentication failed"), "{refused}");
    }
}
