/**
 * When each file in a vault was made, as this phone has seen it. The Created
 * sort orders go by these dates.
 *
 * Android does not tell an app when a file was made: asked for its creation
 * time, it gives the time the file was last modified, so an order by that
 * time is the Modified order again. The app keeps the dates itself instead,
 * in `.noteriv/created.json` in the vault. Sync leaves that file alone, so
 * the record is this phone's own.
 *
 * A file's date is the earliest time the app has seen for it. The first
 * time the app sees a file (its folder is listed, or the editor is about to
 * save it) that is the earliest of the note's `created` property, which
 * Noteriv on a computer fills in with "Fill in created and modified", and
 * the file's creation, modification and access times. On Android the access
 * time is when the file was made: the storage apps keep their files in does
 * not update it (see modules/noteriv-file-times). So a note gets the moment
 * it was made, unless its file was replaced since, as when sync downloads it
 * again. Once a session the file's times are looked at again, and a date
 * later than one of them moves back to it: a file cannot be younger than
 * a time it already had. Git sync gives the files it downloads the times of
 * their commits (lib/commit-times.ts) and has them looked at again then, so
 * such a note gets the date of its first commit at once. Edits only make a
 * file's times later, so they do not change its date, and a rename in the
 * app takes the date along.
 */

import * as FS from '@/lib/file-system';
import { displayPath } from '@/lib/display-path';
import { accessTime } from '@/lib/file-times-native';
import { readProperties } from '@/lib/properties';
import { writeWhole } from '@/lib/write-whole';
import type { FileEntry } from '@/types';

const RECORD = '.noteriv/created.json';

function known(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** The earliest of some times, leaving out those that are not known. */
function earliest(...values: (number | undefined)[]): number | undefined {
  const times = values.map(known).filter((t): t is number => t !== undefined);
  return times.length > 0 ? Math.min(...times) : undefined;
}

/** The earliest time the device has for a file: its creation, modification or access time. */
function earliestFileTime(uri: string, entry: { createdAt?: number; modifiedAt?: number }): number | undefined {
  return earliest(entry.createdAt, entry.modifiedAt, accessTime(uri));
}

const PROPERTY_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/**
 * A property value as a time: 2026-12-16, 2026-12-16T09:35 (what the desktop
 * writes), 2026-12-16 09:35:10, with or without a time zone. A date or time
 * without a zone is the phone's local time. Anything else is no date.
 */
export function parsePropertyDate(value: unknown): number | undefined {
  if (value instanceof Date) return known(value.getTime());
  if (typeof value !== 'string') return undefined;
  const match = PROPERTY_DATE.exec(value.trim());
  if (!match) return undefined;
  const [, year, month, day, hours = '0', minutes = '0', seconds = '0', fraction = '0', zone] = match;
  const parts = [+year, +month - 1, +day, +hours, +minutes, +seconds, +fraction.slice(0, 3).padEnd(3, '0')] as const;
  // 2026-02-30 and 25:00 are not times: Date would quietly move them on.
  const check = new Date(Date.UTC(...parts));
  if (check.getUTCFullYear() !== parts[0] || check.getUTCMonth() !== parts[1] || check.getUTCDate() !== parts[2]
    || check.getUTCHours() !== parts[3] || check.getUTCMinutes() !== parts[4] || check.getUTCSeconds() !== parts[5]) {
    return undefined;
  }
  if (!zone) return known(new Date(...parts).getTime());
  if (zone.toUpperCase() === 'Z') return known(check.getTime());
  const digits = zone.slice(1).replace(':', '');
  const offset = (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2) || 0)) * (zone[0] === '-' ? -1 : 1);
  return known(check.getTime() - offset * 60_000);
}

/** The time in a note's `created` property, if it has one that is a date. */
export function createdProperty(content: string): number | undefined {
  try {
    const property = readProperties(content).find((p) => p.key.toLowerCase() === 'created');
    return property ? parsePropertyDate(property.value) : undefined;
  } catch {
    return undefined;
  }
}

const isNote = (name: string) => /\.(md|markdown)$/i.test(name);

/** The vault's record, as `{ "version": 1, "dates": { "Folder/Note.md": 1766400000000 } }`. */
function parseRecord(text: string | null): Map<string, number> {
  const dates = new Map<string, number>();
  if (!text) return dates;
  try {
    const saved = (JSON.parse(text) as { dates?: unknown })?.dates;
    if (saved && typeof saved === 'object') {
      for (const [path, time] of Object.entries(saved)) {
        const when = typeof time === 'number' ? known(time) : undefined;
        if (when !== undefined) dates.set(path, when);
      }
    }
  } catch {
    // A record that cannot be read starts again: the dates are then taken as files are seen.
  }
  return dates;
}

export class CreatedDates {
  private changed = false;
  /** Files whose times were looked at since the app started. */
  private readonly checked = new Set<string>();
  /** The vault's folder, decoded, with a "/" at the end. */
  private readonly base: string;

  constructor(private readonly vaultPath: string, private readonly dates: Map<string, number>) {
    this.base = displayPath(vaultPath).replace(/\/*$/, '/');
  }

  static async load(vaultPath: string): Promise<CreatedDates> {
    return new CreatedDates(vaultPath, parseRecord(await FS.readFile(recordUri(vaultPath))));
  }

  /**
   * A file's path in the vault, decoded and without a "/" at the end, as
   * the record keys it. The list holds "My%20note.md" and the editor may
   * hold "My note.md": both are one file. Null for a path outside the vault
   * or in a hidden folder such as `.noteriv`, which the list never shows.
   */
  private key(uri: string): string | null {
    const path = displayPath(uri).replace(/\/+$/, '');
    if (!path.startsWith(this.base) || path.length === this.base.length) return null;
    const key = path.slice(this.base.length);
    return key.split('/').some((part) => part.startsWith('.')) ? null : key;
  }

  /** The date the record has for a file. */
  get(uri: string): number | undefined {
    const key = this.key(uri);
    return key === null ? undefined : this.dates.get(key);
  }

  /** Whether a file is in the vault and has no date yet. */
  unseen(uri: string): boolean {
    const key = this.key(uri);
    return key !== null && !this.dates.has(key);
  }

  /** A time the file already existed at: its date becomes that time, if it has none or a later one. */
  see(uri: string, when: number | undefined): boolean {
    const key = this.key(uri);
    const time = known(when);
    if (key === null || time === undefined) return false;
    const current = this.dates.get(key);
    if (current !== undefined && current <= time) return false;
    this.dates.set(key, time);
    this.changed = true;
    return true;
  }

  /**
   * Look at a listed file's times. A file without a date gets one, and once
   * a session a date later than one of the file's times moves back to it.
   * True when the date changed.
   */
  look(entry: FileEntry): boolean {
    const key = this.key(entry.path);
    if (key === null || (this.dates.has(key) && this.checked.has(key))) return false;
    this.checked.add(key);
    return this.see(entry.path, earliestFileTime(entry.path, entry));
  }

  /**
   * Look at a file's times again now: sync just gave it earlier ones. A
   * file the record does not have yet is left for its folder's listing,
   * which also reads its `created` property. True when its date changed.
   */
  recheck(uri: string): boolean {
    const key = this.key(uri);
    if (key === null || !this.dates.has(key)) return false;
    const entry = FS.readFileEntry(uri);
    return entry !== null && this.see(uri, earliestFileTime(uri, entry));
  }

  /** A file or folder renamed in the app: its dates go with it to the new name. */
  renamed(uri: string, newName: string): void {
    const from = this.key(uri);
    const name = newName.replace(/^\/+|\/+$/g, '');
    if (from === null || !name) return;
    const to = from.includes('/') ? `${from.slice(0, from.lastIndexOf('/'))}/${name}` : name;
    if (to === from) return;
    for (const [path, time] of [...this.dates]) {
      const rest = path === from ? '' : path.startsWith(`${from}/`) ? path.slice(from.length) : null;
      if (rest === null) continue;
      this.dates.delete(path);
      this.dates.set(to + rest, time);
      this.changed = true;
    }
  }

  /**
   * A folder was just listed: what the record has for files and folders that
   * are no longer in it goes. A note deleted and made again under its name
   * is a new note.
   */
  forgetMissing(dirUri: string, entries: readonly FileEntry[]): void {
    // A folder that could not be listed comes back empty: that is no reason to forget its dates.
    if (entries.length === 0) return;
    const dir = displayPath(dirUri).replace(/\/*$/, '/');
    if (!dir.startsWith(this.base)) return;
    const prefix = dir.slice(this.base.length);
    const present = new Set(entries.map((entry) => this.key(entry.path)).filter((key): key is string => key !== null));
    for (const path of [...this.dates.keys()]) {
      if (!path.startsWith(prefix)) continue;
      const child = prefix + path.slice(prefix.length).split('/')[0];
      if (!present.has(child)) {
        this.dates.delete(path);
        this.changed = true;
      }
    }
  }

  /** Write the record, when something in it changed. Returns whether anything did. */
  save(): boolean {
    if (!this.changed) return false;
    const dates = Object.fromEntries([...this.dates].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    if (writeWhole(recordUri(this.vaultPath), `${JSON.stringify({ version: 1, dates }, null, 2)}\n`)) this.changed = false;
    return true;
  }
}

function recordUri(vaultPath: string): string {
  return `${vaultPath.replace(/\/*$/, '/')}${RECORD}`;
}

// Loaded once per vault and kept, so a listing can use them at once.
const loaded = new Map<string, CreatedDates>();
const loading = new Map<string, Promise<CreatedDates>>();
const vaultKey = (vaultPath: string) => displayPath(vaultPath).replace(/\/*$/, '/');

/** The vault's dates, when they have been loaded. */
export function createdDates(vaultPath: string): CreatedDates | undefined {
  return loaded.get(vaultKey(vaultPath));
}

/** Load the vault's dates, once. */
export function loadCreatedDates(vaultPath: string): Promise<CreatedDates> {
  const key = vaultKey(vaultPath);
  const done = loaded.get(key);
  if (done) return Promise.resolve(done);
  let pending = loading.get(key);
  if (!pending) {
    pending = CreatedDates.load(vaultPath).then((dates) => {
      loaded.set(key, dates);
      loading.delete(key);
      return dates;
    });
    loading.set(key, pending);
  }
  return pending;
}

/** Drop what was loaded: for a vault that was removed, and for tests. */
export function forgetCreatedDates(vaultPath?: string): void {
  if (vaultPath === undefined) {
    loaded.clear();
    loading.clear();
  } else {
    loaded.delete(vaultKey(vaultPath));
    loading.delete(vaultKey(vaultPath));
  }
}

/** The entries with the dates the record has for them. */
export function withCreatedDates(dates: CreatedDates, entries: readonly FileEntry[]): FileEntry[] {
  return entries.map((entry) => {
    const time = entry.isDirectory ? undefined : dates.get(entry.path);
    return time === undefined || time === entry.createdAt ? entry : { ...entry, createdAt: time };
  });
}

/**
 * A folder was just listed, with the file system's times: files the record
 * does not have yet get their dates, dates later than a file's times move
 * back, and files gone from the folder lose theirs. Returns whether the
 * record changed.
 */
export async function dateFolder(dates: CreatedDates, dirUri: string, entries: readonly FileEntry[]): Promise<boolean> {
  dates.forgetMissing(dirUri, entries);
  for (const entry of entries) {
    if (entry.isDirectory) continue;
    if (dates.unseen(entry.path) && isNote(entry.name)) {
      const text = await FS.readFile(entry.path);
      if (text) dates.see(entry.path, createdProperty(text));
    }
    dates.look(entry);
  }
  return dates.save();
}

/**
 * The editor is about to write a note. One the record does not have yet gets
 * the date it has before this save, or now when the file is new, so editing
 * a note never makes it newer.
 */
export function beforeNoteSave(dates: CreatedDates | undefined, uri: string, text: string): void {
  if (!dates || !dates.unseen(uri)) return;
  const entry = FS.readFileEntry(uri);
  const when = earliest(createdProperty(text), entry ? earliestFileTime(uri, entry) : Date.now());
  if (dates.see(uri, when)) dates.save();
}
