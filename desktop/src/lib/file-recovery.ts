/**
 * File recovery system — local snapshots for recovering previous versions of notes.
 * Snapshots are stored in `.noteriv/snapshots/` within the vault directory.
 */

const SNAPSHOT_DIR = ".noteriv/snapshots";
const MAX_SNAPSHOTS_PER_FILE = 50;
/** How far apart the versions are that autosave keeps of a note which is being written in. */
const AUTOSAVE_KEEPS_EVERY = 10 * 60_000;

/** When the last snapshot of a file was taken since the app started, and the text in it. */
const lastKept = new Map<string, number>();
const lastText = new Map<string, string>();
/** The text autosave last wrote to a file, and the text of a file that a restore has kept already. */
const autosaved = new Map<string, string>();
const restoreKept = new Map<string, string>();

/**
 * Sanitize a file path into a safe snapshot prefix.
 */
function relativeSnapshotPath(filePath: string, vaultPath: string): string {
  const root = vaultPath.replace(/\\/g, "/").replace(/\/+$/, "");
  const candidate = filePath.replace(/\\/g, "/");
  const caseInsensitive = /^[a-z]:\//i.test(root);
  const comparableRoot = caseInsensitive ? root.toLowerCase() : root;
  const comparableCandidate = caseInsensitive ? candidate.toLowerCase() : candidate;
  const prefix = comparableRoot === "/" ? "/" : `${comparableRoot}/`;
  return comparableCandidate.startsWith(prefix)
    ? candidate.slice(prefix.length)
    : candidate;
}

function sanitizedSnapshotStem(relativePath: string): string {
  return relativePath
    .replace(/[/\\]/g, "__")
    .replace(/\.(md|markdown)$/i, "")
    .replace(/[^a-zA-Z0-9_\-]/gu, "_");
}

function snapshotPathHash(relativePath: string): string {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(relativePath.replace(/\\/g, "/"))) {
    hash ^= byte;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function legacySnapshotPrefix(filePath: string, vaultPath: string): string {
  const sanitized = sanitizedSnapshotStem(relativeSnapshotPath(filePath, vaultPath));
  if (sanitized.length <= 180) return sanitized;

  let hash = 2166136261;
  for (let index = 0; index < sanitized.length; index++) {
    hash ^= sanitized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${sanitized.slice(0, 180)}--${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function hasUnambiguousLegacyPrefix(filePath: string, vaultPath: string): boolean {
  const relative = relativeSnapshotPath(filePath, vaultPath).replace(/\.(md|markdown)$/i, "");
  return /^[a-zA-Z0-9-]+$/.test(relative);
}

export function snapshotPrefix(filePath: string, vaultPath: string): string {
  const relative = relativeSnapshotPath(filePath, vaultPath);
  const sanitized = sanitizedSnapshotStem(relative).slice(0, 170);
  return `${sanitized}--${snapshotPathHash(relative)}`;
}

/**
 * Save a snapshot of the current content before saving.
 * Stores the content as a timestamped markdown file in the snapshots directory.
 * Enforces a maximum of MAX_SNAPSHOTS_PER_FILE snapshots per file.
 */
export async function saveSnapshot(
  vaultPath: string,
  filePath: string,
  content: string
): Promise<void> {
  if (!window.electronAPI) return;
  if (!content.trim()) return;
  // Put aside a moment ago, when an older version took the note's place.
  const already = restoreKept.get(filePath) === content;
  restoreKept.delete(filePath);
  if (already) return;

  const snapshotDir = `${vaultPath}/${SNAPSHOT_DIR}`;
  await window.electronAPI.createDir(snapshotDir);

  const prefix = snapshotPrefix(filePath, vaultPath);
  // Two in the same millisecond would be one file.
  const timestamp = Math.max(Date.now(), (lastKept.get(filePath) ?? 0) + 1);
  lastKept.set(filePath, timestamp);
  const snapshotPath = `${snapshotDir}/${prefix}-${timestamp}.md`;

  if (await window.electronAPI.writeFile(snapshotPath, content)) lastText.set(filePath, content);

  // Enforce max snapshots per file
  const snapshots = await listSnapshots(vaultPath, filePath, false);
  if (snapshots.length > MAX_SNAPSHOTS_PER_FILE) {
    const toDelete = snapshots.slice(MAX_SNAPSHOTS_PER_FILE);
    for (const snap of toDelete) {
      await window.electronAPI.deleteFile(snap.path);
    }
  }
}

/**
 * Before autosave writes over a file: `replaced` is what the file holds. A
 * text that was saved by hand, came with the file or was restored is always
 * kept. One that autosave wrote is kept every ten minutes, so that a day of
 * writing does not push everything older out of the list.
 */
export async function snapshotBeforeAutosave(vaultPath: string, filePath: string, replaced: string, now = Date.now()): Promise<void> {
  // Kept already, and the file could not be written then: it is tried again every few seconds.
  if (lastText.get(filePath) === replaced) return;
  const age = now - (lastKept.get(filePath) ?? 0);
  if (autosaved.get(filePath) === replaced && age >= 0 && age < AUTOSAVE_KEEPS_EVERY) return;
  await saveSnapshot(vaultPath, filePath, replaced);
}

/** Autosave wrote this text to the file. */
export function noteAutosaved(filePath: string, written: string): void {
  autosaved.set(filePath, written);
}

/**
 * Before an older version takes the place of a note's text: `shown` is that
 * text, `saved` what the file holds. The next save writes the older version,
 * and what was there must be in the list by then.
 */
export async function snapshotBeforeRestore(vaultPath: string, filePath: string, saved: string, shown: string): Promise<void> {
  autosaved.delete(filePath);
  // The next save keeps what is in the file. Only what is not in it is at stake.
  if (shown === saved) return;
  await saveSnapshot(vaultPath, filePath, saved);
  await saveSnapshot(vaultPath, filePath, shown);
  restoreKept.set(filePath, saved);
}

export interface Snapshot {
  timestamp: number;
  path: string;
  size: number;
  content: string;
}

/**
 * List all snapshots for a given file, newest first.
 */
export async function getSnapshots(
  vaultPath: string,
  filePath: string
): Promise<Snapshot[]> {
  return listSnapshots(vaultPath, filePath, true);
}

async function listSnapshots(
  vaultPath: string,
  filePath: string,
  includeLegacy: boolean,
): Promise<Snapshot[]> {
  if (!window.electronAPI) return [];

  const snapshotDir = `${vaultPath}/${SNAPSHOT_DIR}`;
  const prefix = snapshotPrefix(filePath, vaultPath);
  const legacyPrefix = legacySnapshotPrefix(filePath, vaultPath);
  const legacyIsUnambiguous = includeLegacy && hasUnambiguousLegacyPrefix(filePath, vaultPath);

  let entries: { name: string; path: string; isDirectory: boolean }[];
  try {
    entries = await window.electronAPI.readDir(snapshotDir);
  } catch {
    return [];
  }

  const snapshots: Snapshot[] = [];

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    if (!entry.name.endsWith(".md")) continue;
    const prefixes = legacyIsUnambiguous ? [prefix, legacyPrefix] : [prefix];
    const matchingPrefix = prefixes.find((candidate) => entry.name.startsWith(`${candidate}-`));
    if (!matchingPrefix) continue;

    // Extract timestamp from filename: prefix-{timestamp}.md
    const tsStr = entry.name.slice(matchingPrefix.length + 1, -3);
    const timestampMatch = tsStr.match(/^(\d{13})(?:-[0-9a-f]{8})?$/i);
    if (!timestampMatch) continue;
    const timestamp = Number(timestampMatch[1]);

    // Read file to get size
    const content = await window.electronAPI.readFile(entry.path);
    const size = content ? new Blob([content]).size : 0;

    snapshots.push({
      timestamp,
      path: entry.path,
      size,
      content: content ?? "",
    });
  }

  // Sort newest first
  snapshots.sort((a, b) => b.timestamp - a.timestamp);
  return snapshots;
}

/**
 * Load a snapshot's content by its path.
 */
export async function loadSnapshot(snapshotPath: string): Promise<string | null> {
  if (!window.electronAPI) return null;
  return window.electronAPI.readFile(snapshotPath);
}

/**
 * Delete snapshots older than maxAge days.
 * @param maxAge - Maximum age in days (default 30)
 */
export async function cleanOldSnapshots(
  vaultPath: string,
  maxAge: number = 30
): Promise<void> {
  if (!window.electronAPI) return;

  const snapshotDir = `${vaultPath}/${SNAPSHOT_DIR}`;
  let entries: { name: string; path: string; isDirectory: boolean }[];
  try {
    entries = await window.electronAPI.readDir(snapshotDir);
  } catch {
    return;
  }

  const cutoff = Date.now() - maxAge * 24 * 60 * 60 * 1000;

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    if (!entry.name.endsWith(".md")) continue;

    // Extract timestamp from the end of the filename
    const match = entry.name.match(/-(\d+)(?:-[0-9a-f]+)?\.md$/i);
    if (!match) continue;

    const timestamp = parseInt(match[1], 10);
    if (isNaN(timestamp)) continue;

    if (timestamp < cutoff) {
      await window.electronAPI.deleteFile(entry.path);
    }
  }
}
