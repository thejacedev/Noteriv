// In-memory stand-in for lib/file-system.ts, with the shapes sync relies on:
// percent-encoded file URIs, dot files and folders hidden from the listings
// the screens use, and a modification time and size for every file.
import { createHash } from 'node:crypto';

import { clock } from './clock.mjs';

/** uri -> { bytes: Buffer, mtimeMs, atimeMs } */
const files = new Map();
/** Folders made on purpose, so that an empty one exists. Each ends with "/". */
const folders = new Set();
/** Folders a test has made unreadable. */
const unreadable = new Set();
/** Whether the phone has no room left for anything new. */
let full = false;
/** Whether the phone lists its folders as empty and finds no file in them. */
let blind = false;
/** Things a test wants done while a file's fingerprint is being taken: { fileUri, run }. */
const digestHooks = [];

const asFolder = (uri) => (uri.endsWith('/') ? uri : `${uri}/`);
/** A phone opens the same file for a URI and its decoded form ("My%20note.md", "My note.md"). */
const decoded = (uri) => uri.split('/').map((part) => {
  try { return decodeURIComponent(part); } catch { return part; }
}).join('/');
const stored = (uri) => (files.has(uri) ? uri : [...files.keys()].find((key) => decoded(key) === decoded(uri)) ?? uri);
// The access time is set when a file is made and kept after, as on a phone,
// whose app storage is mounted with noatime.
const put = (uri, bytes) => {
  const now = clock.tick();
  files.set(uri, { bytes: Buffer.from(bytes), mtimeMs: now, atimeMs: files.get(uri)?.atimeMs ?? now });
};

export function reset() {
  files.clear();
  folders.clear();
  unreadable.clear();
  full = false;
  blind = false;
  digestHooks.length = 0;
  clock.reset();
}

/** Every stored file as { 'decoded/relative/path': content } for one vault. */
export function snapshot(vaultPath) {
  const out = {};
  for (const [uri, file] of files) {
    if (uri.startsWith(vaultPath)) out[decodeURIComponent(uri.slice(vaultPath.length))] = file.bytes.toString('utf8');
  }
  return out;
}

export async function readFile(filePath) {
  const file = files.get(stored(filePath));
  return file ? file.bytes.toString('utf8') : null;
}

/** Why Android cannot write a file, or null. A name takes at most 255 bytes there, as on Linux. */
const refusal = (uri) => (Buffer.byteLength(decoded(uri).split('/').pop(), 'utf8') > 255 ? 'File name too long' : full ? 'No space left on device' : null);

export function writeFile(filePath, content) {
  const failure = refusal(filePath);
  // Android makes the file, or empties it, before it writes: with no room left it stays, empty.
  if (failure !== 'File name too long') put(stored(filePath), failure ? '' : content);
  return failure === null;
}

export function deleteFile(filePath) {
  files.delete(filePath);
  return true;
}

/** Every file and folder at a URI or in it, each with the URI it has once that one is `to`. */
function moving(from, to) {
  const [old, now] = [decoded(from).replace(/\/+$/, ''), to.replace(/\/+$/, '')];
  const depth = old.split('/').length;
  return [files, folders].flatMap((all) => [...all.keys()].filter((uri) => `${decoded(uri)}/`.startsWith(`${old}/`))
    .map((uri) => [all, uri, [now, ...uri.split('/').slice(depth)].join('/')]));
}

function move(from, to) {
  const items = moving(from, to);
  for (const [all, uri, moved] of items) {
    const file = files.get(uri);
    all.delete(uri);
    if (all === files) files.set(moved, file);
    else folders.add(moved);
  }
  return items.length > 0;
}

/** Android and iOS both refuse a name that is taken. */
export function rename(path, newName) {
  const to = `${path.replace(/\/+$/, '').replace(/[^/]*$/, '')}${encodeURIComponent(newName)}`;
  if (newName.includes('/') || files.has(stored(to)) || dirExists(to) || refusal(to) === 'File name too long') return false;
  return move(path, to);
}

export async function listAllMarkdownFiles(dir) {
  const found = [];
  if (blind) return found;
  for (const uri of files.keys()) {
    if (!uri.startsWith(dir)) continue;
    const segments = uri.slice(dir.length).split('/').map(decodeURIComponent);
    const name = segments[segments.length - 1];
    if (segments.some((segment) => segment.startsWith('.'))) continue;
    if (!name.endsWith('.md') && !name.endsWith('.markdown')) continue;
    found.push({ filePath: uri, fileName: name.replace(/\.(md|markdown)$/i, ''), relativePath: uri.slice(dir.length) });
  }
  return found;
}

// What lib/vault.ts and context/AppContext.tsx call besides reading and
// writing.
export function ensureVaultsDir() {}

export function getVaultPath(name) {
  return `file:///data/vaults/${encodeURIComponent(name)}/`;
}

export function createDir(dirPath) {
  folders.add(asFolder(dirPath));
  return true;
}

export function readFileEntry(path) {
  const file = files.get(stored(path));
  const name = decoded(path).split('/').pop();
  if (!file || name.startsWith('.')) return null;
  // A phone running Android gives the modification time as the creation time.
  return { name, path, isDirectory: false, modifiedAt: file.mtimeMs, createdAt: file.mtimeMs };
}

export function readDir(dir, includeDates = false) {
  if (blind) return [];
  return listDir(dir).filter((item) => !item.name.startsWith('.')).map((item) => {
    const entry = { name: item.name, path: item.uri, isDirectory: item.isDirectory };
    const file = files.get(item.uri);
    if (includeDates && file) {
      entry.modifiedAt = file.mtimeMs;
      entry.createdAt = file.mtimeMs;
    }
    return entry;
  }).sort((a, b) => a.isDirectory !== b.isDirectory ? (a.isDirectory ? -1 : 1) : a.name.localeCompare(b.name));
}

// ── What WebDAV sync uses ──

export function dirExists(dirUri) {
  const dir = asFolder(dirUri);
  if (folders.has(dir)) return true;
  for (const uri of files.keys()) if (uri.startsWith(dir)) return true;
  return false;
}

/** Everything in a folder, hidden names included. Throws when a test made the folder unreadable. */
export function listDir(dirUri) {
  const dir = asFolder(dirUri);
  if (unreadable.has(dir)) throw new Error('permission denied');
  const items = new Map();
  const add = (uri) => {
    const rest = uri.slice(dir.length);
    if (!uri.startsWith(dir) || rest === '') return;
    const [first, ...deeper] = rest.split('/');
    const isDirectory = deeper.length > 0;
    items.set(first, { name: decodeURIComponent(first), uri: isDirectory ? `${dir}${first}/` : `${dir}${first}`, isDirectory });
  };
  for (const uri of folders) add(uri);
  for (const uri of files.keys()) add(uri);
  return [...items.values()];
}

export function statFile(fileUri) {
  const file = files.get(fileUri);
  return file ? { mtimeMs: file.mtimeMs, size: file.bytes.length } : null;
}

export async function readBytes(fileUri) {
  const file = files.get(fileUri);
  if (!file) throw new Error('no such file');
  return new Uint8Array(file.bytes);
}

export function writeBytes(fileUri, bytes) {
  if (!writeFile(fileUri, bytes)) throw new Error(refusal(fileUri));
}

/** A move keeps the time the file was written, as a rename on a phone does. */
export function replaceFile(fromUri, toUri) {
  const file = files.get(fromUri);
  if (!file) throw new Error('no such file');
  // A name can be too long all the same; room is not needed.
  if (refusal(toUri) === 'File name too long') throw new Error('File name too long');
  files.delete(fromUri);
  files.set(stored(toUri), file);
}

export async function fileDigest(fileUri) {
  const file = files.get(fileUri);
  if (!file) throw new Error('no such file');
  const digest = createHash('sha256').update(file.bytes).digest('hex');
  // The fingerprint takes a moment on a phone: other code runs meanwhile.
  const hook = digestHooks.findIndex((h) => h.fileUri === fileUri);
  if (hook >= 0) digestHooks.splice(hook, 1)[0].run();
  return digest;
}

export function fileExists(path) {
  return !blind && (files.has(stored(path)) || dirExists(path));
}

export function syncRecordUri(vaultId) {
  return `file:///data/sync-records/webdav-${vaultId}.json`;
}

export function trashFile(filePath, vaultPath) {
  const name = `${clock.tick()}_${filePath.replace(/\/+$/, '').split('/').pop()}`;
  return move(filePath, `${asFolder(vaultPath)}.trash/${name}`) ? decoded(name) : null;
}

/** To the vault's own folder, wherever it was before, under a name that is free. */
export function restoreFromTrash(trashedPath, vaultPath) {
  const name = trashedPath.replace(/\/+$/, '').split('/').pop().replace(/^\d+_/, '');
  const [, stem, extension = ''] = name.match(/^(.+?)(\.[^.]+)?$/);
  let free = name;
  for (let number = 2; fileExists(`${asFolder(vaultPath)}${free}`); number++) free = `${stem}%20${number}${extension}`;
  return move(trashedPath, `${asFolder(vaultPath)}${free}`);
}

export function listTrash(vaultPath) {
  return listDir(`${asFolder(vaultPath)}.trash`).map((item) => ({ name: item.name.replace(/^\d+_/, ''), path: item.uri, isDirectory: item.isDirectory }));
}

// ── For tests only ──

/** A file's access time, by its path on the device: what the module in modules/noteriv-file-times reads. */
export function accessTimeOf(path) {
  for (const [uri, file] of files) if (decoded(uri).replace(/^file:\/\//, '') === path) return file.atimeMs;
  return undefined;
}

/** Set a file's times, by its path on the device, as the module in modules/noteriv-file-times does. */
export function setTimesOf(path, { modified, accessed }) {
  for (const [uri, file] of files) {
    if (decoded(uri).replace(/^file:\/\//, '') !== path) continue;
    if (modified !== undefined) file.mtimeMs = modified;
    if (accessed !== undefined) file.atimeMs = accessed;
    return true;
  }
  return false;
}

/** A file's bytes, or null. */
export function bytesOf(fileUri) {
  return files.has(fileUri) ? new Uint8Array(files.get(fileUri).bytes) : null;
}

/** Give a file a new time without changing what is in it. */
export function touch(fileUri) {
  files.get(fileUri).mtimeMs = clock.tick();
}

/** Run something once while this file's fingerprint is being taken. */
export function duringDigest(fileUri, run) {
  digestHooks.push({ fileUri, run });
}

/** Leave the phone with no room for anything new, or give it some again. */
export function fillPhone(isFull = true) {
  full = isFull;
}

/** Have every folder list as empty and every file look missing, as when Android fails to read them without saying so. */
export function goBlind(isBlind = true) {
  blind = isBlind;
}

/** Make a folder fail to list, as one whose permissions changed would. */
export function makeUnreadable(dirUri) {
  unreadable.add(asFolder(dirUri));
}
