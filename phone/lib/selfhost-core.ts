// Shared by the Node CLI and Noteriv mobile. Platform crypto supplies standard
// AES-256-GCM (12-byte random IV || ciphertext || 16-byte tag) and SHA-256.
export interface Platform {
  sha256(bytes: Uint8Array): Promise<string>;
  encrypt(key: string, bytes: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
  decrypt(key: string, box: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
  request(url: string, method: string, headers: Record<string, string>, body?: Uint8Array | string,
          signal?: AbortSignal): Promise<{status: number; arrayBuffer(): Promise<ArrayBuffer>}>;
}

export type Pin = { vault: string; head: string; revision: number; parent: string | null; fingerprint?: string };
type Entry = { hash: string; object: string };
type Tree = Map<string, Entry>;
/** Files that sync (path -> SHA-256), and files of a syncing kind left out, with the reason. */
export type Listing = { files: Map<string, string>; skipped: Map<string, string> };
export interface Folder {
  list(): Promise<Listing>;
  read(path: string): Promise<Uint8Array>;
  // Atomically replace a file, or move it to trash. Abort on intervening edits.
  apply(path: string, expected: string | undefined, bytes: Uint8Array | null): Promise<void>;
  save(pin: Pin): Promise<void>;
}
export type Config = { url: string; token: string; key: string };
export type Outcome = { pushed: number; pulled: number; deleted: number; conflicts: number; revision: number;
  /** One line per file that was left out. */
  skipped: string[] };
export const MAX_FILE = 32 * 1024 * 1024;
const utf8 = (s: string) => new TextEncoder().encode(s);
const decode = (data: Uint8Array) => new TextDecoder().decode(data);
const hex = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const magic = utf8('NVS1');

// One rule on every device: a name Windows cannot hold is never sent, so it
// can never stop a Windows device's sync.
export const UNSAFE_NAME = 'its name has a character that Windows can\'t use (< > : " | ? * or a control character), ' +
  'or ends in a space or dot, or is a reserved name. Rename it to sync it.';
export const TOO_LARGE = 'it is larger than 32 MiB.';
/** Whether a file is of a kind that syncs, whatever its name. */
export const syncable = (path: string) =>
  /\.(md|markdown|txt|canvas|drawing|base|json|csv|css|ya?ml|png|jpe?g|gif|svg|webp|bmp|avif|pdf|mp3|wav|m4a|ogg|flac|mp4|mov|mkv|webm)$/i.test(path);

export function allowed(path: string): boolean {
  return typeof path === 'string' && path.length <= 4096 && !/[\\:<>"|?*\x00-\x1f]/.test(path) &&
    path.split('/').every(s => s && !s.startsWith('.') && !/[ .]$/.test(s) &&
      !/^(node_modules|con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(s)) &&
    syncable(path);
}

function checkNames(names: Iterable<string>) {
  const seen = new Set<string>();
  for (const path of names) {
    if (!allowed(path)) throw new Error('Unsupported or unsafe file path.');
    const name = path.normalize('NFC').toLowerCase();
    if (seen.has(name)) throw new Error('Two files have the same name on a case-insensitive device.');
    seen.add(name);
  }
  for (const name of seen) {
    for (let i = name.indexOf('/'); i !== -1; i = name.indexOf('/', i + 1)) {
      if (seen.has(name.slice(0, i))) throw new Error('A file and folder share the same name.');
    }
  }
}

export function serverUrl(value: string): string {
  const url = new URL(value.trim());
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Use the HTTPS server address without a path or credentials.');
  }
  return url.origin;
}

function checkPin(pin: Pin, vault: string) {
  if (!pin || pin.vault !== vault || !hex(pin.head) ||
      !Number.isSafeInteger(pin.revision) || pin.revision < 1 ||
      (pin.revision === 1 ? pin.parent !== null : !hex(pin.parent))) {
    throw new Error('Invalid revision or a different vault. Check the vault key and server.');
  }
}

class Stale extends Error {}
/** The server has no such vault, revision or object. An old revision may have been removed with old history. */
class Missing extends Error {}

export async function connect(api: Platform, config: Config) {
  const { key, token } = config;
  if (!/^nv1_[a-f0-9]{64}$/.test(key)) throw new Error('Enter a valid nv1_ vault key.');
  if (!/^nd1_[a-f0-9]{64}$/.test(token)) throw new Error('Enter a valid nd1_ device token.');
  const vault = await api.sha256(utf8(key));
  const root = serverUrl(config.url) + '/v1/vaults/' + vault + '/';

  async function request(path: string, method = 'GET', body?: string | Uint8Array) {
    const headers: Record<string, string> = { Authorization: 'Bearer ' + token };
    if (body) headers['Content-Type'] = typeof body === 'string' ? 'application/json' : 'application/octet-stream';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120_000);
    try {
      const res = await api.request(root + path, method, headers, body, controller.signal);
      const data = new Uint8Array(await res.arrayBuffer());
      if (res.status === 401) throw new Error('Device token refused. Check the token or contact the server owner.');
      if (res.status === 404) throw new Missing('Vault, revision or file missing. Check your key and server.');
      if (res.status === 409 && method === 'POST') throw new Stale('Another device pushed. Sync again.');
      if (res.status === 507) throw new Error('The server storage limit was reached.');
      if (res.status < 200 || res.status >= 300) throw new Error('Sync server returned HTTP ' + res.status);
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  async function getPin(path = 'head'): Promise<Pin> {
    const pin = JSON.parse(decode(await request(path)));
    checkPin(pin, vault);
    return pin;
  }

  async function put(plain: Uint8Array, context: string) {
    if (plain.length > MAX_FILE) throw new Error('File or manifest exceeds the 32 MiB limit.');
    const box = await api.encrypt(key.slice(4), plain, utf8('NVS1/' + vault + '/' + context));
    const data = new Uint8Array(4 + box.length);
    data.set(magic);
    data.set(box, 4);
    const id = await api.sha256(data);
    await request('objects/' + id, 'PUT', data);
    return id;
  }

  async function get(id: string, context: string) {
    const data = await request('objects/' + id);
    if (data.length < 32 || data.length > MAX_FILE + 32 || !magic.every((b, i) => data[i] === b) ||
        await api.sha256(data) !== id) throw new Error('Invalid encrypted object.');
    return api.decrypt(key.slice(4), data.slice(4), utf8('NVS1/' + vault + '/' + context));
  }

  // The local pin needs only a digest, never paths or the encryption key.
  function fingerprint(files: Map<string, string>) {
    return api.sha256(utf8(JSON.stringify([...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))));
  }

  const manifest = (revision: number, parent: string | null) => 'tree/' + revision + '/' + (parent ?? '-');
  async function tree(pin: Pin): Promise<Tree> {
    checkPin(pin, vault);
    const rows = JSON.parse(decode(await get(pin.head, manifest(pin.revision, pin.parent))));
    const files: Tree = new Map();
    if (!Array.isArray(rows)) throw new Error('Invalid vault manifest.');
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 3 || typeof row[0] !== 'string' || files.has(row[0]) ||
          !hex(row[1]) || !hex(row[2])) throw new Error('Invalid vault entry.');
      files.set(row[0], { hash: row[1], object: row[2] });
    }
    // A name this device does not sync stays on the server untouched.
    checkNames([...files.keys()].filter(allowed));
    return files;
  }

  async function publish(files: Tree, base: Pin | null) {
    checkNames([...files.keys()].filter(allowed));
    const rows = [...files].map(([name, file]) => [name, file.hash, file.object]);
    const objects = [...new Set(rows.map(row => row[2]))];
    if (objects.length > 100_000) throw new Error('Vault exceeds the per-revision object limit.');
    const parent = base?.head ?? null;
    const revision = (base?.revision ?? 0) + 1;
    const head = await put(utf8(JSON.stringify(rows)), manifest(revision, parent));
    const pin = JSON.parse(decode(await request('commits', 'POST', JSON.stringify({ parent, head, objects }))));
    checkPin(pin, vault);
    if (pin.head !== head || pin.revision !== revision || pin.parent !== parent) throw new Error('Server did not confirm this revision.');
    return pin as Pin;
  }

  async function download(name: string, file: Entry) {
    const bytes = await get(file.object, 'file/' + name);
    if (await api.sha256(bytes) !== file.hash) throw new Error('File integrity check failed.');
    return bytes;
  }

  async function once(folder: Folder, pin: Pin | null, allowEmpty: boolean): Promise<Outcome> {
    if (pin) checkPin(pin, vault);
    const current = await getPin();
    if (pin && (current.revision < pin.revision ||
        (current.revision === pin.revision && current.head !== pin.head) ||
        (current.revision === pin.revision + 1 && current.parent !== pin.head))) {
      throw new Error('Server history has changed or gone backwards. Sync stopped.');
    }
    const { files: local, skipped } = await folder.list();
    const notes = [...skipped].map(([path, why]) => path + ' was not synced: ' + why);
    if (pin && pin.head === current.head && pin.revision === current.revision &&
        pin.parent === current.parent && pin.fingerprint === await fingerprint(local)) {
      return { revision: current.revision, pushed: 0, pulled: 0, deleted: 0, conflicts: 0, skipped: notes };
    }
    const remote = await tree(current);
    // The server keeps only recent history. Without the last synced revision
    // nothing counts as deleted: files merge as on a first sync, with copies.
    const base = !pin ? new Map<string, Entry>() : pin.head === current.head ? remote :
      await tree(pin).catch(e => { if (e instanceof Missing) return new Map<string, Entry>(); throw e; });
    // Files this device leaves out, and names on the server it cannot hold,
    // stay as they are on both sides and are not in the pin.
    const held = new Set([...skipped.keys(), ...[...remote.keys()].filter(path => !allowed(path))]);
    const names = new Set([...local.keys(), ...remote.keys()].filter(path => !held.has(path)));
    checkNames(names);
    const next = new Map(remote);
    const result = { revision: current.revision, pushed: 0, pulled: 0, deleted: 0, conflicts: 0, skipped: notes };
    const copies: string[] = [];
    async function upload(src: string, dest: string, hash: string) {
      const bytes = await folder.read(src);
      if (await api.sha256(bytes) !== hash) throw new Error('File changed during sync. Retry.');
      next.set(dest, { hash, object: await put(bytes, 'file/' + dest) });
      result.pushed++;
    }
    for (const path of names) {
      const here = local.get(path);
      const there = remote.get(path)?.hash;
      const old = base.get(path)?.hash;
      if (here === there || here === old) continue;
      if (!here) {
        // A missing mount or an Android listing failure can look like an empty folder.
        if (there === old && (local.size || allowEmpty)) {
          next.delete(path);
          result.deleted++;
        }
      } else if (!there || there === old) {
        await upload(path, path, here);
      } else {
        // Keep the existing head at its original name. Deterministic copy names
        // avoid multiplying copies if a successful commit response is lost.
        const dot = path.lastIndexOf('.');
        let copy;
        let n = 0;
        do {
          n++;
          copy = path.slice(0, dot) + ' (conflict ' + here.slice(0, 10) + (n > 1 ? '-' + n : '') + ')' + path.slice(dot);
        } while ((names.has(copy) || next.has(copy)) &&
          !(next.get(copy)?.hash === here && (local.get(copy) === here || (!local.has(copy) && !base.has(copy)))));
        if (!next.has(copy)) await upload(path, copy, here);
        copies.push(copy);
        result.conflicts++;
      }
    }

    // A failed compare-and-swap has no local side effects. Reload and re-plan.
    const updated = result.pushed || result.deleted ? await publish(next, current) : current;
    result.revision = updated.revision;
    for (const path of new Set([...copies, ...next.keys(), ...local.keys()])) {
      if (held.has(path)) continue;
      const file = next.get(path);
      const here = local.get(path);
      if (file?.hash === here) continue;
      await folder.apply(path, here, file ? await download(path, file) : null);
      if (file) result.pulled++;
      else result.deleted++;
    }
    await folder.save({
      vault, head: updated.head, revision: updated.revision, parent: updated.parent,
      fingerprint: await fingerprint(new Map([...next].filter(([name]) => !held.has(name)).map(([name, file]) => [name, file.hash]))),
    });
    return result;
  }

  return {
    vault,
    create: () => publish(new Map(), null),
    async verify() { await tree(await getPin()); },
    async history(before = Number.MAX_SAFE_INTEGER): Promise<(Pin & { created: number })[]> {
      const rows = JSON.parse(decode(await request('commits?before=' + before)));
      for (const row of rows) checkPin(row, vault);
      return rows;
    },
    async checkout(revision: number, folder: Folder) {
      if (!Number.isSafeInteger(revision) || revision < 1) throw new Error('Invalid revision.');
      const files = await tree(await getPin('commits/' + revision));
      let count = 0;
      for (const [path, entry] of files) {
        if (!allowed(path)) continue;
        await folder.apply(path, undefined, await download(path, entry));
        count++;
      }
      return count;
    },
    async sync(folder: Folder, pin: Pin | null, allowEmpty = false) {
      for (let attempt = 0; ; attempt++) {
        try { return await once(folder, pin, allowEmpty); }
        catch (e) { if (!(e instanceof Stale) || attempt >= 2) throw e; }
      }
    },
  };
}
