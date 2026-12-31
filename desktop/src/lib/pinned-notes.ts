/**
 * Notes pinned to the home screen, shown there as sticky notes (issue 181).
 *
 * They are the vault's own, kept in `.noteriv/pinned-notes.json`, with the
 * place, size and color each one was given. This is not the pinning of a tab,
 * which keeps a tab from being closed.
 */

import { pathAfterRename } from "./file-path";

export const PIN_COLORS = ["yellow", "blue", "pink", "green", "peach", "purple"] as const;
export type PinColor = (typeof PIN_COLORS)[number];

export interface PinnedNote {
  /** The path inside the vault, with `/` on every system. */
  path: string;
  color: PinColor;
  width: number;
  height: number;
  /** The place of its top left corner. A note that was just pinned gets one when the home screen is first shown. */
  x?: number;
  y?: number;
}

/** For the menus: whether a file is pinned, by its full path, and pinning it or taking it off. */
export interface HomePins {
  has: (path: string) => boolean;
  toggle: (path: string) => void;
}

const SIZE = { width: 250, height: 200 };
export const SMALLEST = { width: 150, height: 110 };
const LARGEST = 1200;
const GAP = 24;

/** A note's path inside the vault, or null for a file that is not in it. */
export function pathInVault(path: string, vaultPath: string): string | null {
  const plain = (text: string) => text.replace(/\\/g, "/");
  const root = plain(vaultPath).replace(/\/+$/, "");
  const file = plain(path);
  return file.startsWith(`${root}/`) && file.length > root.length + 1 ? file.slice(root.length + 1) : null;
}

/** The full path, written as the file list writes it. */
export function fullPath(path: string, vaultPath: string): string {
  return vaultPath.includes("\\") ? `${vaultPath}\\${path.replace(/\//g, "\\")}` : `${vaultPath}/${path}`;
}

const within = (value: number, least: number, most: number) => Math.max(least, Math.min(most, Math.round(value)));

/** What the file holds, without anything in it that is not a pinned note. */
export function parsePinnedNotes(text: string | null): PinnedNote[] {
  let saved: unknown;
  try {
    saved = JSON.parse(text ?? "");
  } catch {
    return [];
  }
  const list = (saved as { notes?: unknown } | null)?.notes;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const notes: PinnedNote[] = [];
  for (const entry of list as (Partial<PinnedNote> | null)[]) {
    const path = entry?.path;
    // The file can come from another computer: it only names files in the vault.
    if (typeof path !== "string" || !path || /^([\\/]|[a-z]:)|(^|[\\/])\.\.([\\/]|$)/i.test(path) || seen.has(path)) continue;
    seen.add(path);
    const number = (value: unknown, otherwise: number) => (typeof value === "number" && Number.isFinite(value) ? value : otherwise);
    const placed = typeof entry?.x === "number" && typeof entry.y === "number" && Number.isFinite(entry.x) && Number.isFinite(entry.y);
    notes.push({
      path,
      color: PIN_COLORS.find((color) => color === entry?.color) ?? "yellow",
      width: within(number(entry?.width, SIZE.width), SMALLEST.width, LARGEST),
      height: within(number(entry?.height, SIZE.height), SMALLEST.height, LARGEST),
      ...(placed ? { x: Math.max(0, Math.round(entry.x!)), y: Math.max(0, Math.round(entry.y!)) } : {}),
    });
  }
  return notes;
}

export function serializePinnedNotes(notes: readonly PinnedNote[]): string {
  return `${JSON.stringify({ version: 1, notes }, null, 2)}\n`;
}

/** Pins a note, or takes it off again. Each new one has the next color. */
export function togglePinned(notes: readonly PinnedNote[], path: string): PinnedNote[] {
  if (notes.some((note) => note.path === path)) return notes.filter((note) => note.path !== path);
  const used = (color: PinColor) => notes.filter((note) => note.color === color).length;
  const color = PIN_COLORS.reduce((least, next) => (used(next) < used(least) ? next : least));
  return [...notes, { path, color, ...SIZE }];
}

/** A note with something changed. It is on top of the others then. */
export function changePinned(notes: readonly PinnedNote[], path: string, change: Partial<Omit<PinnedNote, "path">>): PinnedNote[] {
  const note = notes.find((other) => other.path === path);
  if (!note) return [...notes];
  return [...notes.filter((other) => other !== note), { ...note, ...change }];
}

/** The list after a file or folder of the vault was renamed or moved. Given back as it is when nothing in it moved. */
export function renamePinned(notes: PinnedNote[], oldPath: string, newPath: string, vaultPath: string): PinnedNote[] {
  const from = pathInVault(oldPath, vaultPath);
  const to = pathInVault(newPath, vaultPath);
  if (from === null) return notes;
  if (to === null) return removePinned(notes, oldPath, vaultPath);
  let changed = false;
  const next = notes.map((note) => {
    const path = pathAfterRename(note.path, from, to);
    if (path === note.path) return note;
    changed = true;
    return { ...note, path };
  });
  return changed ? next : notes;
}

/** The list after a file or folder of the vault was deleted. */
export function removePinned(notes: PinnedNote[], deleted: string, vaultPath: string): PinnedNote[] {
  const gone = pathInVault(deleted, vaultPath);
  if (gone === null) return notes;
  const left = notes.filter((note) => note.path !== gone && !note.path.startsWith(`${gone}/`));
  return left.length === notes.length ? notes : left;
}

/**
 * Gives every note without a place the first free one, row by row, in a home
 * screen `room` wide. Given back as it is when all of them have one.
 */
export function placePinned(notes: PinnedNote[], room: number): PinnedNote[] {
  if (notes.every((note) => note.x !== undefined)) return notes;
  const placed = notes.filter((note) => note.x !== undefined);
  const free = (x: number, y: number, note: PinnedNote) =>
    !placed.some((other) => x < other.x! + other.width && other.x! < x + note.width && y < other.y! + other.height && other.y! < y + note.height);
  const spots = new Map<string, { x: number; y: number }>();
  for (const note of notes) {
    if (note.x !== undefined) continue;
    const columns = Math.max(1, Math.floor((room - GAP) / (SIZE.width + GAP)));
    for (let slot = 0; ; slot++) {
      const x = GAP + (slot % columns) * (SIZE.width + GAP);
      const y = GAP + Math.floor(slot / columns) * (SIZE.height + GAP);
      if (!free(x, y, note)) continue;
      spots.set(note.path, { x, y });
      placed.push({ ...note, x, y });
      break;
    }
  }
  return notes.map((note) => ({ ...note, ...spots.get(note.path) }));
}

/** Where a note is drawn: inside a home screen that has become narrower, too. */
export function shownAt(note: PinnedNote, room: number): { x: number; y: number; width: number } {
  const width = Math.min(note.width, Math.max(SMALLEST.width, room));
  return { x: Math.max(0, Math.min(note.x ?? 0, room - width)), y: note.y ?? 0, width };
}
