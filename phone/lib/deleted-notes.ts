/**
 * The notes deleted or renamed in the app that Git sync has yet to delete on
 * the remote (Settings, Sync deletions).
 *
 * That a note is missing from the phone does not say it was deleted. The app
 * may have been closed in the middle of saving it, the phone may have no
 * room for it, its name may be too long, or the system may fail to list a
 * folder. Taken for deletions, those would empty the remote, and every other
 * device after it. So a deletion is written down here when it is made in the
 * app, with a hash of the text, and sync deletes nothing on the remote that
 * is not on this list or has another text by then. A note missing for any
 * other reason comes back from the remote.
 *
 * The list is kept in `.noteriv/deleted.json` in the vault, which sync leaves
 * alone, and apart from the state of the last sync, which a running sync
 * writes over. Whatever goes wrong with it must make a note come back, never
 * delete one: a list that cannot be saved is removed, and an entry counts for
 * nothing once that state has forgotten the note, as it does before the
 * remote is asked to delete it.
 */

import { displayPath } from '@/lib/display-path';
import * as FS from '@/lib/file-system';
import { TooManyRequests, type ServerReach } from '@/lib/in-time';
import { contentHash, forget, loadSyncState, unchangedOnServer, vaultFileUri, vaultRelativePath, type SyncOptions, type SyncState } from '@/lib/sync-state';
import { writeWhole } from '@/lib/write-whole';

const LIST_FILE = '.noteriv/deleted.json';

/** A note gone from its path. An entry is never changed, only replaced, so a sync can tell whether it is still the one it read. */
interface DeletedNote {
  /**
   * The hash of the text the remote must still have. For a deleted note that
   * is the text it had. For a renamed one it is the text the phone and the
   * remote last agreed on: what was typed since goes up under the new name.
   */
  hash: string;
  /** Its new path, when it was renamed. */
  to?: string;
  /** Its name in the trash when it was deleted, or that of the folder it went there with. */
  trash?: string;
}

/** Whether push uploads a note by this path: those lib/file-system.ts lists. */
const uploads = (path: string) => /\.(md|markdown)$/.test(path) && !path.split('/').some((part) => part.startsWith('.'));

/** `{ "version": 1, "notes": { "Old.md": { "hash": "1a2b3c4d:12", "trash": "1766400000000_Old.md" } } }` */
function parseList(text: string | null): Map<string, DeletedNote> {
  const notes = new Map<string, DeletedNote>();
  try {
    const saved = (JSON.parse(text ?? 'null') as { notes?: unknown } | null)?.notes;
    for (const [path, value] of Object.entries(saved ?? {})) {
      const { hash, to, trash } = (value ?? {}) as Record<string, unknown>;
      if (typeof hash !== 'string') continue;
      notes.set(path, { hash, ...(typeof to === 'string' ? { to } : {}), ...(typeof trash === 'string' ? { trash } : {}) });
    }
  } catch {
    // A list that cannot be read is an empty one: the notes come back.
  }
  return notes;
}

export class DeletedNotes {
  private constructor(private readonly vaultPath: string, private readonly notes: Map<string, DeletedNote>) {}

  static async load(vaultPath: string): Promise<DeletedNotes> {
    return new DeletedNotes(vaultPath, parseList(await FS.readFile(vaultFileUri(vaultPath, LIST_FILE))));
  }

  /** Save the list. One the phone cannot save, or with nothing on it, is removed: an older one would still have what went off it. */
  private save(): void {
    const uri = vaultFileUri(this.vaultPath, LIST_FILE);
    if (this.notes.size > 0 && writeWhole(uri, JSON.stringify({ version: 1, notes: Object.fromEntries(this.notes) }))) return;
    FS.deleteFile(uri);
  }

  exists(path: string): boolean {
    return FS.fileExists(vaultFileUri(this.vaultPath, path));
  }

  paths(): string[] {
    return [...this.notes.keys()];
  }

  get(path: string): DeletedNote | undefined {
    return this.notes.get(path);
  }

  /** Whether the note at this path was deleted or renamed here when it had this text. */
  has(path: string, hash: string | undefined): boolean {
    return hash !== undefined && this.notes.get(path)?.hash === hash;
  }

  /** The user just deleted these notes, each a path and the hash of its text. */
  deleted(notes: ReadonlyMap<string, string>, trash: string): void {
    for (const [path, hash] of notes) {
      if (this.exists(path)) continue;
      // A note renamed before it was deleted is gone under its old name too.
      for (const [from, entry] of this.notes) if (entry.to === path) this.notes.set(from, { hash, trash });
      this.notes.set(path, { hash, trash });
    }
    this.save();
  }

  /**
   * The user just renamed these notes, each from one path to another. One
   * renamed to something sync does not upload stays off the list, so the
   * remote keeps it.
   */
  renamed(moves: readonly { from: string; to: string; hash: string }[]): void {
    for (const { from, to, hash } of moves) {
      if (!uploads(to) || this.exists(from) || !this.exists(to)) continue;
      for (const [first, entry] of this.notes) if (entry.to === from) this.notes.set(first, { ...entry, to });
      this.notes.set(from, { hash, to });
    }
    this.save();
  }

  /** Take what was restored from the trash off the list. */
  restored(trash: string): void {
    this.drop(this.paths().filter((path) => this.notes.get(path)?.trash === trash));
  }

  /** Take notes off the list. */
  drop(paths: readonly string[]): void {
    if (paths.filter((path) => this.notes.delete(path)).length > 0) this.save();
  }

  /**
   * Leave out what is no longer so: a note that is there again, and one
   * renamed whose new file is missing, which says nothing about why. With
   * the state of the last sync, also a note the phone and the remote do not
   * agree on, as when the vault was connected to another repository.
   */
  settle(state?: SyncState): void {
    this.drop(this.paths().filter((path) => {
      const to = this.notes.get(path)?.to;
      return this.exists(path) || (to !== undefined && !this.exists(to)) || (state !== undefined && state.files[path] === undefined);
    }));
  }

  /** Whether the server has what a note was renamed to, with the text it has on the phone. A deleted note waits for nothing. */
  async arrived(entry: DeletedNote, state: SyncState, onServer: (path: string) => boolean): Promise<boolean> {
    if (entry.to === undefined) return true;
    const text = await FS.readFile(vaultFileUri(this.vaultPath, entry.to));
    return text !== null && state.files[entry.to] === contentHash(text) && onServer(entry.to);
  }
}

// Loaded once per vault and kept: the screens add to the list while a sync goes through it.
const loading = new Map<string, Promise<DeletedNotes>>();

export function loadDeletedNotes(vaultPath: string): Promise<DeletedNotes> {
  const key = displayPath(vaultPath).replace(/\/*$/, '/');
  let notes = loading.get(key);
  if (!notes) loading.set(key, notes = DeletedNotes.load(vaultPath));
  return notes;
}

/** Drop what was loaded, for tests. */
export function forgetDeletedNotes(): void {
  loading.clear();
}

/** Empty a vault's list: its notes come back from the remote. */
export async function clearDeletedNotes(vaultPath: string): Promise<void> {
  const deleted = await loadDeletedNotes(vaultPath);
  deleted.drop(deleted.paths());
}

/**
 * What a sync has to send. One that sends no deletions forgets them: with
 * the setting on again later, only notes deleted from then on are.
 */
export async function deletionsToSend(vaultPath: string, state: SyncState, options: SyncOptions): Promise<DeletedNotes | null> {
  if (!options.sendDeletions) {
    await clearDeletedNotes(vaultPath);
    return null;
  }
  const deleted = await loadDeletedNotes(vaultPath);
  deleted.settle(state);
  return deleted;
}

// ── What the screens call ──

/** Where a vault syncs, for one whose syncs send deletions. Null when nothing is to be written down. */
export type SendsTo = { remote: string; branch?: string } | null;

/** The notes a file or folder in the list stands for, by their paths in the vault, with the hashes of their texts. */
async function notesAt(vaultPath: string, uri: string): Promise<Map<string, string>> {
  const notes = new Map<string, string>();
  if (FS.dirExists(uri)) {
    for (const entry of FS.readDir(uri)) for (const [path, hash] of await notesAt(vaultPath, entry.path)) notes.set(path, hash);
    return notes;
  }
  const path = vaultRelativePath(vaultPath, uri);
  const text = /\.(md|markdown)$/i.test(path) ? await FS.readFile(uri) : null;
  if (text !== null) notes.set(path, contentHash(text));
  return notes;
}

/** Move a note, or a folder with all in it, to the vault's trash. False when it could not be moved. */
export async function trashEntry(vaultPath: string, uri: string, sendsTo: SendsTo): Promise<boolean> {
  const deleted = await loadDeletedNotes(vaultPath);
  const notes = sendsTo ? await notesAt(vaultPath, uri) : new Map<string, string>();
  const trash = FS.trashFile(uri, vaultPath);
  if (trash === null) return false;
  if (notes.size > 0) deleted.deleted(notes, trash);
  return true;
}

/** Give a note or a folder another name in the same place. False when it could not be renamed. */
export async function renameEntry(vaultPath: string, uri: string, newName: string, sendsTo: SendsTo): Promise<boolean> {
  const deleted = await loadDeletedNotes(vaultPath);
  const notes = sendsTo ? await notesAt(vaultPath, uri) : new Map<string, string>();
  const agreed = sendsTo && notes.size > 0 ? (await loadSyncState(vaultPath, sendsTo.remote, sendsTo.branch)).files : {};
  if (!FS.rename(uri, newName)) return false;
  const old = vaultRelativePath(vaultPath, uri).replace(/\/+$/, '');
  const now = old.slice(0, old.lastIndexOf('/') + 1) + newName;
  const moves = [...notes].map(([from, hash]) => ({ from, to: now + from.slice(old.length), hash: agreed[from] ?? hash }));
  if (moves.length > 0) deleted.renamed(moves);
  return true;
}

/** Put something in the trash back into the vault. False when it could not be moved. */
export async function restoreEntry(vaultPath: string, trashedUri: string): Promise<boolean> {
  const deleted = await loadDeletedNotes(vaultPath);
  // First, so that nothing on the list is ever back on the phone.
  deleted.restored(displayPath(trashedUri).replace(/\/+$/, '').split('/').pop() ?? '');
  return FS.restoreFromTrash(trashedUri, vaultPath);
}

// ── What push calls ──

/** What sending deletions needs of a server. */
export interface DeletionServer {
  /** The sha it lists for a file is the version it deletes (GitHub, Gitea, Forgejo). */
  bySha: boolean;
  /** A note's text on the server, and the version of it the server deletes. */
  read(path: string): Promise<{ content: string; version?: string }>;
  /** Delete a note that still is this version. Throws when the server refuses, as it does when the note was changed since. */
  remove(path: string, version: string): Promise<void>;
}

/**
 * Delete on the server the notes on the list, each only if the server still
 * has the text it had here. A note changed there since stays, and the next
 * pull brings it back. Run after the uploads, with `listed` the sha of every
 * file the server has, those just uploaded included.
 *
 * Each is asked for once. Before that the state of the last sync forgets it
 * (`save`), which takes it off the list too: when the answer is lost, or the
 * app closed, nobody can say whether the server deleted it. If it did not,
 * the note comes back. If it did, a note made or restored under its name
 * since, there or here, is a new one, not one to delete.
 */
export async function sendDeletions(
  deleted: DeletedNotes,
  state: SyncState,
  listed: ReadonlyMap<string, string | undefined>,
  server: DeletionServer,
  save: () => boolean,
  reach: ServerReach,
  result: { pushed: number; errors: string[] },
  onDone: () => void,
): Promise<void> {
  for (const path of deleted.paths()) {
    const entry = deleted.get(path);
    try {
      if (!entry) continue;
      const agreed = state.files[path];
      if (!listed.has(path) || agreed === undefined) {
        // Deleted there as well, or a note of the server's that the phone never had.
        if (!listed.has(path)) forget(state, path);
        deleted.drop([path]);
        continue;
      }
      if (!(await deleted.arrived(entry, state, (to) => listed.has(to)))) continue;
      const sha = listed.get(path);
      let there: { hash: string; version?: string } = { hash: agreed, version: sha };
      if (!server.bySha || !unchangedOnServer(state, path, sha)) {
        const { content, version } = await server.read(path);
        reach.answered();
        there = { hash: contentHash(content), version };
      }
      // Meanwhile the user may have made the note again, restored it or renamed it once more.
      if (deleted.get(path) !== entry || deleted.exists(path)) continue;
      if (there.hash !== entry.hash) {
        deleted.drop([path]);
        continue;
      }
      if (!there.version) {
        deleted.drop([path]);
        throw new Error('The server does not say which version of the note it has, so it was left there.');
      }

      const agreedSha = state.shas?.[path];
      forget(state, path);
      delete state.head;
      /** The server deleted nothing: the note stays on the list for the next sync. */
      const later = () => {
        state.files[path] = agreed;
        if (agreedSha !== undefined) (state.shas ??= {})[path] = agreedSha;
      };
      if (!save()) {
        later();
        throw new Error('The phone could not save that it was deleted. It may have no room left.');
      }
      try {
        await server.remove(path, there.version);
      } catch (error) {
        if (error instanceof TooManyRequests) {
          later();
          throw error;
        }
        if (deleted.get(path) === entry) deleted.drop([path]);
        throw error;
      }
      reach.answered();
      if (deleted.get(path) === entry) deleted.drop([path]);
      result.pushed++;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (await reach.failed(error)) {
        result.errors.push(`Push failed: ${message}`);
        return;
      }
      result.errors.push(`Delete ${path}: ${message}`);
    } finally {
      onDone();
    }
  }
}
