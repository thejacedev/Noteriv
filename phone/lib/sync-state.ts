import * as FS from '@/lib/file-system';

// Sync used to treat the remote as the source of truth: pull deleted every
// local note the remote didn't have and overwrote every note that differed,
// before push ran. A note created or edited on the phone was therefore deleted
// or reverted on the next sync tick, before it was ever uploaded (issue #18).
//
// The state below records, per note, a hash of the content local and remote
// last agreed on. Pull only applies a remote deletion or change to a note that
// hasn't been edited on this device since then; anything else is kept for
// push, and edits on both sides keep both versions.
//
// It also records the name the server gives that content, so that a sync
// does not download notes that have not changed (see `shas` below). Before
// it did, every sync downloaded every note twice, once to pull it and once
// to see whether push had anything to send: with a few hundred notes a phone
// took minutes, and the next sync started a few seconds later.

const STATE_FILE = '.noteriv/sync-state.json';

/** What a Git sync of a vault keeps between runs, for one remote and branch. */
export interface SyncState {
  /** A hash of the text each note had when local and remote last agreed. */
  files: Record<string, string>;
  /**
   * The name the server gives that text, per note: the sha of its Git blob,
   * which the server lists for every file. A note the server still lists
   * under that name has not changed there since, and is not downloaded. A
   * note without one, as in a state saved by an older version of the app, is
   * downloaded and compared, and gets one.
   */
  shas?: Record<string, string>;
  /**
   * Files waiting for the dates of their commits (lib/commit-times.ts).
   * Missing when the state was saved by a version of the app that did not
   * date files, or on a phone that cannot set file times.
   */
  waiting?: Record<string, WaitingFile>;
  /**
   * The commit the branch was at when a pull last went through everything
   * the server had without an error. While the branch is still there,
   * nothing changed on the server, and a pull has nothing to get.
   */
  head?: string;
}

/** A file waiting for the dates of its commits. */
export interface WaitingFile {
  /** Its modification time when it went on the list. Null for a note with changes of its own, which keeps that time whatever it is. */
  modified: number | null;
  /** How many times the server could not answer for it, and when to ask again. */
  tries?: number;
  next?: number;
}

/** FNV-1a over UTF-16 code units, plus the length. Only used to detect change. */
export function contentHash(content: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < content.length; i++) {
    hash ^= content.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${(hash >>> 0).toString(16)}:${content.length}`;
}

function stateKey(remote: string, branch?: string): string {
  return `${remote.trim()}#${branch ?? ''}`;
}

/** What the last sync of this vault left, or an empty state if it last synced elsewhere. */
export async function loadSyncState(vaultPath: string, remote: string, branch?: string): Promise<SyncState> {
  try {
    const saved = JSON.parse((await FS.readFile(vaultFileUri(vaultPath, STATE_FILE))) ?? 'null');
    if (saved?.remote === stateKey(remote, branch) && saved.files && typeof saved.files === 'object') {
      const state: SyncState = { files: saved.files };
      if (saved.shas && typeof saved.shas === 'object') state.shas = saved.shas;
      if (saved.waiting && typeof saved.waiting === 'object') state.waiting = saved.waiting;
      if (typeof saved.head === 'string' && saved.head) state.head = saved.head;
      return state;
    }
  } catch {
    // A state that cannot be read counts as none.
  }
  return { files: {} };
}

export function saveSyncState(vaultPath: string, remote: string, branch: string | undefined, state: SyncState): void {
  FS.writeFile(vaultFileUri(vaultPath, STATE_FILE), JSON.stringify({ remote: stateKey(remote, branch), ...state }));
}

/** How a Git sync treats what was done on the phone. */
export interface SyncOptions {
  /**
   * A note deleted on the phone is deleted on the remote too, unless the
   * remote changed it since they last agreed. Without it, the note comes
   * back from the remote on the next sync.
   */
  sendDeletions?: boolean;
}

/**
 * The notes on the phone: those `listed`, and those of the last sync the
 * listing leaves out but `exists` finds. The listing the screens use skips
 * dot folders and upper-case extensions, which a repository can have all the
 * same (a `.trash/` committed from a desktop, a `Plan.MD`); taken as deleted
 * here, such a note would send every sync to the server's whole list.
 */
export function notesHere(state: SyncState, listed: Iterable<string>, exists: (path: string) => boolean): Set<string> {
  const here = new Set(listed);
  for (const path of Object.keys(state.files)) if (!here.has(path) && exists(path)) here.add(path);
  return here;
}

/**
 * Whether a pull has nothing to get: the branch is at the commit `head` the
 * state recorded, and every note the server gave is still `here` (a note
 * deleted on the phone comes back from the server, unless deletions are
 * sent). Then the list of the server's files is not needed either, and a
 * sync with nothing to do is one request.
 */
export function nothingToPull(state: SyncState, head: string | null, here: ReadonlySet<string>, sendDeletions = false): boolean {
  if (head === null || state.head !== head) return false;
  // A note deleted here is push's to send.
  if (sendDeletions) return true;
  return Object.keys(state.files).every((path) => here.has(path));
}

/** The notes deleted on the phone since they last agreed with the remote: those no longer `here` (see notesHere). */
export function deletedHere(state: SyncState, here: ReadonlySet<string>): string[] {
  return Object.keys(state.files).filter((path) => !here.has(path));
}

/**
 * Local and remote now agree on a note's text, which the server names `sha`.
 * Without a name (GitLab does not give one for what the phone uploads) the
 * note is downloaded once on the next sync to learn it.
 */
export function agree(state: SyncState, path: string, content: string, sha: string | undefined): void {
  state.files[path] = contentHash(content);
  const shas = state.shas ?? (state.shas = {});
  if (sha) shas[path] = sha;
  else delete shas[path];
}

/** A note is gone from both sides. */
export function forget(state: SyncState, path: string): void {
  delete state.files[path];
  if (state.shas) delete state.shas[path];
}

/**
 * Whether the server still has the text local and remote last agreed on: it
 * lists the note under the name it gave that text. Then neither pull nor
 * push needs to download the note to know what to do with it.
 */
export function unchangedOnServer(state: SyncState, path: string, sha: string | undefined): boolean {
  return sha !== undefined && state.files[path] !== undefined && state.shas?.[path] === sha;
}

/**
 * A note's path inside the vault as the remote names it. File URIs from the
 * file system are percent-encoded (`My%20note.md`); remote paths are not.
 */
export function vaultRelativePath(vaultPath: string, fileUri: string): string {
  const base = vaultPath.endsWith('/') ? vaultPath : `${vaultPath}/`;
  const rel = (fileUri.startsWith(base) ? fileUri.slice(base.length) : fileUri).replace(/^\/+/, '');
  try {
    return decodeURIComponent(rel);
  } catch {
    return rel;
  }
}

/** The file URI for a vault-relative path, encoding each segment. */
export function vaultFileUri(vaultPath: string, relativePath: string): string {
  const base = vaultPath.endsWith('/') ? vaultPath : `${vaultPath}/`;
  return base + relativePath.split('/').map(encodeURIComponent).join('/');
}

/** `notes/plan.md` -> `notes/plan (conflict 2026-10-18).md` */
export function conflictCopyPath(relativePath: string): string {
  const date = new Date().toISOString().slice(0, 10);
  const match = relativePath.match(/^(.*?)(\.(?:md|markdown))$/i);
  return match ? `${match[1]} (conflict ${date})${match[2]}` : `${relativePath} (conflict ${date})`;
}

export type PullAction = 'skip' | 'take-remote' | 'keep-local' | 'conflict';

/**
 * What pull should do with a note the remote has. With deletions sent, a
 * note deleted here that the remote still has as it was is the phone's
 * change, kept for push to send.
 */
export function pullAction(local: string | null, remote: string, base: string | undefined, sendDeletions = false): PullAction {
  if (local === null) return sendDeletions && base !== undefined && contentHash(remote) === base ? 'keep-local' : 'take-remote';
  if (local === remote) return 'skip';
  if (base !== undefined && contentHash(local) === base) return 'take-remote';
  if (base !== undefined && contentHash(remote) === base) return 'keep-local';
  return 'conflict';
}

/**
 * Whether pull should delete a local note the remote no longer has: only a
 * copy that was synced before and hasn't been edited here since. A note the
 * remote has never seen is new on this device and is left for push.
 */
export function shouldDeleteLocal(local: string | null, base: string | undefined): boolean {
  return local !== null && base !== undefined && contentHash(local) === base;
}
