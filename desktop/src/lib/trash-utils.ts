/**
 * The app's own trash (issue 84): a deleted file is moved to the vault's
 * `.trash` folder under its own name, where Obsidian and Noteriv on the phone
 * keep theirs too. Where it came from and when it was deleted is kept in
 * `.noteriv/trash-info/<name in the trash>.json`, so the trash itself holds
 * nothing but the files.
 *
 * A deleted folder (issue 88) goes the same way, whole: it is one item in the
 * trash, with everything in it, and is put back or cleared as one. Folders
 * Obsidian put in `.trash` are listed too. A folder is only ever moved, never
 * copied: if it cannot be moved, it stays where it is.
 *
 * Files Obsidian or the phone put in `.trash` have no such note: they are
 * listed and can be put back at the top of the vault. Files deleted by
 * versions before 4.1.0 are in `.noteriv/trash`, each with a `.meta.json`
 * beside it, and are listed, restored and cleared as before.
 *
 * Only a file this app is sure it trashed is cleared on its own after 30
 * days: one with the modified time its note recorded (a move keeps it). A
 * note left behind, when the trash was emptied by hand or by another app,
 * so never gets a later file of the same name cleared. A file whose time
 * changed anyway (Git rewrites a committed one when a pull replays the
 * commit) keeps its note's folder and date, and stays until it is removed by
 * hand. So does a file whose deletion date is not known. Git sync never
 * commits the notes (see `commands_git.rs`).
 */

import { nameKey } from "./name-key";
import { childPath, fileNameOf, isWindowsPath, parentFolderOf } from "./file-path";

export interface TrashItem {
  /** Which file this is, for restoreFile and permanentDelete. */
  id: string;
  /** The name it had. */
  fileName: string;
  /** Where it was, as a full path. */
  originalPath: string;
  /** When it was deleted (ISO), or "" when that is not known. */
  deletedAt: string;
  /** The file in the trash. */
  contentFile: string;
  /** The note about it, or null when there is none. */
  metaFile: string | null;
  /** Whether this app noted its deletion, so that it is cleared after a while. */
  noted: boolean;
  /** A folder, with everything in it, rather than a file. */
  isDirectory: boolean;
}

/** The vault's trash folder. */
export function trashFolder(vaultPath: string): string {
  return childPath(vaultPath, ".trash");
}

/** Where the notes about trashed files are kept. */
function infoFolder(vaultPath: string): string {
  return childPath(childPath(vaultPath, ".noteriv"), "trash-info");
}

/** How long a note whose file is gone is kept before cleanup removes it. */
const LEFTOVER_NOTE_DAYS = 1;

/**
 * One change to the trash at a time: two files of the same name deleted
 * together must not both take "Plan.md", where the second would replace
 * the first.
 */
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
}

/** The trash of versions before 4.1.0. */
function oldTrashFolder(vaultPath: string): string {
  return childPath(childPath(vaultPath, ".noteriv"), "trash");
}

/** A path inside the vault written relative to it ("Projects/Plan.md") made full. */
function fullPath(vaultPath: string, path: string): string {
  if (path.startsWith("/") || isWindowsPath(path)) return path;
  return path.split(/[\\/]/).filter(Boolean).reduce(childPath, vaultPath);
}

/**
 * "Plan.md", or "Plan 1.md", "Plan 2.md"… when the name is taken. A folder
 * has no extension: "v1.2 notes" becomes "v1.2 notes 1".
 */
export function freeName(name: string, taken: (candidate: string) => boolean, isFolder = false): string {
  if (!taken(name)) return name;
  const dot = isFolder ? -1 : name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let n = 1; ; n++) {
    const candidate = `${stem} ${n}${ext}`;
    if (!taken(candidate)) return candidate;
  }
}

type Entry = { name: string; path: string; isDirectory: boolean; mtime?: number };

async function entriesIn(folder: string): Promise<Entry[]> {
  try {
    return await window.electronAPI.readDir(folder);
  } catch {
    return [];
  }
}

async function namesIn(folder: string): Promise<Set<string>> {
  return new Set((await entriesIn(folder)).map((e) => nameKey(e.name)));
}

/**
 * Move a file, or copy and delete it when moving is refused. A folder is
 * only moved: copying one and deleting it could lose what was not copied.
 */
async function moveFile(from: string, to: string, isDirectory = false): Promise<boolean> {
  if (await window.electronAPI.rename(from, to).catch(() => false)) return true;
  if (isDirectory) return false;
  const content = await window.electronAPI.readFile(from);
  if (content === null) return false;
  if (!(await window.electronAPI.writeFile(to, content))) return false;
  return window.electronAPI.deleteFile(from);
}

/**
 * Move a file or a folder to the vault's `.trash`, noting where it was. True
 * once it is in the trash; if the note could not be written, it is listed
 * like one another app trashed.
 */
export function trashFile(vaultPath: string, filePath: string): Promise<boolean> {
  return oneAtATime(async () => {
    if (!window.electronAPI) return false;

    const trash = trashFolder(vaultPath);
    const info = infoFolder(vaultPath);
    await window.electronAPI.createDir(trash);
    await window.electronAPI.createDir(info);

    const fileName = fileNameOf(filePath) || "unknown";
    const isDirectory = (await entriesIn(parentFolderOf(filePath))).some((e) => e.name === fileName && e.isDirectory);
    const inTrash = await namesIn(trash);
    const noted = await namesIn(info);
    // A name with an old note about it is passed over too.
    const name = freeName(fileName, (c) => inTrash.has(nameKey(c)) || noted.has(nameKey(`${c}.json`)), isDirectory);
    if (!(await moveFile(filePath, childPath(trash, name), isDirectory))) return false;

    const moved = (await entriesIn(trash)).find((e) => e.name === name);
    const meta = { originalPath: filePath, deletedAt: new Date().toISOString(), fileName, mtime: moved?.mtime ?? 0 };
    await window.electronAPI.writeFile(childPath(info, `${name}.json`), JSON.stringify(meta, null, 2)).catch(() => false);
    return true;
  });
}

type Meta = { originalPath?: string; deletedAt?: string; fileName?: string; mtime?: number };

/** Whether a note in trash-info is about this file, and not an older one of its name. */
function belongsTo(meta: Meta, entry: Entry): boolean {
  return typeof meta.mtime === "number" && meta.mtime > 0 && meta.mtime === entry.mtime;
}

async function readMeta(path: string): Promise<Meta | null> {
  const text = await window.electronAPI.readFile(path);
  if (!text) return null;
  try {
    const meta = JSON.parse(text);
    return meta && typeof meta === "object" ? meta : null;
  } catch {
    return null;
  }
}

/** A date that parses, or "". */
function knownDate(value: unknown): string {
  return typeof value === "string" && !Number.isNaN(new Date(value).getTime()) ? value : "";
}

/**
 * List all trashed files, newest first; those with no known date last.
 */
export async function listTrash(vaultPath: string): Promise<TrashItem[]> {
  if (!window.electronAPI) return [];
  const items: TrashItem[] = [];

  const trash = trashFolder(vaultPath);
  const info = infoFolder(vaultPath);
  const notes = await namesIn(info);
  for (const entry of await entriesIn(trash)) {
    const metaFile = childPath(info, `${entry.name}.json`);
    const hasNote = notes.has(nameKey(`${entry.name}.json`));
    const meta = hasNote ? await readMeta(metaFile) : null;
    if (meta) {
      const fileName = typeof meta.fileName === "string" && meta.fileName ? meta.fileName : entry.name;
      items.push({
        id: `trash:${entry.name}`,
        fileName,
        originalPath: typeof meta.originalPath === "string" && meta.originalPath
          ? fullPath(vaultPath, meta.originalPath)
          : childPath(vaultPath, fileName),
        deletedAt: knownDate(meta.deletedAt),
        contentFile: entry.path,
        metaFile,
        noted: belongsTo(meta, entry),
        isDirectory: entry.isDirectory,
      });
      continue;
    }
    // Noteriv on the phone names a deleted file "<milliseconds>_<name>".
    const phone = entry.isDirectory ? null : entry.name.match(/^(\d{12,14})_(.+)$/);
    const fileName = phone ? phone[2] : entry.name;
    items.push({
      id: `trash:${entry.name}`,
      fileName,
      originalPath: childPath(vaultPath, fileName),
      deletedAt: phone ? knownDate(new Date(Number(phone[1])).toISOString()) : "",
      contentFile: entry.path,
      // A note that cannot be read goes with it.
      metaFile: hasNote ? metaFile : null,
      noted: false,
      isDirectory: entry.isDirectory,
    });
  }

  // The trash of versions before 4.1.0.
  const old = oldTrashFolder(vaultPath);
  const oldEntries = await entriesIn(old);
  for (const metaEntry of oldEntries.filter((e) => e.name.endsWith(".meta.json"))) {
    const meta = await readMeta(metaEntry.path);
    if (!meta) continue;
    const id = metaEntry.name.slice(0, -".meta.json".length);
    // The MCP server names the file "<id>.md"; the app names it "<id>".
    const names = new Set(oldEntries.map((e) => e.name));
    const content = names.has(id) ? id : names.has(`${id}.md`) ? `${id}.md` : null;
    if (!content) continue;
    const fileName = typeof meta.fileName === "string" && meta.fileName ? meta.fileName : id;
    items.push({
      id: `old:${id}`,
      fileName,
      originalPath: typeof meta.originalPath === "string" && meta.originalPath
        ? fullPath(vaultPath, meta.originalPath)
        : childPath(vaultPath, fileName),
      deletedAt: knownDate(meta.deletedAt),
      contentFile: childPath(old, content),
      metaFile: metaEntry.path,
      noted: true,
      isDirectory: false,
    });
  }

  items.sort((a, b) => {
    if (!a.deletedAt || !b.deletedAt) return a.deletedAt ? -1 : b.deletedAt ? 1 : a.fileName.localeCompare(b.fileName);
    return new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime();
  });
  return items;
}

async function findItem(vaultPath: string, id: string): Promise<TrashItem | null> {
  return (await listTrash(vaultPath)).find((item) => item.id === id) ?? null;
}

/**
 * Put a trashed file back where it was. A file that is there now is kept,
 * and the restored one gets a number: "Plan 1.md".
 */
export function restoreFile(vaultPath: string, trashId: string): Promise<boolean> {
  return oneAtATime(async () => {
    if (!window.electronAPI) return false;
    const item = await findItem(vaultPath, trashId);
    if (!item) return false;

    // Its folder is made again first, in case it was deleted too.
    const folder = parentFolderOf(item.originalPath) || vaultPath;
    await window.electronAPI.createDir(folder);
    const there = await namesIn(folder);
    const name = freeName(fileNameOf(item.originalPath), (c) => there.has(nameKey(c)), item.isDirectory);
    if (!(await moveFile(item.contentFile, childPath(folder, name), item.isDirectory))) return false;
    if (item.metaFile) await window.electronAPI.deleteFile(item.metaFile);
    return true;
  });
}

/**
 * Delete one item in the trash for good, and its note once it is gone. A
 * folder is deleted with everything in it, so only one directly in the
 * vault's `.trash` is.
 */
async function removeItem(vaultPath: string, item: TrashItem): Promise<boolean> {
  let deleted: boolean;
  if (item.isDirectory) {
    const inTrash = parentFolderOf(item.contentFile) === trashFolder(vaultPath);
    deleted = inTrash && (await window.electronAPI.deleteDir(item.contentFile).catch(() => false));
  } else {
    deleted = await window.electronAPI.deleteFile(item.contentFile).catch(() => false);
  }
  // A note whose file is still there would let it be cleared later; one whose
  // file is gone is cleared by cleanupOldTrash.
  if (deleted && item.metaFile) await window.electronAPI.deleteFile(item.metaFile).catch(() => false);
  return deleted;
}

/**
 * Permanently delete a file or folder from the trash.
 */
export function permanentDelete(vaultPath: string, trashId: string): Promise<boolean> {
  return oneAtATime(async () => {
    if (!window.electronAPI) return false;
    const item = await findItem(vaultPath, trashId);
    if (!item) return false;
    return removeItem(vaultPath, item);
  });
}

/**
 * Empty the entire trash. False when something in it could not be deleted.
 */
export function emptyTrash(vaultPath: string): Promise<boolean> {
  return oneAtATime(async () => {
    if (!window.electronAPI) return false;
    let all = true;
    for (const item of await listTrash(vaultPath)) {
      if (!(await removeItem(vaultPath, item))) all = false;
    }
    return all;
  });
}

/**
 * Remove files this app trashed more than `days` days ago. Files Obsidian or
 * the phone put in the trash are left for their owner to clear.
 *
 * Notes about a file that is no longer in the trash are removed too, once
 * they are a day old: a newer one may belong to a file that sync is moving
 * into the trash right now.
 */
export function cleanupOldTrash(vaultPath: string, days: number = 30): Promise<number> {
  return oneAtATime(async () => {
    if (!window.electronAPI) return 0;
    const now = Date.now();
    const cutoff = now - days * 24 * 60 * 60 * 1000;
    let removed = 0;
    for (const item of await listTrash(vaultPath)) {
      if (!item.noted || !item.deletedAt) continue;
      if (new Date(item.deletedAt).getTime() >= cutoff) continue;
      if (await removeItem(vaultPath, item)) removed++;
    }

    const inTrash = new Map((await entriesIn(trashFolder(vaultPath))).map((e) => [e.name, e]));
    const leftoverBefore = now - LEFTOVER_NOTE_DAYS * 24 * 60 * 60 * 1000;
    for (const note of await entriesIn(infoFolder(vaultPath))) {
      if (note.isDirectory || !note.name.endsWith(".json")) continue;
      if (inTrash.has(note.name.slice(0, -".json".length))) continue;
      const meta = await readMeta(note.path);
      const written = meta?.deletedAt ? new Date(meta.deletedAt).getTime() : note.mtime ?? 0;
      if (Number.isFinite(written) && written > leftoverBefore) continue;
      await window.electronAPI.deleteFile(note.path);
    }
    return removed;
  });
}
