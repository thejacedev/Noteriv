---
title: Notervv SelfHost
order: 7
---

# Notervv SelfHost

Connect a desktop vault and a phone through your own Notervv SelfHost server. Each device encrypts the files and their names before uploading them. The server stores encrypted revisions. It can still see sizes, timing, revision numbers and which encrypted objects are reused.

The desktop app has SelfHost since 4.3.0; the phone app gets it in its next release. The server is open source at [thejacedev/notervv-selfhost](https://github.com/thejacedev/notervv-selfhost), with setup steps for Docker Compose and Railway.

## Connect your computer

1. Open the local vault you want to sync. To download a vault from your phone, start with an empty local vault. Joining with files already in the folder merges them into the shared history.
2. Open **Settings → Sync → Notervv SelfHost → Connect**. If another provider is active, remove the Git remote and set **Additional Sync Provider** to **None** for this vault. Existing copies on other services will remain there.
3. Enter the HTTPS address of your server, such as `https://sync.example.com`. Leave off paths such as `/healthz`.
4. Enter this computer’s device token, or select **Generate token**. Save the `nd1_` token privately. Select **Copy hash** and append the hash to the server’s `DEVICE_HASHES` variable. Keep the old hashes and separate entries with commas. On Railway, deploy the variable change and wait until the server is healthy. Only the hash belongs in Railway.
5. Choose how to connect the vault.
   - **Already syncing on your phone** — On the phone, open **Settings → Notervv SelfHost → Show vault key**. Enter that `nv1_` key on the computer and select **Join vault and sync**.
   - **Starting on desktop** — Select **Generate a key for a new vault**. Save the key in a password manager, then select **Create vault and sync**.
6. Check the folder and server in the confirmation dialog. After the first sync, Settings shows the revision and transfer counts.

**Back up the vault key.** A device token grants access to encrypted data on this single-user server. It cannot decrypt the data or recover the key. The desktop app uses the system credential store by default. If you cannot unlock it, clear **Remember credentials in the system keyring** during setup. With session-only storage, enter both values again after restarting.

## Add another device or vault

On a connected desktop, select **New device token**. Register the new hash as above and transfer the token privately to the new device. Use **View vault key** to retrieve the key for the current vault. On a new phone, enter the server address, that phone’s token and the same vault key, then select **Join vault and sync**. Revoke a lost device’s token by removing its hash on the server. This cannot erase copies already downloaded.

Each separate vault needs a new key. You can reuse one device token for that device’s vaults. Keep the local folders separate. The desktop app checks linked vaults while open according to **Auto sync interval**. **Sync on open** and **Sync on save** control additional runs. Use **Sync now** or click the status bar to sync the active vault immediately.

## Changes and recovery

Supported files include notes, canvases, drawings, text and structured data, images, PDFs, audio and video. The limit is 32 MiB per file. Hidden files and folders, app settings and `node_modules` stay local. A larger file, or a file whose name Windows can’t use (with `< > : " | ? *` in it, ending in a space or dot, or a reserved name such as `CON`), stays on its own device and the rest of the vault syncs. Sync names these files each time until you rename them or make them smaller. Keep plaintext device files, backups and any secrets in supported files protected.

If two devices edit the same file, the server version keeps its name and your other edit becomes a conflict copy. Review both files and sync again after merging. A remote deletion moves an unchanged local file to Trash. An edit takes precedence over a simultaneous deletion. An entirely empty local folder downloads the server’s files again to guard against missing storage.

The server keeps 30 days of history, and always the latest 20 revisions. When its storage limit is reached it removes its oldest history first, keeping at least the latest 5 revisions, and refuses an upload only when that is not enough. A device that was away longer than the kept history merges as on a first sync: nothing is deleted, and a note changed on both sides gets a conflict copy.

To recover an older version, open **Version history → Recover copy…** and choose a folder outside your vaults. Noteriv creates a new folder containing that revision. Copy back the files you want and sync again. **Disconnect** removes this computer’s credentials for the vault and leaves local files and server history intact.
