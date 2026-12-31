---
title: Mobile Sync
order: 5
---

# Mobile Sync

For end-to-end encrypted sync with your own Notervv server, see [SelfHost setup](./selfhost-sync.md). You can set up a phone and a computer using the apps’ settings screens. The desktop app has it since 4.3.0 and the phone app since 1.5.0.

The Noteriv mobile app (iOS and Android, built with React Native and Expo) supports vault synchronization with GitHub, GitLab, Gitea, and Forgejo repositories, and with a WebDAV server (since 1.2.0, see [WebDAV Sync](#webdav-sync)). Most of this page is about the Git providers.

Since 1.5.0, Git sync on the phone downloads only the notes that changed, shows its progress and the last sync, lets you choose how often it runs, gives files the dates of their commits (on Android), and never uploads a note over a change it has not downloaded. Up to 1.4.0 it did none of this.

Since mobile platforms do not have a `git` binary available, the app communicates directly with each provider's REST API to push and pull files. The experience is designed to feel seamless: configure a repository once, then sync it in the background.

## How It Differs from Desktop Git Sync

On the desktop, Noteriv calls the system `git` binary to run standard git commands (fetch, pull, commit, push). On mobile, there is no git binary, so the app uses the provider's repository file and tree APIs to achieve the same result through HTTP requests.

| Operation | Desktop | Mobile |
|---|---|---|
| List remote files | `git fetch` + local tree | `GET /repos/:owner/:repo/git/trees/:branch?recursive=1` |
| Download a file | `git pull` | `GET /repos/:owner/:repo/contents/:path` |
| Upload a file | `git add` + `git commit` + `git push` | `PUT /repos/:owner/:repo/contents/:path` |
| Delete remote file | `git rm` + `git commit` + `git push` | `DELETE /repos/:owner/:repo/contents/:path`, only with **Sync deletions** on (see [Deletions](#deletions)) |
| Authentication | `Authorization: Basic` header that git adds, set in git's environment | `Authorization: Bearer <token>` header |

The trade-off is that mobile sync moves a file at a time (each file that changed takes an API request of its own, see [SHA Caching](#sha-caching)) and does not support advanced git features like branching, merging, or rebasing. It is designed for the common case: syncing a personal vault between your phone and your computer.

## Setup

> **Which builds have this.** GitLab, Gitea and Forgejo sync needs version 1.1.0 of the app or later. Google Play and the APK kept in the repository have 1.1.0. Version 1.0 connects to GitHub only; if the App Store still shows 1.0, its update to 1.1.0 is on the way.

### Connecting GitHub

1. Open the Noteriv mobile app and go to Settings (gear icon).
2. Scroll to **Git Sync** and tap **Connect GitHub**.
3. Paste a personal access token with the `repo` scope and tap **Connect**.
4. Pick the repository from the list and tap **Connect & Sync**.

The first-start setup offers the same GitHub steps. For any other provider, tap **Skip & Create** there and connect it in Settings afterwards.

### Connecting GitLab, Gitea or Forgejo

1. Open Settings and scroll to **Git Sync**. The form is under the **Connect GitHub** button.
2. Choose **GitLab** or **Gitea / Forgejo**. This tells the app which API to speak, so it also works for a server of your own whose host name does not contain "gitlab", "gitea" or "forgejo".
3. Enter the HTTPS clone URL of the repository:
   - `https://gitlab.com/you/notes.git`
   - `https://git.example.com/group/subgroup/notes.git`

   The `.git` ending and a trailing slash are optional. The address of a page inside the project (one that contains `/-/`) does not work. An SSH address (`git@host:you/notes.git`) is read as `https://host/you/notes`, because the phone has no SSH.
4. Enter an access token (see below for the scope each provider needs).
5. Tap **Save & Sync Remote**.

Before anything is saved the app asks the server about the repository. If the address, the token or the token's scope is wrong, the reason is shown under the form and nothing is saved. A repository with no commits yet is fine: the first sync uploads your notes into it. The app syncs the repository's default branch, whatever it is called.

### Generating a Token

**GitHub**

1. Go to [github.com/settings/tokens](https://github.com/settings/tokens) on your computer or phone browser.
2. Click "Generate new token (classic)".
3. Give it a descriptive name like "Noteriv Mobile".
4. Select the `repo` scope (full control of private repositories).
5. Generate the token and copy it.

Fine-grained tokens are also supported as long as they have read and write access to the repository's contents.

**GitLab**

1. Open the personal access tokens page: [gitlab.com/-/user_settings/personal_access_tokens](https://gitlab.com/-/user_settings/personal_access_tokens), or the same path on your own server.
2. Add a new token and select the **`api`** scope.
3. Create the token and copy it.

The phone app reads and writes notes through the GitLab REST API, and only the `api` scope allows both. The scopes the [desktop app](./git-sync.md#https-with-an-access-token) uses, `read_repository` and `write_repository`, are for git over HTTPS; the API refuses a token that has only those with `403`. A `read_api` token can download notes but never upload them.

**The role matters as much as the scope.** The token also has to be allowed to push to the repository's default branch, and GitLab protects that branch in a new project:

| Token | Role | Private repository, protected branch |
|-------|------|--------------------------------------|
| Personal access token | your own role in the project (Owner for your own repository) | syncs |
| Project or group access token | Maintainer or Owner | syncs |
| Project or group access token | Developer | reads, cannot write (it can once Developers are allowed to push, under **Settings > Repository > Protected branches**) |
| Project or group access token | Reporter | reads, cannot write |
| Project or group access token | Guest | cannot read a private repository at all |

A project or group access token gets its role in the form that creates it, next to the scopes. Choose **Maintainer** there. A token with the `api` scope and a lower role is the usual reason a GitLab repository "does not sync": versions 1.1.0 and 1.2.0 accept such a token when you connect and then report a `403` on every sync. Version 1.3.0 and later check the role when you connect and say which one the token has.

**Gitea / Forgejo**

Create an access token under **Settings > Applications** with read and write access to repositories.

### Your Own Server and Certificates

- The address has to start with `https://`. The Android app does not make plain `http://` connections.
- A certificate from a public authority (Let's Encrypt, for example) needs nothing extra.
- A certificate signed by a private or company authority has to be trusted by the phone first. On Android, install the authority's CA certificate under **Settings > Security > Encryption & credentials > Install a certificate > CA certificate** (the path differs a little between manufacturers). On iOS, install the profile and then switch it on under **Settings > General > About > Certificate Trust Settings**. Noteriv trusts the authorities you install this way; it never skips the certificate check.

### Token Storage

The token is stored in the app's per-vault configuration. It is associated with a specific vault, so different vaults can use different tokens and different repositories.

## Sync Operations

### Pull

The pull operation downloads files from GitHub to the local vault:

1. **Detect default branch**: Queries `GET /repos/:owner/:repo` and reads the `default_branch` field (usually `main`).
2. **See where the branch is**: Queries `GET /repos/:owner/:repo/git/ref/heads/:branch` (`/branches/:branch` on Gitea and Forgejo, `/repository/branches/:branch` on GitLab) for the commit the branch is at. If it is the commit the last pull went through, and every note that pull left is still on the phone, nothing changed on the remote since: pull stops here, and only dates the files still waiting for their dates (step 8). See [The Last Commit](#the-last-commit).
3. **Get remote tree**: Queries `GET /repos/:owner/:repo/git/trees/:commit?recursive=1`, with the commit of step 2, to get a flat list of all files in the repository, including their paths, types, and SHA hashes. Gitea and Forgejo give the tree 1,000 entries at a time, folders counted, and GitLab 100; the app reads every page, all from the same commit. A list the server gives only part of, there or on GitHub, ends the sync with an error: read as the whole list, it would look as if the notes left out were deleted on the remote.
4. **Filter files**: Keeps only blob (file) entries that are Markdown files (`.md` or `.markdown`) and are not inside the `.noteriv/` directory.
5. **Compare with the last sync**: A note the remote still lists under the SHA it had at the last sync is not downloaded (see [SHA Caching](#sha-caching)). If the phone's copy has not changed since either, it is skipped; if it has, push uploads it.
6. **Download the other files**: For files that are new or changed on the remote, or that have no SHA recorded yet, calls `GET /repos/:owner/:repo/contents/:path?ref=:commit` to retrieve the file content (base64-encoded) and decodes it. A copy on the phone that has not changed since the last sync is replaced; if both sides changed, the remote's version is written beside the phone's as a conflict copy (`Plan (conflict 2026-12-26).md`, and `Plan (conflict 2026-12-26 2).md` for another one on the same day), and the phone's then goes up with the push like any other edit. Each note is first written whole under a temporary name, and then takes the place of the old one. If the phone cannot save it, as when it has no room left, the note stays as it was, the sync says so, and the next one tries again.
7. **Delete removed files**: Local files that no longer exist on the remote (excluding `.noteriv/` and `.trash/`) are deleted from the device.
8. **Date the downloaded files**: On Android, files written in step 6, and files still waiting for their dates, get the dates of their commits. See [File Dates](#file-dates).

### Push

The push operation uploads local files to GitHub:

1. **List local changes**: Scans the vault for Markdown files whose text is not what the phone and the remote last agreed on: notes made or edited on the phone, and with **Sync deletions** on, notes deleted or renamed in the app (see [Deletions](#deletions)). If there are none, push stops here, without a request. A note the phone has not changed is not sent even where the remote has changed it since: pull takes that change, and sending the phone's older copy would undo it.
2. **Get remote tree**: Same as pull -- fetches the full remote tree to know which files exist and their SHA hashes.
3. **Compare with remote**: A changed note the remote still lists under the SHA it had at the last sync has the text of the last sync there, so it is uploaded over it with nothing downloaded. Any other note the remote has is downloaded and compared, and skipped if they match. If the remote has a text the phone has not had yet, because it was changed after the pull or the pull could not get it, nothing is uploaded over it: the next pull takes it, and keeps both versions.
4. **Upload new/changed files**: For files that are new or have different content, calls `PUT /repos/:owner/:repo/contents/:path` with the base64-encoded content, the branch, the existing SHA (for updates) or no SHA (for new files), and a commit message. The SHA the remote gives the uploaded text is recorded for the next sync.
5. **Delete what was deleted here**: With **Sync deletions** on, calls `DELETE /repos/:owner/:repo/contents/:path` for each note deleted or renamed in the app, if the remote still has the text it had here.

Each `PUT` request creates an individual commit on the remote with the message "Sync from Noteriv Mobile". This means a push of 10 modified files creates 10 separate commits. While this is noisier than the desktop's single-commit approach, it ensures each file change is tracked independently.

### Full Sync

The `sync()` function runs a pull followed by a push:

1. Pull all remote changes to local.
2. Push all local changes to remote.

This order (pull first) ensures that remote changes are downloaded before local changes are uploaded, reducing the chance of overwriting a remote file that was updated on another device. A note changed on the remote after the pull, for instance while the phone asks for dates, is left for the next pull, since push sends only what changed on the phone, and never over a text the phone has not had. Before, push sent the phone's copy over it, changed or not, and the change made elsewhere was lost from the latest version of the note. The same happened after a pull that failed: the push ran all the same.

### Deletions

A note deleted on the remote is deleted on the phone, unless it was edited on the phone since the last sync; then it is kept, and push sends it back.

A note you delete in the app (it goes to the vault's `.trash`) is decided by **Settings > Git Sync > Sync deletions**, in versions after 1.5.0:

- **Off** (the default): the note comes back from the remote on the next sync, and one you rename comes back under its old name beside the new one. The remote keeps every note the phone ever synced with it.
- **On**: push deletes the note on the remote too, in a commit of its own. A note you rename, or that is in a folder you rename, is deleted under its old name, once the remote has it under the new one. If the upload is refused, the old name stays on the remote until one is taken.

Only what is deleted or renamed in the app is sent. The app writes it down at that moment, in `.noteriv/deleted.json` in the vault, with a hash of the note's text. A note that is missing for any other reason comes back from the remote, whichever way the setting is: one the phone had no room for, one the system failed to list, one lost because the app was closed while it saved, and one removed outside the app, which the app cannot tell from a lost one.

A note is deleted on the remote only if the remote still has the text it had here:

- A note changed on another device comes back with the change. The request also names the version it deletes (the SHA on GitHub, Gitea and Forgejo, `last_commit_id` on GitLab), so the server refuses it when a change lands in the last moment.
- A note you edited and then deleted before the edit was synced comes back as the remote has it. Delete it again to delete it there too.
- A note made again under the same name, or restored from the trash, before the next sync is not deleted. A note from a folder is restored to the vault's own folder, so the one in the folder comes back beside it.
- The server is asked once for each note. If it refuses, or the answer is lost and the note is still there, the note comes back. When the server says it got too many requests, the notes that are left wait for the next sync. So do all of them while the phone has no connection, or no room to save what it did.

The setting is for the app, not for one vault, and it does not change what happens to deletions made on the remote. It counts from the moment you turn it on: notes deleted before that come back, and turning it off and on again forgets the deletions still waiting, in every vault. A [Fresh Clone](#fresh-clone) forgets them too. A note deleted on both sides is forgotten, whichever way the setting is.

Syncthing has no switch of its own for this: there it is what the folder type decides. **Sync deletions** on is close to what a Send & Receive folder does, for what you delete in the app. Off is close to a Receive Only folder for deletions, except that the note comes back by itself, without **Revert Local Changes**.

## Auto-Sync

When a Git remote is configured, the mobile app runs a full sync cycle 5 seconds after the last one ended. The auto-sync timer starts when you open a vault and stops when you leave the vault or close the app.

To sync less often, tap **Auto-sync** in **Settings > Git Sync** and pick every 30 seconds, every minute, every 5 or 15 minutes, or every hour. The time counts from the end of the last sync, one you start with **Sync Now** included. It is checked every 5 seconds, so a sync may start up to 5 seconds sooner. Changes made on the phone go up with the next sync, so a longer time means they reach the remote later. **Off** stops the automatic syncs: the vault is still pulled when it opens (after the sync of another vault, if one is still running), and synced when you tap **Sync Now**. The choice is the same for every vault, and is kept when the app is closed.

The sync is non-blocking -- it runs in the background while you continue editing. If a sync cycle fails (network error, token expired), it does not interrupt your workflow, and the next cycle will retry.

### Progress and Last Sync

**Settings > Git Sync** shows what a running sync is doing, with a bar for how far it has got: asking the server for its files, getting changes (each note on the server), sending changes (each note on the phone), and getting the [dates](#file-dates) of notes. Between syncs it says it is waiting for the next one. The **Sync Now** button waits while a sync runs, the automatic ones included.

Below that is the **Last sync**: when it ended ("Today, 14:05", or the date for another day) and what it did, or the first thing that went wrong, in red. When the last sync failed, the time of the last one that ended without errors is shown too. Each vault keeps its own, and it is kept when the app is closed.

The notes list says where the vault stands beside its count of items, with an icon: **Up to date** when the last sync ended without errors, **Sync failed** when it did not, and **Syncing** with how far the stage has got while a sync runs. A sync shows there once it has taken more than two seconds: the syncs every few seconds that have nothing to do end sooner, and do not make it flicker. Tapping it opens Settings.

## Fresh Clone

The "Fresh Clone" button in sync settings takes every note anew from GitHub, whatever the phone has:

1. **Download**: Every note in the repository is downloaded and takes the place of the phone's. Changes you have not synced are lost. Pictures and other files are downloaded when the phone does not have them, up to 25 MB each.
2. **Clear the rest**: Once every note is here, notes that are not on GitHub go to the trash. If one could not be downloaded, they stay.
3. **Date them**: On Android, each downloaded file gets the dates of its commits. See [File Dates](#file-dates).

Pictures and other files already on the phone stay as they are: Git sync sends only notes, so the phone may have the only copy. If the connection is lost on the way, the notes not downloaded yet keep their text and the next sync goes on as usual.

Up to version 1.4.0 Fresh Clone deleted everything in the vault first, pictures included, and could not download pictures again.

Fresh Clone is useful when:

- Your local vault has become corrupted or out of sync.
- You want to start fresh on a new device.
- You accidentally deleted files locally and want to restore from the remote.

The app asks before it starts.

## File Dates

A file the app downloads is new to the phone, so without more it would look made and changed at the moment of the download, and after a Fresh Clone every note would have the same date in the **Modified** and **Created** sort orders. On Android the app gives each file it writes from the remote, in a pull or a Fresh Clone, the times of its commits instead:

- its **modified** time becomes the date of the last commit that changed it, unless it is older on the phone, or the note was edited on the phone after sync wrote it;
- the time it was **made** becomes the date of the first commit that has it, unless the file is older on the phone. The **Created** orders take this time (see [Created Dates](../mobile/features.md#created-dates)).

A time is only ever moved earlier, so a note made on the phone keeps its own times, which are a little earlier than the commits that uploaded it. A note edited while sync asks for its dates keeps the time of the edit as its modified time.

The dates are author dates, so a rebase keeps them. They are taken in the order of the commits: the newest commit gives the modified time and the oldest the time it was made, so a commit made on a computer with a wrong clock somewhere in between does not move them. Dates before 1970 or more than a day in the future are skipped. A note's history starts at the commit that gave it its current name, so a renamed note gets the date of the rename. From GitHub and GitLab, a file with more than 1,000 commits gets the oldest date among its last 1,000.

From GitHub the dates come from the GraphQL API, one request for every 20 files, and more for files with over 100 commits. From Gitea and Forgejo they come from the commits API, one request for each file, and two for a file with more than 50 commits. From GitLab they come from the commits API too, one request for every 100 commits of a file, so one for most notes. On iOS no dates are asked for, and files keep the time they were downloaded.

Files wait for their dates in a list kept in `.noteriv/sync-state.json`, beside the record of what was last synced, and saved with it before the server is asked. A file leaves the list once the server has given its whole history, or said it has no commits, or once it is gone from the phone. A file the server could not answer for stays on the list without any of its dates, and is asked about again on a later sync: after 15 minutes, then twice as long each time, up to once a day. A request that gets no answer in 30 seconds counts as failed. Files are asked about 20 at a time, and each 20 get their dates and leave the list before the next are asked about; one sync asks about 200 files at most, and the next syncs go on with the rest. So the first sync of a large vault still ends soon, the dates show as they come, and a failed request, or the app being closed in the middle of a sync, loses no dates.

Notes that an earlier version of the app downloaded have the time of the download. On the first sync with a remote and branch that keeps the list, every note already in step with the remote goes on it. So does a note with changes of its own that are not pushed yet, or in conflict, which gets only the date of its first commit.

If the vault also syncs with WebDAV, that sync sees that only the times of these notes changed, and does not upload them again.

## SHA Caching

Git names the content of every file by its SHA, and the tree lists that SHA for every file. `.noteriv/sync-state.json` keeps, for every note, the SHA of the text the phone and the remote last agreed on, beside a hash of that text. A note the remote lists under the same SHA, whose copy on the phone still has the same hash, is unchanged on both sides, and neither pull nor push downloads it. So a sync that reads the tree makes a request for each note that changed, not for every note. The tree takes a request for every 1,000 entries on Gitea and Forgejo, and for every 100 on GitLab, and a sync with nothing to do does not read it at all (see [The Last Commit](#the-last-commit)).

The SHA kept is the one the server gave with the text the phone downloaded or uploaded, so it always names the text the phone has. GitLab does not give one for what the phone uploads, so the next sync downloads such a note once more. A state saved by a version of the app that did not keep SHAs has none, and the first sync after the update downloads every note once.

Before the app kept them, every sync downloaded every note twice, once to pull it and once to see whether push had anything to send. With a few hundred notes a sync took minutes on a phone, and as the next one starts 5 seconds after, the app seemed to be syncing all the time.

## The Last Commit

`.noteriv/sync-state.json` also keeps the commit the branch was at when a pull last went through every note on the remote without an error. While the branch is still at that commit, nothing changed on the remote, and the phone still has what that pull left (unless a note is gone from the phone: pull reads the tree then, and the note comes back from the remote; one that push is to delete there, with [Sync deletions](#deletions) on, does not count as gone, and a note deleted on both sides is forgotten). A note the app's file list does not show, in a folder whose name starts with a dot (such as a `.trash/` committed from a desktop) or with an upper-case extension (`Plan.MD`), is looked for where pull put it, and counts as still on the phone. A pull then has nothing to get, and push has nothing to send unless a note changed on the phone, which the phone sees without asking. So a sync with nothing to do is one request, and one more for the default branch when the vault names none; before, it read the tree twice, once for pull and once for push.

The commit is asked for first, and the tree and the notes are then read as they are at that commit. A commit made meanwhile moves the branch on, and the next sync takes it. Every request says `Cache-Control: no-cache`: GitHub lets a client keep an answer for a minute, and Android does, so a sync would otherwise see the remote as it was up to a minute ago, take a note it had just uploaded for one deleted there, and write over a change made since. A pull with an error keeps no commit, so the next sync reads the tree again and retries the notes it could not take. A push makes commits too: the sync after one reads the tree once more, and finds nothing to download. A state saved by a version of the app that did not keep the commit has none, and a server that does not say which commit the branch is at gets its tree read on every sync, as before.

## Base64 Encoding

The GitHub Contents API transmits file content as base64-encoded strings. The mobile sync includes custom base64 encode and decode functions that work in the React Native JavaScript runtime (Hermes). These functions handle UTF-8 content correctly, using `encodeURIComponent` / `decodeURIComponent` for the encoding bridge.

The encoder uses the native `btoa` function when available (polyfilled in most React Native environments) and falls back to a manual implementation for environments where it is not present.

## Error Handling

Each file operation (download, upload) is wrapped in a try-catch block. Errors for individual files are collected into an `errors` array in the `SyncResult`:

```typescript
interface SyncResult {
  pulled: number;   // files downloaded
  pushed: number;   // files uploaded
  errors: string[]; // error messages for failed operations
  unreachable?: boolean; // the server could not be reached, and the sync stopped there
}
```

If a single file fails because of the server's answer (e.g., a 404 for a file that was deleted between tree fetch and content fetch), the sync continues with the remaining files. The total pulled/pushed counts and any error messages are available for display in the UI.

Every request has 30 seconds to be answered in full. One that is not fails with "The server did not answer in time.", so a connection that stops answering, as a phone's can when it moves between networks, cannot hold the sync forever, nor the syncs waiting for their turn behind it.

A request that gets no answer at all is different: the next ones would get none either. When the phone cannot reach the server (no network, a server name that could not be looked up for a moment, a connection refused or cut), the sync stops at that file, with one error: "Could not reach the server: ..." and what the phone said. It does not send changes or ask for dates either. What it did before that is kept, and the next sync goes on from there. A note that takes longer than 30 seconds is different again: a long note on a slow connection can take that long, and the notes after it should still sync. So the app then asks the server something small. If that gets no answer either, the server has stopped answering, and the sync stops. If it does, the sync goes on with the next note, and tries this one again on the next sync. Five notes in a row that take too long end the pull or the push they are in, but changes made on the phone are still sent after such a pull. Before this, a phone that lost its connection for a moment went on to ask about every other note, each failing in turn, and the sync ended with hundreds of errors.

## Rate Limiting

The GitHub API has rate limits:

- **Authenticated requests**: 5,000 per hour.
- **Contents API**: Each file download or upload counts as one request.
- **GraphQL API**: The [file dates](#file-dates) take one request per 20 files waiting for their dates, for at most 200 files a sync. GraphQL has a limit of its own, 5,000 points per hour, and each of these requests costs about one point.

A sync with nothing to do makes one request, for the commit the branch is at (see [The Last Commit](#the-last-commit)), and one more for the default branch when the vault names none. A sync with changes reads the tree, in pull when the remote changed and in push when the phone did, plus one request for each note that changed: a download for a note changed on the remote, an upload for one changed on the phone, and both for one changed on both sides. The first sync of a vault, or the first after updating from a version of the app that did not keep [SHAs](#sha-caching), downloads every note once: 500 requests for 500 notes.

When the server says it got too many requests (`429`, or GitHub's `403` with a `Retry-After` header or no requests left), the sync stops there with one error instead of asking about every other note, and the next one tries again. If you see it often, increase the sync interval or reduce the number of files being synced.

## Skipped Paths

The following paths are excluded from sync:

- **`.noteriv/`**: Application configuration directory. Contains vault settings, themes, and other metadata that should not be synced.
- **`.trash/`**: Soft-deleted files. Kept locally for recovery but not synced to remote.

All other files participate in sync.

## WebDAV Sync

> **Which builds have this.** WebDAV sync is in the mobile app after version 1.1.0. Version 1.1.0 and earlier sync with Git providers only.

The mobile app can sync a vault with a folder on a WebDAV server: Nextcloud, ownCloud, a NAS, or any other server that speaks WebDAV. It follows the same rules as the desktop app's [WebDAV Sync](./webdav-sync.md) and uses the same layout on the server, so a phone and a computer can share one remote folder.

It is separate from Git sync. A vault can be connected to both, but on the phone the two do not agree about deletions: Git sync on mobile deletes from the repository only what you delete in the app, with [Sync deletions](#deletions) on, and downloads again any other note that is missing on the phone. A note deleted on another device over WebDAV therefore comes back, and WebDAV then carries it to the other devices again. Use one of the two for a vault on the phone if deletions matter to you.

### Setting It Up

1. Open Settings and scroll to **WebDAV Sync**.
2. Enter the server address. For Nextcloud it is `https://cloud.example.com/remote.php/dav/files/your-name`. The [desktop page](./webdav-sync.md#server-specific-setup) lists the address for other servers.
3. Enter the username and password. Where the server offers app passwords, use one.
4. Enter the remote folder, for example `/Noteriv`. To share notes with the desktop app, enter the same server address and the same remote folder as on the computer.
5. Tap **Save & Sync**.

Before anything is saved the app asks the server. If the address, the username or the password is wrong, the reason is shown under the form and nothing is saved. A remote folder that does not exist yet is created.

The address has to start with `https://`. The Android app does not make plain `http://` connections. A certificate from a private authority has to be trusted by the phone first: see [Your Own Server and Certificates](#your-own-server-and-certificates).

### Client Certificates (Android)

> **Which builds have this.** Client certificates are in the Android app since version 1.3.0. Version 1.2.0 and earlier cannot show one, and neither can the iOS app.

Some people put their server behind a second lock: besides the password, the server (or the proxy in front of it) only talks to a device that shows a certificate it knows. This is often called a client certificate or mutual TLS. Most servers do not ask for one, and then there is nothing to set up here.

1. Install the certificate on the phone, if it is not there yet: **Settings > Security > Encryption & credentials > Install a certificate > VPN & app user certificate** (the path differs a little between manufacturers), then pick the `.p12` or `.pfx` file and enter its password. This is the same certificate a web browser on the phone offers for the server.
2. In Noteriv, open Settings and scroll to **WebDAV Sync**.
3. Tap **Choose** next to **Client certificate** in the form, or the **Client certificate** row of a vault that is already connected. Android shows its own list of installed certificates. Picking one there is also what allows Noteriv to use it.
4. Tap **Save & Sync**. A vault that is already connected syncs at once, and the line under the address says whether the server accepted the certificate.

The certificate is remembered for the vault and shown only to the server of that vault's WebDAV address. It is never shown to another server, and Git sync never shows it. Noteriv does not copy the certificate or its key: both stay in Android's store, and removing the certificate there, or tapping the row and choosing **Remove**, ends its use.

### What Syncs

Notes, images and PDFs: the file types the desktop app syncs when nothing else is chosen ([What Syncs](./what-syncs.md)). The choice of what syncs that the desktop app offers is not on the phone yet. Files of other kinds are left alone on both sides: they are never uploaded, downloaded or deleted.

The app's own folders, `.noteriv/` and `.trash/`, are never synced.

### When It Syncs

- When the vault opens.
- Once a minute while the app is open.
- When the app leaves the foreground and when it comes back.
- When you tap **Sync Now** in Settings.

A server that cannot be reached is tried again a minute later. Nothing is lost meanwhile: the next sync that gets through carries everything that changed.

### Edits, Deletions and Conflicts

The rules are the desktop app's, described in full on the [WebDAV Sync](./webdav-sync.md) page:

- A note changed on one device replaces the older copy on the others.
- A note changed on two devices is kept twice: the newer version keeps the name, and the other is saved beside it as `Note (conflict 2026-11-21 14-30-05).md`, on every device.
- A note deleted on another device is moved to the phone's trash, where it can be restored.
- A note that was edited on one device and deleted on another is kept.
- The first sync deletes nothing. Notes that are the same on the phone and on the server are left as they are, and a note that differs is kept twice.
- A vault that is suddenly empty never empties the server. The notes are downloaded again.

### What It Cannot Do Yet

- **Encrypted folders.** A remote folder the desktop app [encrypted](./webdav-sync.md#encryption) cannot be read on the phone. The app recognises it and refuses to sync, with "This remote folder is encrypted", so readable notes are never written beside encrypted ones.
- **Plain `http://`** on Android, as above.
- **Redirects.** If the server answers with a redirect, the app stops and shows the address the server pointed to. Enter that address instead.
- **Two vaults in one folder.** A second vault on the phone is not allowed the remote folder another vault already syncs with, or a folder inside it: their notes would be mixed.
- **Client certificates on iOS.** A server that asks for a client certificate can be used from the Android app only (since 1.3.0, see [Client Certificates](#client-certificates-android)).

### Troubleshooting WebDAV

| Message | What to do |
|---|---|
| "The server rejected the username or password (HTTP 401)" | Check both. On Nextcloud with two-factor sign-in, an app password is required. |
| "Could not reach the server" | The phone is offline, the address is wrong, it starts with `http://`, or the certificate is not trusted by the phone. |
| "The remote folder was not found on the server (HTTP 404)" | The folder was removed on the server and could not be created again. Check the remote folder in Settings. |
| "The server asks for a client certificate, and none is chosen for this vault" (Android, since 1.3.0) | The server only talks to devices that show a certificate. Install it on the phone and choose it under **Client certificate**: see [Client Certificates](#client-certificates-android). |
| "The client certificate ... is no longer on this phone" | The certificate was removed in Android's settings, or the app's permission for it was taken back. Tap the **Client certificate** row and choose it again. |
| "The server did not accept the client certificate" | The server does not know this certificate, or it has expired. Choose the right one, or install a new one. |
| "This remote folder is encrypted" | The folder was encrypted from the desktop app. Use a remote folder that is not encrypted for the phone. |
| "The server listed a different folder than the one asked for" | The server address is not the WebDAV address itself, or a proxy in front of the server rewrites it. |
| "1 file could not be synced" | The message names the file and the reason. The other files were synced, and this one is tried again at the next sync. |

## Limitations

These are the limits of Git sync on mobile. The limits of WebDAV sync are listed [above](#what-it-cannot-do-yet).

- **Supported providers**: Mobile sync supports GitHub, GitLab, Gitea, and Forgejo. GitLab and Gitea/Forgejo can use self-hosted instances when their HTTPS clone URL is entered in Settings. Bitbucket and arbitrary Git servers are not supported.
- **Fresh Clone is GitHub only**: for GitLab and Gitea/Forgejo, a new device gets its notes from the first sync instead.
- **No merge/rebase**: If the same file is modified both locally and remotely, the last writer wins. There are no conflict markers or merge logic on mobile.
- **Individual commits per file**: Each pushed file creates its own commit, resulting in verbose commit history.
- **Markdown files only for pull**: The pull operation filters to `.md` and `.markdown` files. Other file types (images, PDFs, canvases) are not pulled unless using Fresh Clone.
- **No branch support**: Mobile sync always operates on the repository's default branch. You cannot switch branches or create pull requests from the mobile app.
- **No offline queue**: If the device is offline, the sync cycle fails silently. Changes are not queued and retried -- they will be pushed on the next successful cycle.
- **No binary file support in regular sync**: Binary files (images, PDFs) are not synced in regular push/pull cycles. Use Fresh Clone to download all file types.

## Troubleshooting

| Problem | Solution |
|---|---|
| "Invalid GitHub remote URL" | Check that the URL follows the format `https://github.com/owner/repo`. |
| "Failed to get repo info: 401" | Your token is invalid or expired. Generate a new one. |
| "Failed to get repo info: 404" | The repository does not exist, or your token does not have access. |
| Sync is slow | Normal for large vaults. Each file requires an API request. Increase the sync interval. |
| Files missing after Fresh Clone | Fresh Clone only downloads files that exist on the remote. Local-only files are deleted. |
| "Failed to put file" | The token may lack write permission. Ensure the `repo` scope is granted. |
| "the token is not allowed to do this (403)" on GitLab | The token lacks the `api` scope. `read_repository` and `write_repository` are not enough on the phone. Create a new token with `api`. |
| "the server rejected the token (401)" | The token is mistyped, expired or revoked. |
| "You are not allowed to push into this branch", or "the token may not write to this branch (403)" | The token works, but its role may not push to the default branch. Use a token with the Maintainer role, or allow its role to push under **Settings > Repository > Protected branches** on GitLab. See the [role table](#generating-a-token). |
| "the server refused this (403: 403 Forbidden)" on GitLab | A project or group access token with the Guest role, which cannot read a private repository. Create one with the Maintainer role. |
| "This token may not read the files in this repository" or "This token may read this repository but not write to..." when connecting (since 1.3.0) | The same two cases, caught before anything is saved. The message names the role the token has. |
| "repository not found (404)" | Check the clone URL, and that the token's account can see the repository. |
| "Could not reach https://..." | The server did not answer, the address is not `https://`, or its certificate is not trusted by the phone. See [Your Own Server and Certificates](#your-own-server-and-certificates). |
| "the repository has no branch ..." | The vault was connected while the repository had a different default branch. Tap **Disconnect Remote**, then connect it again; the app reads the default branch when it connects. |
| "Unknown Git provider" | The host name does not say which provider it is. Disconnect, then connect again in Settings with **GitLab** or **Gitea / Forgejo** selected. |
