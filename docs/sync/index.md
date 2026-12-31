---
title: Sync Overview
order: 1
---

# Sync Overview

Noteriv can sync each vault with SelfHost, Git, a folder, WebDAV or S3 storage. SelfHost runs on its own for each connected vault. Git can also run alongside one of the last three.

## Sync Providers

### Notervv SelfHost

Use your own server for encrypted sync between desktop computers and phones. Each vault has a separate key. You can generate device tokens, connect a vault, sync and recover prior versions directly in **Settings → Sync → Notervv SelfHost**. See [SelfHost setup](./selfhost-sync.md).

### Git Sync

Git sync uses the `git` command-line tool to commit and push your vault to a GitHub repository. On the desktop app, Noteriv runs real git operations (fetch, pull, stash, commit, push) in the background. On the mobile app, where a git binary is not available, Noteriv communicates directly with the GitHub REST API to push and pull files.

Git sync is the most robust option for version control. Every change is committed with a timestamp message, so you have a full history of your vault that you can browse, diff, and roll back using standard git tools.

See [Git Sync](./git-sync.md) for desktop setup and details.
See [Mobile Sync](./mobile-sync.md) for mobile-specific behavior, and for WebDAV sync on the phone.

### Folder Sync

Folder sync mirrors your vault to a local folder on your file system. The target folder is typically a directory managed by a cloud storage provider -- Google Drive, Dropbox, OneDrive, or iCloud. The cloud provider's own sync client handles uploading the files to the cloud.

Folder sync is bidirectional by default: files modified locally are copied to the target, and files modified in the target are copied back. Direction can be configured as push-only, pull-only, or two-way.

See [Folder Sync](./folder-sync.md) for details.
See [What Syncs](./what-syncs.md) for choosing which files it carries.

### WebDAV Sync

WebDAV sync connects your vault to any WebDAV-compatible server, such as Nextcloud, ownCloud, or a self-hosted WebDAV endpoint. Noteriv pushes and pulls files over HTTP using the WebDAV protocol. This option is ideal for users who run their own cloud infrastructure and want to avoid third-party services.

WebDAV sync can encrypt the contents of files on your device before they are uploaded (desktop app, after 2.4.13). File and folder names are not encrypted.

See [WebDAV Sync](./webdav-sync.md) for details.
See [What Syncs](./what-syncs.md) for choosing which files it carries.

### S3 Sync

S3 sync connects a vault to a bucket in S3-compatible storage: Amazon S3, Cloudflare R2, Backblaze B2, or a server of your own (desktop app, since 4.11.0). It follows the same rules as WebDAV sync.

See [S3 Sync](./s3-sync.md) for details.

## Auto-Sync

When configured, Noteriv automatically syncs at regular intervals. On desktop the default interval is every 5 minutes. This means changes you make are committed and pushed (git) or copied (folder/WebDAV/S3) without manual intervention.

The auto-sync interval is configurable in Settings under the Sync section. On desktop you can set it to 1, 5, 10 or 30 minutes, or disable it entirely and sync manually.

### Sync on Save

In addition to the interval timer, git sync can be configured to trigger automatically every time you save a file (`Ctrl+S`). This is controlled by the "Auto-sync on save" toggle in the git sync settings panel.

## Manual Sync

You can trigger a sync at any time:

- **Keyboard shortcut**: `Ctrl+Shift+G` runs a full git sync cycle (fetch, pull, commit, push).
- **Sidebar button**: The git sync panel in the sidebar has Sync and Pull buttons.
- **Command palette**: Search for "Sync Now" in `Ctrl+P`.

## Sync Status Indicator

The sidebar displays a colored dot indicating the current sync state:

| Color | Meaning |
|---|---|
| Green | Up to date -- no uncommitted changes, not ahead of remote |
| Yellow | Uncommitted changes -- local modifications that have not been committed |
| Blue | Ahead of remote -- commits exist locally that have not been pushed |

The indicator also shows the current branch name and counts of changes, ahead commits, and behind commits (e.g., "main -- 3 changes -- 1 ahead").

## Conflict Resolution

### Git Sync

Git sync uses `pull --rebase` to integrate remote changes. If a conflict occurs (the same line was modified both locally and remotely), git's standard conflict markers are inserted into the file:

```
<<<<<<< HEAD
Your local change
=======
Remote change
>>>>>>> origin/main
```

You will need to resolve these manually by editing the file and removing the markers. After resolution, the next sync cycle will commit and push the resolved file.

To minimize conflicts, Noteriv stashes any uncommitted local changes before pulling, then pops the stash after the pull completes. This prevents pull failures due to dirty working trees.

### Folder Sync

Folder sync keeps both versions when a file changed on both sides since the last sync. In two-way mode the newer one keeps the note's name and the other is saved next to it as a conflict copy. See [Folder Sync](./folder-sync.md#conflicts).

### WebDAV Sync

WebDAV sync keeps both versions when a file changed on both sides since the last sync. The newer one keeps the note's name and the other is saved next to it as a conflict copy. See [WebDAV Sync](./webdav-sync.md#conflicts). S3 sync does the same.

## Provider Comparison

| Feature | Git | Folder | WebDAV | S3 | SelfHost |
|---|---|---|---|---|---|
| Version history | Full git log | None (overwrite) | None (overwrite) | None (overwrite) | Encrypted revisions |
| Conflict handling | Merge/rebase | Keeps both versions | Keeps both versions | Keeps both versions | Keeps both versions |
| Requires internet | For push/pull | No (local folder) | Yes | Yes | Needs access to your server |
| Setup complexity | Moderate (token) | Low (pick folder) | Moderate (URL/auth) | Moderate (bucket and access key) | Server, device token and vault key |
| Mobile support | Yes (via the provider's API) | No | Yes (since 1.2.0, not encrypted folders) | No | Yes |
| Self-hostable | Yes (any git server) | Yes | Yes | Yes | Yes |
| Choosing what syncs | Through `.gitignore` | Yes (after 2.4.13) | Yes (after 2.4.13) | Yes | Fixed list of supported files |
| Encrypts file contents | No | No | Optional (after 2.4.13) | No | Always, including filenames |

## Settings Location

The Git remote is stored per vault, so each vault can sync to its own repository. The additional sync provider is stored per vault too (after 3.0.0): each vault has its own folder target, WebDAV server or bucket, its own choice of what syncs and its own WebDAV encryption password. They are kept in Noteriv's settings on the device, not in the vault. A vault you have not picked a provider for does not sync with one. See [More Than One Vault on a Device](#more-than-one-vault-on-a-device).

On desktop, sync settings are accessed from:

1. **Sidebar**: The git sync panel at the bottom of the sidebar shows status and has a gear icon for settings.
2. **Settings modal**: Settings > Sync section, where you configure the auto-sync interval, pull-on-open behavior, and additional sync providers (folder, WebDAV, S3). Once a provider is picked, the same section holds the choice of what it syncs and, for WebDAV, the encryption password.

On mobile, sync settings are in the vault settings screen.

## More Than One Vault on a Device

A sync folder holds one vault. Give each vault a target folder or a remote path of its own, such as `/Noteriv/Work` and `/Noteriv/Home`.

Noteriv refuses a vault's first sync with a target folder or remote path that another vault on the same device already syncs with (after 3.0.0). It also refuses one that holds that folder, or is inside it. The status bar names the other vault, and nothing is copied. **Test Connection** refuses it the same way.

A vault that has synced with a folder before is never refused. A vault you have moved, or removed from Noteriv, does not stand in the way of another one. Neither does a vault that no longer syncs with the folder: once its **Provider** is set to **None**, or it has a different folder, the folder is free for another vault.

### Updating from 3.0.0 or Earlier

In 3.0.0 and earlier the folder and WebDAV settings were shared by every vault on the device. A second vault synced with the first vault's folder as soon as it was open when a sync ran, and each vault received the other's notes.

When you update, the shared settings are handed out once:

| Your vaults | What happens |
|---|---|
| One vault | It keeps the settings. Nothing changes |
| Several vaults, and one of them has synced with the folder | That vault keeps the settings. The others start with **Provider** set to **None** |
| Several vaults, and none has synced with the folder yet | The vault that is open keeps the settings. The others start with **Provider** set to **None** |
| Several vaults that have already synced with the same folder | Each keeps the settings and goes on syncing with it. Their notes are already mixed |

If two of your vaults were mixed this way, separate them by hand. Decide which vault the folder belongs to. In the other vault, set **Provider** to **None** or give it a folder of its own. Then delete the notes that do not belong from each vault.

## What Gets Synced

All files in the vault directory are included in sync, with a few exceptions:

- A few files in the `.noteriv/` directory that belong to one device, such as the open tabs: see [This Device's Own Files](./git-sync.md#this-device-s-own-files). The rest of it is synced: bookmarks, plugins, CSS snippets, [fonts](../themes/fonts.md) and more.
- `.trash/` directory: Contains soft-deleted files and is excluded from git sync.
- `.DS_Store` and `Thumbs.db`: Operating system metadata files, excluded via `.gitignore`.
- `*.tmp` files: Temporary files, excluded via `.gitignore`.

Markdown files, canvas files, drawing files, images, PDFs, PDF annotation sidecars, and all other vault content is synced.

The list above is for Git sync. Folder, WebDAV and S3 sync carry a narrower set of files. Notes and other text files always sync. Images and PDFs sync unless you turn them off, audio and video sync only if you turn them on, and other file types never sync. You can also leave folders out, and add the vault's bookmarks, property types and saved layouts. These choices are in the desktop app and were added after 2.4.13. See [What Syncs](./what-syncs.md).

## Security

### Git Tokens

Git authentication uses personal access tokens (PATs) or OAuth tokens. On desktop, the token reaches git as a setting in git's environment for each git command, never in its arguments, so it is not written to the vault's reflog, the git config or the git credential store. See [Authentication](./git-sync.md#authentication). From 2.0.0 up to 3.4.0 the token was part of the address git was called with, and a pull kept it in the vault's reflog.

On mobile, the GitHub token is stored in the app's secure storage, tied to the specific vault configuration.

### WebDAV Credentials

WebDAV username and password are stored in Noteriv's settings file on the device, not in the vault. They are transmitted over HTTPS to the WebDAV server. Ensure your WebDAV server uses HTTPS to prevent credential interception.

On mobile (since 1.2.0), the server address and username are kept with the vault's entry in the app's settings and the password in the app's own storage on the phone. Neither is in the vault, so neither is synced. Disconnecting WebDAV in Settings, or deleting the vault from the app, removes the password.

### S3 Access Key

The secret access key is saved in the system's password store, not in the settings file and not in the vault. It is never sent to the service: each request is signed with it instead. See [Where the Secret Key Is Kept](./s3-sync.md#where-the-secret-key-is-kept).

### WebDAV Encryption

WebDAV sync can encrypt the contents of files on the device before they are uploaded (desktop app, after 2.4.13). File and folder names are not encrypted, and folder sync is not encrypted. Every device needs the same encryption password, and a forgotten password cannot be recovered. The password is stored in Noteriv's settings file on the device, like the WebDAV password, and is not sent to the server. See [Encryption](./webdav-sync.md#encryption).

## Troubleshooting

- **"Sync failed" with no details**: Check that your git remote URL is correct and your token has `repo` scope.
- **Merge conflicts appearing in files**: Resolve the conflict markers manually, save the file, and sync again.
- **Folder sync not detecting changes**: Ensure the target folder is accessible and not locked by another process.
- **WebDAV connection refused**: Verify the server URL includes the protocol (`https://`) and the correct port.
- **WebDAV sync stops with a message about encryption**: The encryption password on this device does not fit the remote folder. See [When a Sync Stops](./webdav-sync.md#when-a-sync-stops).
- **A file is missing on the other side**: Folder, WebDAV and S3 sync only carry the file types and folders you have chosen. See [What Syncs](./what-syncs.md).
