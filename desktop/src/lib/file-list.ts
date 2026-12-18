/**
 * How the file list is ordered, which files are left out of searches and
 * suggestions, and where a new note goes.
 */

import { formatDate } from "./bases/dates";

export type FileSort =
  | "manual"
  | "nameAsc"
  | "nameDesc"
  | "modifiedNew"
  | "modifiedOld"
  | "createdNew"
  | "createdOld";

export const FILE_SORTS: { value: FileSort; label: string }[] = [
  { value: "manual", label: "My own order" },
  { value: "nameAsc", label: "File name (A to Z)" },
  { value: "nameDesc", label: "File name (Z to A)" },
  { value: "modifiedNew", label: "Modified (new to old)" },
  { value: "modifiedOld", label: "Modified (old to new)" },
  { value: "createdNew", label: "Created (new to old)" },
  { value: "createdOld", label: "Created (old to new)" },
];

export interface ListedEntry {
  name: string;
  isDirectory: boolean;
  /** Milliseconds; absent from older backends. */
  mtime?: number;
  ctime?: number;
}

/**
 * A comparison of names the way a person sorts them: capitals and accents
 * aside, numbers by value ("Note 2" before "Note 10"), in the system's
 * language. A system set to the "C" locale would sort by character code,
 * every capital before every small letter, so there English rules are used.
 */
export function nameComparer(locale?: string): (a: string, b: string) => number {
  const options = { numeric: true, sensitivity: "base" } as const;
  const own = new Intl.Collator(locale, options);
  const usable = !/posix/i.test(own.resolvedOptions().locale);
  return (usable ? own : new Intl.Collator("en", options)).compare;
}

export const compareNames = nameComparer();

/**
 * Order one folder's entries. Folders always come before files. "manual"
 * keeps the order the user dragged things into (`order` lists names), with
 * anything not in that list after it, by name.
 */
export function sortFileEntries<T extends ListedEntry>(entries: T[], sort: FileSort, order?: string[]): T[] {
  const byName = (a: T, b: T) => compareNames(a.name, b.name);
  const foldersFirst = (a: T, b: T) => Number(b.isDirectory) - Number(a.isDirectory);
  const sorted = [...entries];

  if (sort === "manual") {
    if (!order || order.length === 0) return entries;
    const position = new Map(order.map((name, i) => [name, i]));
    return sorted.sort((a, b) => {
      const ai = position.get(a.name);
      const bi = position.get(b.name);
      if (ai !== undefined && bi !== undefined) return ai - bi;
      if (ai !== undefined) return -1;
      if (bi !== undefined) return 1;
      return 0;
    });
  }

  const compare: Record<Exclude<FileSort, "manual">, (a: T, b: T) => number> = {
    nameAsc: byName,
    nameDesc: (a, b) => byName(b, a),
    modifiedNew: (a, b) => (b.mtime ?? 0) - (a.mtime ?? 0) || byName(a, b),
    modifiedOld: (a, b) => (a.mtime ?? 0) - (b.mtime ?? 0) || byName(a, b),
    createdNew: (a, b) => (b.ctime ?? 0) - (a.ctime ?? 0) || byName(a, b),
    createdOld: (a, b) => (a.ctime ?? 0) - (b.ctime ?? 0) || byName(a, b),
  };
  return sorted.sort((a, b) => foldersFirst(a, b) || compare[sort](a, b));
}

/** The patterns in the "Excluded files" setting: one per line, blank lines and # comments ignored. */
export function parseExcludedPatterns(setting: string | null | undefined): string[] {
  return (setting ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\\/g, "/").replace(/^\/+/, ""))
    .filter((line) => line !== "" && !line.startsWith("#"));
}

/**
 * Whether a path inside the vault is excluded. A pattern is a folder or file
 * path from the top of the vault ("Archive", "Templates/Old.md"), or
 * "*.ext" for every file with that ending. The backend's search uses the
 * same rule (`search.rs`).
 */
export function isExcludedPath(relativePath: string, patterns: string[]): boolean {
  if (patterns.length === 0) return false;
  const path = relativePath.replace(/\\/g, "/").toLowerCase();
  return patterns.some((raw) => {
    const pattern = raw.toLowerCase();
    if (pattern.startsWith("*")) return pattern.length > 1 && path.endsWith(pattern.slice(1));
    const folder = pattern.replace(/\/+$/, "");
    return path === folder || path.startsWith(folder + "/");
  });
}

export type NewNoteLocation = "root" | "current" | "folder";

/**
 * The folder a new note is created in: the top of the vault, the folder of
 * the note that is open, or a folder named in the settings.
 */
export function newNoteFolder(
  vaultPath: string,
  location: NewNoteLocation,
  folder: string,
  activeFile: string | null
): string {
  if (location === "current" && activeFile) {
    // Inside this vault, not in a folder beside it whose name starts the
    // same way: "/notes-old/a.md" is not in "/notes".
    const root = vaultPath.replace(/[\\/]+$/, "");
    const after = activeFile.charAt(root.length);
    if (activeFile.startsWith(root) && (after === "/" || after === "\\")) {
      const cut = Math.max(activeFile.lastIndexOf("/"), activeFile.lastIndexOf("\\"));
      if (cut >= root.length) return activeFile.slice(0, cut);
    }
  }
  if (location === "folder") {
    const clean = insideVault(folder);
    if (clean) return `${vaultPath}/${clean}`;
  }
  return vaultPath;
}

/**
 * A path inside the vault as a setting holds it: slashes one way and none
 * at the ends. "" when nothing is set, and when the path would lead out of
 * the vault.
 */
export function insideVault(path: string): string {
  const clean = path.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return clean && !clean.split("/").includes("..") ? clean : "";
}

/**
 * The folder a unique note is created in: its own folder when the settings
 * name one, and where every new note goes when they do not.
 */
export function uniqueNoteFolder(
  vaultPath: string,
  ownFolder: string,
  location: NewNoteLocation,
  folder: string,
  activeFile: string | null
): string {
  const own = insideVault(ownFolder);
  return own ? `${vaultPath}/${own}` : newNoteFolder(vaultPath, location, folder, activeFile);
}

/**
 * The note a template setting names, or null when none is set.
 * "Templates/Zettel" and "Templates/Zettel.md" are the same note.
 */
export function templatePath(vaultPath: string, template: string): string | null {
  const clean = insideVault(template);
  if (!clean) return null;
  return `${vaultPath}/${/\.(md|markdown)$/i.test(clean) ? clean : `${clean}.md`}`;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** A note name made from the time, to the minute: 202611131045. */
export function timestampName(date: Date): string {
  return (
    pad(date.getFullYear(), 4) + pad(date.getMonth() + 1) + pad(date.getDate()) + pad(date.getHours()) + pad(date.getMinutes())
  );
}

/** How a unique note is named when the settings say nothing: the time to the minute. */
export const UNIQUE_NOTE_FORMAT = "YYYYMMDDHHmm";

/**
 * The name a format gives a moment. The format is written the way
 * Moment.js and Obsidian write one: YYYY, MM, DD, HH, mm, ss and the rest,
 * with text in [brackets] taken as it is. What a file name cannot hold
 * becomes a dash.
 */
export function uniqueNoteName(date: Date, format: string): string {
  const written = formatDate(date.getTime(), format.trim() || UNIQUE_NOTE_FORMAT);
  const safe = written
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  return safe || timestampName(date);
}

/**
 * A unique note's name that is not taken. When the name of this minute is,
 * the next free minute is used, as Zettelkasten tools do. A format that
 * does not show the minute gives the same name again, and is numbered
 * instead: "2026-12-15-2".
 */
export function nextUniqueName(date: Date, format: string, taken: (name: string) => boolean): string {
  const first = uniqueNoteName(date, format);
  if (!taken(first)) return first;
  const candidate = new Date(date.getTime());
  let last = first;
  for (let i = 0; i < 10000; i++) {
    candidate.setMinutes(candidate.getMinutes() + 1);
    const name = uniqueNoteName(candidate, format);
    if (name === last) break;
    if (!taken(name)) return name;
    last = name;
  }
  for (let n = 2; n < 10000; n++) {
    const name = `${first}-${n}`;
    if (!taken(name)) return name;
  }
  return `${first}-${date.getTime()}`;
}
