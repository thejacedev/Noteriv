import * as Crypto from 'expo-crypto';
import * as FS from '@/lib/file-system';
import { fetch } from '@/lib/http';
import { vaultFileUri } from '@/lib/sync-state';
import { getVaultToken } from '@/lib/provider-sync';
import { getVaults, updateVault } from '@/lib/vault';
import { allowed, connect, MAX_FILE, serverUrl, syncable, TOO_LARGE, UNSAFE_NAME, type Config, type Folder,
  type Listing, type Platform } from '@/lib/selfhost-core';
import { credentials, remember, forget } from '@/lib/selfhost-secrets';
import type { Vault } from '@/types';

const platform: Platform = {
  async sha256(bytes) {
    const hash = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes as BufferSource);
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  },
  async encrypt(key, bytes, additionalData) {
    const aes = await Crypto.AESEncryptionKey.import(key, 'hex');
    const sealed = await Crypto.aesEncryptAsync(bytes, aes, { additionalData, nonce: { length: 12 } });
    return sealed.combined();
  },
  async decrypt(key, box, additionalData) {
    const aes = await Crypto.AESEncryptionKey.import(key, 'hex');
    return Crypto.aesDecryptAsync(Crypto.AESSealedData.fromCombined(box), aes, { additionalData });
  },
  request: (url, method, headers, body, signal) => fetch(url, {
    method, headers, body: body as BodyInit | undefined, signal, credentials: 'omit', redirect: 'manual',
  }).then(res => ({ status: res.status, arrayBuffer: () => res.arrayBuffer().catch(unreachable) }), unreachable),
};

// The system's own words stay in: they name a certificate or address problem.
function unreachable(error: unknown): never {
  const reason = error instanceof Error ? error.message : String(error);
  throw new Error('Could not reach the SelfHost server. Check the address and connection. (' + reason + ')');
}

export async function newKey() {
  const key = await Crypto.AESEncryptionKey.generate(256);
  return 'nv1_' + (await key.encoded('hex')).toLowerCase();
}

export async function link(target: Vault, config: Config, create: boolean) {
  const url = serverUrl(config.url);
  if (!url.startsWith('https://')) throw new Error('Use HTTPS for phone sync.');
  const remote = await connect(platform, { ...config, url });
  const vaults = await getVaults();
  const existing = vaults.find(v => v.id === target.id);
  if (!existing || existing.selfHost || existing.webdav || (existing.gitRemote && await getVaultToken(existing.id))) {
    throw new Error('Disconnect other sync providers for this vault first.');
  }
  if (vaults.some(v => v.id !== target.id &&
      (v.selfHost?.vault === remote.vault || v.path === target.path))) {
    throw new Error('Another vault on this phone already uses this folder or key.');
  }
  if (create) await remote.create();
  else await remote.verify();
  // A join never creates a remote, even when the supplied key has a typo.
  const selfHost = { url, vault: remote.vault };
  await remember(target.id, { url, key: config.key, token: config.token, pin: null });
  await updateVault(target.id, { selfHost });
  if (!(await getVaults()).some(v => v.id === target.id && v.selfHost?.vault === remote.vault)) {
    throw new Error('Could not save the connection on this phone.');
  }
  return { ...target, selfHost };
}

export async function disconnect(target: Vault) {
  seenByVault.delete(target.id);
  await forget(target.id);
  await updateVault(target.id, { selfHost: null });
}

type Seen = { size: number; mtimeMs: number; hash: string };
/**
 * Each vault's file hashes from its last look while the app runs, so a sync
 * reads only the files whose size or time changed since.
 */
const seenByVault = new Map<string, Map<string, Seen>>();

export async function list(vaultId: string, root: string): Promise<Listing> {
  if (!FS.dirExists(root)) throw new Error('The vault folder is missing.');
  const old = seenByVault.get(vaultId) ?? new Map<string, Seen>();
  const seen = new Map<string, Seen>();
  const files = new Map<string, string>();
  const skipped = new Map<string, string>();
  async function walk(uri: string, prefix: string) {
    for (const item of FS.listDir(uri)) {
      if (item.name.startsWith('.') || item.name === 'node_modules') continue;
      const path = prefix + item.name;
      if (item.isDirectory) await walk(item.uri, path + '/');
      else if (!syncable(path)) continue;
      else if (!allowed(path)) skipped.set(path, UNSAFE_NAME);
      else {
        const before = FS.statFile(item.uri);
        if (!before) throw new Error('A file disappeared during sync: ' + path + '. Sync again.');
        if (before.size > MAX_FILE) {
          skipped.set(path, TOO_LARGE);
          continue;
        }
        const known = old.get(path);
        if (known && known.size === before.size && known.mtimeMs === before.mtimeMs) {
          seen.set(path, known);
          files.set(path, known.hash);
          continue;
        }
        const readAt = Date.now();
        const hash = await FS.fileDigest(item.uri);
        const now = FS.statFile(item.uri);
        if (!now || now.mtimeMs !== before.mtimeMs || now.size !== before.size) throw new Error('File changed. Sync again.');
        // A write in the same clock tick as this read would keep the time
        // and size: remember only times that were already old.
        if (before.mtimeMs + 2000 < readAt) seen.set(path, { ...before, hash });
        files.set(path, hash);
      }
    }
  }
  await walk(root, '');
  seenByVault.set(vaultId, seen);
  return { files, skipped };
}

export async function sync(target: Vault) {
  const saved = await credentials(target.id);
  const remote = await connect(platform, saved);
  if (!target.selfHost || target.selfHost.url !== saved.url || target.selfHost.vault !== remote.vault) {
    throw new Error('Connection changed. Reconnect this vault.');
  }
  const uri = (path: string) => vaultFileUri(target.path, path);
  const folder: Folder = {
    list: () => list(target.id, target.path),
    read: path => FS.readBytes(uri(path)),
    async apply(path, expected, bytes) {
      const dest = uri(path);
      const part = uri('.noteriv/selfhost-download.part');
      if (bytes !== null) {
        FS.writeBytes(part, bytes);
        if (await FS.fileDigest(part) !== await platform.sha256(bytes)) throw new Error('Download could not be saved.');
      }
      const before = FS.statFile(dest);
      const hash = before ? await FS.fileDigest(dest) : undefined;
      const now = FS.statFile(dest);
      if (FS.dirExists(dest) || hash !== expected || before?.size !== now?.size || before?.mtimeMs !== now?.mtimeMs) {
        throw new Error('A local file changed. Sync again.');
      }
      if (bytes !== null) {
        // A move to an absent nested folder needs its parent first.
        const slash = path.lastIndexOf('/');
        if (slash !== -1) {
          const parent = uri(path.slice(0, slash));
          if (!FS.dirExists(parent) && !FS.createDir(parent)) throw new Error('Could not create the download folder.');
        }
        FS.replaceFile(part, dest);
      } else if (!FS.trashFile(dest, target.path)) throw new Error('Could not move the deleted note to trash.');
    },
    async save(pin) {
      // A disconnect or vault removal during a request must not restore its credentials.
      const current = await credentials(target.id);
      if (current.key !== saved.key || current.token !== saved.token || current.url !== saved.url) {
        throw new Error('Sync connection changed.');
      }
      await remember(target.id, { ...saved, pin });
    },
  };
  try {
    return await remote.sync(folder, saved.pin);
  } finally {
    FS.deleteFile(uri('.noteriv/selfhost-download.part'));
  }
}
