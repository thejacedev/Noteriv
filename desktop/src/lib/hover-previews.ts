/**
 * A preview of the file under the pointer, in the file list and the tab bar
 * (issue 179): which files have one, where it goes, and the setting, where the
 * rows and tabs can read it.
 */

import { fileNameOf, parentFolderOf } from "./file-path";
import { tabKindOf } from "./tab-kind";

let shown = false;
const listeners = new Set<() => void>();

export function hoverPreviewsShown(): boolean {
  return shown;
}

export function setHoverPreviews(value: unknown) {
  const next = value === true;
  if (next === shown) return;
  shown = next;
  for (const listener of [...listeners]) listener();
}

/** Calls `listener` whenever the setting changes. Returns the call that stops it. */
export function onHoverPreviewsChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** What is shown of a file: a note's text, a picture, or nothing. */
export function previewKind(path: string): "note" | "image" | null {
  if (/\.(md|markdown)$/i.test(path)) return "note";
  return tabKindOf(path) === "image" ? "image" : null;
}

/** The folders a file is in, from the vault on: `Personal / Daily`. */
export function folderLine(path: string, vault: { path: string; name: string } | null): string {
  const folder = parentFolderOf(path);
  const inside = vault && (folder === vault.path || folder.startsWith(`${vault.path}/`) || folder.startsWith(`${vault.path}\\`));
  if (!vault || !inside) return fileNameOf(folder) || folder;
  return [vault.name, ...folder.slice(vault.path.length).split(/[\\/]/).filter(Boolean)].join(" / ");
}

/** When a file was changed, as one would say it: `just now`, `7 min ago`, `yesterday`, or the date. */
export function whenChanged(time: number, now = Date.now(), locale?: string): string {
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (time >= midnight) {
    const hours = Math.floor(minutes / 60);
    return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  }
  // Counted by the calendar, and not in steps of 24 hours. A day can have 23 or 25.
  const days = Math.round((midnight - new Date(time).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(time).toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric" });
}

interface Area {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const GAP = 8;

/** Beside a row of the file list, or below a tab, and inside the window. */
export function previewPosition(
  target: Area,
  side: "right" | "below",
  size: { width: number; height: number },
  window: { width: number; height: number }
): { left: number; top: number } {
  const fit = (wanted: number, length: number, room: number) => Math.max(GAP, Math.min(wanted, room - length - GAP));
  if (side === "below") {
    return { left: fit(target.left, size.width, window.width), top: fit(target.bottom + GAP, size.height, window.height) };
  }
  // With no room to its right it is on the other side of the row.
  const right = target.right + GAP;
  const left = right + size.width + GAP <= window.width ? right : target.left - GAP - size.width;
  return { left: fit(left, size.width, window.width), top: fit(target.top - GAP, size.height, window.height) };
}
