---
title: S3 Sync
order: 4.5
---

# S3 Sync

S3 sync connects a vault to a bucket in S3-compatible storage (since 4.11.0): a storage service or a server of your own that works the way Amazon S3 does, such as Cloudflare R2, Backblaze B2, or a server you run yourself. It is in the desktop app only. The mobile app cannot sync with a bucket yet.

Tested against two servers of the kind you run yourself: Garage 2.1 and Versity S3 Gateway 1.12. Amazon S3, Cloudflare R2 and Backblaze B2 have not been tried yet. If one of them does not work for you, please [report it](https://github.com/thejacedev/Noteriv/issues).

## Before You Start

You need two things from the storage service:

1. **A bucket.** Noteriv does not make one. A private bucket is right: nothing in it has to be public.
2. **An access key**, which is an access key ID and a secret access key. Many services show the secret only once, when the key is made. If the service can limit a key to one bucket, do that.

The key must be allowed to list the bucket, and to read, write and delete files in it. On Amazon S3 those are `s3:ListBucket` on the bucket, and `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on what is in it.

## Configuration

S3 sync is set up in Settings > Sync > Additional Sync Provider > **S3 storage**.

| Setting | What to enter |
|---|---|
| **Endpoint** | The address of the service, such as `https://s3.eu-west-1.amazonaws.com`. If you leave out `https://`, Noteriv adds it |
| **Bucket** | The bucket's name |
| **Region** | Can be left empty for Amazon S3, Cloudflare R2 and Backblaze B2: it is taken from the endpoint. For a server of your own, empty means `us-east-1`. If yours has a region of another name, enter it |
| **Access key ID** | The first half of the access key |
| **Secret access key** | The second half. Click **Save** after you paste it |
| **Folder in the bucket** | Where in the bucket the vault goes. The default is `Noteriv`. Empty means the whole bucket |

Use `https://` for anything outside a trusted local network. Your secret key is never sent, but with `http://` the notes themselves can be read on the way.

### Endpoints

| Service | Endpoint |
|---|---|
| Amazon S3 | `https://s3.REGION.amazonaws.com` |
| Cloudflare R2 | `https://ACCOUNT_ID.r2.cloudflarestorage.com` |
| Backblaze B2 | `https://s3.REGION.backblazeb2.com` |
| A server of your own | Its address and port, such as `http://192.168.1.20:9000` |

If the address you copied has the bucket's name in it, that is fine.

### One Folder for Each Vault

The folder in the bucket is for one vault only. If you sync more than one vault from this device, give each a folder of its own, such as `Noteriv/Work` and `Noteriv/Home`. Noteriv refuses a vault's first sync with a folder that another vault on this device already syncs with, or with one that holds that folder or is inside it. See [More Than One Vault on a Device](./index.md#more-than-one-vault-on-a-device).

Everything else in the bucket is left alone.

### Where the Secret Key Is Kept

The secret access key is saved in your system's password store (the keyring on Linux, Keychain on macOS, Credential Manager on Windows), under `com.noteriv.S3`. It is not in the settings file and not in the vault. If the system has no password store that Noteriv can use, the key is kept until you close the app, and the settings page says so.

**Remove** deletes the key. Removing the vault from Noteriv deletes it too.

### What to Sync

Below the S3 settings are the switches for images, PDFs, audio and video, the **Vault settings** option and the list of folders to leave out. They are described in [What Syncs](./what-syncs.md).

## Testing the Connection

**Test Connection** checks that no other vault on this device uses the folder, that the service can be reached, that it accepts the access key, and that the bucket can be listed. It writes nothing, so it cannot tell whether the key may write.

## How It Works

S3 sync follows the same rules as [WebDAV sync](./webdav-sync.md#how-it-works). Each device keeps a record of what every file looked like the last time both sides matched, and on every sync it compares the vault and the bucket with that record. A sync with no changes transfers no files.

- **Conflicts.** If a note was changed on this device and in the bucket, both versions are kept. The newer one keeps the note's name and the other is saved next to it as a conflict copy. See [Conflicts](./webdav-sync.md#conflicts).
- **Deletions.** A note you delete here is deleted from the bucket, and your other devices move their copy to the vault's trash. A note that was edited elsewhere in the meantime comes back instead. If one side is suddenly empty, nothing is deleted on the other. See [Deletions](./webdav-sync.md#deletions).
- **An incomplete list.** A bucket gives its list of files in pages. If one of them cannot be read, the sync stops before it changes anything.
- **Two devices at once.** Right before a file in the bucket is replaced or deleted, Noteriv checks that it is still the version it knows. If another device was faster, the file is left alone and the next sync sorts it out.

S3 sync runs on the auto-sync timer, after a save if "Sync on save" is on, and when you click the sync indicator in the status bar.

## Limits

- **No encryption by Noteriv.** The files are in the bucket as they are in the vault, and the service can read them. The encryption password of [WebDAV sync](./webdav-sync.md#encryption) is not available here. A folder that was encrypted by WebDAV sync is recognised and refused.
- **Desktop only.** The mobile app cannot sync with a bucket yet.
- **Large files** are uploaded in one piece. Most services take up to 5 GB that way.
- **Requests can cost money.** Each sync lists the folder, which is one request for every 1,000 files. Each file that is sent, fetched or deleted takes one to three more. Set a longer auto-sync interval if your service charges for requests.

## Troubleshooting

| Message | What to do |
|---|---|
| "There is no bucket called …" | Check the bucket's name and the endpoint. Noteriv does not make the bucket |
| "The service does not know this access key ID" | Copy the access key ID again. It is not the name you gave the key |
| "The secret access key does not fit the access key ID" | Paste the secret key again and click **Save**. If it is right, check the region |
| "The bucket is in the region …" | Enter that region |
| "… was refused (HTTP 403)" | Enter the access key ID and the secret key again. If they are right, the key does not have the permission it needs: see [Before You Start](#before-you-start) |
| "This computer's clock is wrong …" | Set the clock. Services refuse requests that are more than a few minutes off |
| "The storage service could not be reached" | Check the endpoint and your connection |
| "The secret access key could not be read" | Unlock your system's password store, or enter the key again |

A file whose name has an invisible control character in it cannot be shown in a bucket's list. It stays on the device, and the status bar says so.
