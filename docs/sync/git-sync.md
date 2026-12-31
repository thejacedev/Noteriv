---
title: Git Sync
order: 2
---

# Git Sync

Git sync is Noteriv's primary synchronization method on the desktop app. It uses the system-installed `git` binary to commit your vault changes and push them to a remote git repository — GitHub, GitLab, Gitea/Forgejo, Bitbucket, or a self-hosted server. Every edit is version-controlled, giving you a complete history of your notes that you can browse, diff, and restore at any time.

> **Non-GitHub remotes are newly supported and not yet thoroughly tested.** See [Other Git Remotes](#other-git-remotes) below. GitHub remains the most-tested path; if you sync to another host and hit a problem, please [open an issue](https://github.com/thejacedev/Noteriv/issues) with the host type and the exact error.

## Prerequisites

Git sync requires:

1. **Git installed**: The `git` command must be available on your system PATH. Noteriv calls `git --version` at startup to verify this. On macOS, git ships with Xcode command-line tools. On Linux, install it via your package manager (`apt install git`, `dnf install git`). On Windows, install [Git for Windows](https://git-scm.com/download/win).

2. **A git repository**: Create a repository (public or private) on any git host to hold your vault. Note its HTTPS or SSH URL (e.g., `https://github.com/yourname/notes.git` or `git@gitlab.com:yourname/notes.git`).

3. **Credentials**: For HTTPS, a personal access token with repo read/write scope (on GitHub, generate one at [github.com/settings/tokens](https://github.com/settings/tokens) with the `repo` scope). For SSH remotes, your existing SSH keys are used and no token is needed. See [Other Git Remotes](#other-git-remotes) for per-host details.

## Setup

### New Vault with Git

When creating a new vault in the setup wizard, enable the "Git sync" toggle and paste your GitHub remote URL. Noteriv will create the vault directory, run `git init`, create a `.gitignore` with sensible defaults, set the remote URL, and make an initial commit and push.

### Existing Vault

Open the sidebar and click "Set up Git sync" at the bottom. Enter the remote URL, toggle auto-sync if desired, and click Save. Noteriv initializes a git repository if needed, sets the remote, and the next sync cycle commits all existing files.

### Cloning an Existing Repo

Create a new vault in Noteriv, set the remote URL to an existing repository, and run "Pull" from the sidebar to download all remote files. Alternatively, clone the repository manually with `git clone` and open the directory as a vault.

The first pull or sync of such a vault takes the repository's branch as the vault's history and writes the repository's notes into the folder. A note that is already in the folder stays as it is. If the repository has a note of the same name with other text, the vault's version is committed over it, and the repository's version stays in the history. Up to 3.4.0 that first pull stopped on the `.gitignore` Noteriv had just written into the folder, and every sync after it failed the same way, so the vault stayed empty. This was fixed after 3.4.0.

In the setup, cloning with the default location puts the vault in `Noteriv` in your home folder. Up to 3.4.0 the clone went to a folder named `~` inside the folder Noteriv was started from (on Windows, where it is installed), while the vault pointed at an empty folder in your home folder, so the vault opened empty and sync failed. A clone that fails no longer leaves a vault behind. This was fixed after 3.4.0.

## Sync Cycle

When a sync is triggered (manually or automatically), Noteriv executes the following operations in sequence. This is the core of the sync logic, implemented in `desktop/src-tauri/src/commands_git.rs`.

### 1. Fetch

```
git fetch <remote>
```

Downloads the latest state from the remote repository without modifying local files. This lets Noteriv know what has changed on the remote.

### 2. Pull with Rebase

```
git pull --rebase origin <branch>
```

Integrates remote changes into your local branch using rebase instead of merge. Rebasing replays your local commits on top of the remote changes, resulting in a cleaner linear history without merge commits.

The remote is named `origin`, not given by its address, so git keeps `origin/<branch>` up to date. Up to 3.4.0 a vault with a saved token pulled from the address, so `origin/<branch>` never moved and `git status` in the vault's folder said the vault was ahead by every commit it had pulled.

### 3. Stash Protection

Before pulling, Noteriv checks for uncommitted local changes:

```
git status --porcelain
```

If there are uncommitted changes, they are stashed before the pull:

```
git stash push -m "noteriv-sync-stash"
```

After the pull completes, the stash is popped:

```
git stash pop
```

This prevents pull failures due to a dirty working tree and ensures that your in-progress edits are not lost during sync.

Only a stash that this sync made is popped. Git makes none when the only change is a new note (a file it does not track yet), and an older stash on the list is left alone: Noteriv neither applies nor deletes it. Up to 3.0.7 the pop took such an older stash. When its changes no longer fitted, the file stayed marked as in conflict and every later sync failed; see [Troubleshooting](#troubleshooting).

If the changes cannot be put back after the pull, the sync stops and says so. They stay in git's stash.

The [device's own files](#this-device-s-own-files) are not part of the stash. They are set aside before the pull and put back after it, as they were.

### 4. Stage All Changes

```
git add -A
```

Stages all new, modified, and deleted files. This includes everything in the vault directory except files excluded by `.gitignore` and the [device's own files](#this-device-s-own-files).

### 5. Commit

```
git commit -m "Sync notes 2026-03-20"
```

Creates a commit with a timestamped message. If there are no staged changes (everything is already committed), this step is skipped.

### 6. Push

```
git push origin <branch>
```

Pushes the commit(s) to the remote repository.

The complete cycle -- fetch, pull, stash/pop, add, commit, push -- is designed to be idempotent. Running it when there are no changes is a no-op (the commit step is skipped and the push has nothing new to send).

## Authentication

Git operations that contact the remote (clone, fetch, pull, push) need your token when the remote is reached over HTTPS. Noteriv hands it to git as a setting in git's environment, for that one command:

1. Noteriv makes a Basic `Authorization` header from the username and the token, for the remote's host only (`http.<host>.extraHeader`).
2. It passes that setting to git through `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_0` and `GIT_CONFIG_VALUE_0`, which only programs of your own user account can read.
3. `GIT_TERMINAL_PROMPT=0` is set and credential helpers are turned off, so git never stops to ask for a password.
4. The remote is always named `origin`, never given by an address.

The token is never in git's arguments, in the git config, in a credential helper or in any file in the vault. Git older than 2.31 does not read `GIT_CONFIG_COUNT`; there the same setting goes through `GIT_CONFIG_PARAMETERS`, the variable git's own `-c` option uses.

When the remote does not accept the token, or no token is saved for a remote that needs one, the sync fails with "Authentication failed". Git itself says only that it "could not read Username", because it is not allowed to ask.

From 2.0.0 up to 3.4.0 the token went into the address git was called with (`https://oauth2:<token>@github.com/...`). Git writes the command of a pull into the vault's reflog, so the token was kept in plain text in `.git/logs/HEAD` and `.git/logs/refs/heads/<branch>`, and other programs could read it from the list of running processes. From the version after 3.4.0, each pull and sync also takes such a token out of the vault's reflogs: the address in each line becomes `https://***@github.com/...`. The entries themselves stay, and so does the stash list. A copy of the vault made before that, such as a backup, still holds the old lines; it is safest to treat a token that was used with those versions as seen and replace it.

## Other Git Remotes

> **Status: shipped, but not yet thoroughly tested.** Git sync is no longer GitHub-only — the engine runs the system `git` binary against whatever remote you configure, so any git host should work. This path has had only limited testing. If you hit a problem with a non-GitHub host, please [open an issue](https://github.com/thejacedev/Noteriv/issues) noting the host (GitLab, Gitea/Forgejo, Bitbucket, self-hosted) and the exact error.

Point a vault at any remote in **Settings → Sync → Remote URL** (HTTPS or SSH).

### SSH (no token needed)

If your host already has your SSH keys, use the SSH remote URL and leave the credentials/token field empty:

```
git@gitlab.com:you/notes.git
git@forgejo.example.com:you/notes.git
```

Sync runs non-interactively using your existing SSH agent/keys. Unknown host keys are accepted on first connect, so the first sync to a self-hosted server won't hang. Paired with a self-hosted or LAN remote, this keeps work notes entirely off third-party services.

### HTTPS with an access token

Use the HTTPS remote URL and provide an access token in **Settings → Sync → Git credentials**. The token is combined with a username to authenticate; most hosts expect a specific username:

| Host | Username | Token |
|---|---|---|
| GitHub | *(leave blank — defaults to `oauth2`)* | Personal access token, `repo` scope |
| GitLab | *(leave blank — `oauth2`)* | Personal access token, `read_repository` + `write_repository` |
| Gitea / Forgejo / Codeberg | your login username | Access token |
| Bitbucket | `x-token-auth` | Repository or workspace access token |
| Other / self-hosted | usually your login username | Access / app token |

These scopes are for the desktop app, which runs `git`. The phone app talks to each host's REST API instead and needs a different GitLab scope (`api`); see [Mobile Sync](./mobile-sync.md#generating-a-token).

A blank username defaults to `oauth2` (works for GitHub and GitLab). The token is kept on your device and used only as the HTTPS password; see [Authentication](#authentication). With a token saved, an SSH remote is reached over HTTPS, since a token cannot log in over SSH. A remote on plain `http://` gets no token.

> Token validation (the account avatar) and the repository picker work for GitHub only, since they use the GitHub API. For other hosts, paste the remote URL and credentials manually — they are saved without an online check.

## Auto-Sync

When auto-sync is enabled, Noteriv runs the full sync cycle every 5 minutes by default (configurable in Settings). The auto-sync timer:

1. Checks if a remote is configured.
2. Fetches the latest remote state.
3. Pulls if the local branch is behind.
4. Commits and pushes if there are local changes.

The interval is measured from the completion of one sync to the start of the next, so slow network operations do not cause overlapping syncs.

The auto-sync interval is configured in Settings > Sync > "Auto sync interval". Set it to 0 to disable interval-based auto-sync while keeping the sync-on-save behavior.

## Pull on Open

The "Pull on open" setting (enabled by default) triggers a `git pull` when you open a vault. This ensures you start with the latest version of your notes, especially useful if you edited on another device since your last session.

## Status Indicator

The sidebar displays the current branch name and a colored status dot: green (clean, up to date), yellow (uncommitted local changes), or blue (commits ahead of remote). Next to the dot, counts show the number of uncommitted changes, commits ahead, and commits behind. Status is refreshed every 30 seconds and immediately after each sync.

## Commit Messages

Automatic commits use the format `Sync notes YYYY-MM-DD`. The setup wizard's initial commit uses `Initial commit from Noteriv`. Custom commit messages are not currently supported through the UI.

## Merge Conflicts

If the same file was modified both locally and on the remote, and the changes overlap, git will insert conflict markers:

```
<<<<<<< Updated upstream
The version of the line that was pulled
=======
Your version of the line
>>>>>>> Stashed changes
```

Noteriv does not have a visual merge conflict resolver. To fix a conflict:

1. Open the affected file in the editor.
2. Find the `<<<<<<<`, `=======`, and `>>>>>>>` markers.
3. Edit the file to keep the content you want and remove the markers.
4. Save the file.
5. The next sync cycle will commit the resolved version and push it.

## .gitignore

When Noteriv initializes a new git repository, it creates a `.gitignore` with defaults: `.DS_Store`, `Thumbs.db`, `.trash/`, and `*.tmp`. Edit this file to add exclusions like `node_modules/`, `*.log`, or large binary files.

## This Device's Own Files

Two files in a vault describe the device, not the notes:

| File | Holds |
|---|---|
| `.noteriv/workspace.json` | The tabs, side panels and file list open on this device, with this device's paths |
| `.noteriv/debug.log` | The app's debug log |
| `.noteriv/vault.json` | The vault's name on this device (since 4.10.0), and its icon (since 4.13.0) |

From the version after 3.4.0 Git sync never commits them, so each device keeps its own tabs. Noteriv lists them in the repository's `.git/info/exclude`, which git reads on this device only and never commits. A clone leaves out the copies that came from another device.

Up to 3.4.0 Git sync committed both. Devices then overwrote each other's tabs (a tab from another computer opened as a broken tab, for example a path from Linux on Windows), and the copy a pull had set aside in the stash no longer fitted when it came back, which left `noteriv-sync-stash` entries behind and made the sync fail.

A vault that already has them in its history loses them there at its first sync: that sync commits their removal, and this device's copies stay on disk. A device on an older version keeps committing its own copy until it is updated. Each sync here then takes it out again and keeps this device's copy, and a pull never stops on them. The older device does not stop either, but each time it pulls such a removal while its tabs have changed, it keeps one more `noteriv-sync-stash` entry in `git stash list`: a copy of changes it has already put back. Update every device to end that back and forth. Noteriv never deletes a stash; drop those entries by hand once you have looked at them.

## Security

Tokens are never stored in the git config, in a credential helper, in git's arguments or in any file in the vault; see [Authentication](#authentication). Each git command has a 60-second timeout (30 seconds for non-authenticated commands). The token is kept on this device, outside the vault. The remote's address is in the vault's `.git/config`, without the token.

## Troubleshooting

| Problem | Solution |
|---|---|
| "git: command not found" | Install git and ensure it is on your PATH. |
| "Authentication failed" | Regenerate your token with `repo` scope. Check that the remote URL uses HTTPS. |
| "Permission denied" | Ensure your token has write access to the repository. |
| "Merge conflict" | Open the file, resolve the conflict markers, save, and sync again. |
| "sync failed" on every sync, in a vault that used to sync | Update to 3.0.8 or later. Up to 3.0.7 a pull could apply an old stash and leave a file marked as in conflict (`git status` in the vault's folder lists it under "Unmerged paths"), and no later sync got past that. 3.0.8 syncs such a vault again as it is on disk. If the file still holds conflict markers, resolve them as under [Merge Conflicts](#merge-conflicts). |
| "sync failed" with `noteriv-sync-stash` entries in `git stash list`, or tabs from another computer that do not open | Update every device to the version after 3.4.0. Up to 3.4.0 Git sync committed each device's open tabs (see [This Device's Own Files](#this-device-s-own-files)). The stash entries hold old copies of those tabs, or of your notes; look at them with `git stash show -p` before dropping any. Close a tab that does not open, once. |
| A token in `.git/logs` | From 2.0.0 up to 3.4.0 a pull wrote the token into the reflog. The version after 3.4.0 takes it out at the next pull or sync. Replace the token if the vault's folder was ever copied or shared. |
| "Sync paused: your changes from before the pull could not be put back" | The changes are kept in git's stash. In the vault's folder, `git stash list` shows them and `git stash pop` puts them back; git names the file that is in the way. |
| "Sync timeout" | Check your network connection. Increase the timeout if needed. |
| "Nothing to push" | This is normal -- it means your local and remote are already in sync. |

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+G` | Trigger sync now (fetch + pull + commit + push) |
| `Ctrl+S` | Save file (triggers sync if "Auto-sync on save" is enabled) |
