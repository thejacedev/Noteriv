/**
 * "Keep note bookmarks in the notes" (issue 92): a bookmarked note carries
 * `favorite: true` in its properties, so the bookmark goes wherever the note
 * goes, also when notes are copied by hand to another computer.
 *
 * The vault's bookmark list (`.noteriv/bookmarks.json`) is kept as well: it
 * holds folders, searches, headings, groups, and every bookmark when the
 * option is off. With the option on, the Bookmarks pane shows the list with
 * the notes' own say added: a note with `favorite: true` is bookmarked even
 * when the list does not have it, and one with `favorite: false` is not,
 * even when it does. A note with neither is as the list says.
 *
 * What the pane shows is never written back as it is: only the list's own
 * entries are (`listAfterPaneChange`), so turning the option off gives the
 * list back unchanged.
 */

import { isBoardFile } from "./board-utils";
import type { Bookmark, BookmarkStore } from "./bookmarks";

export const FAVORITE_PROPERTY = "favorite";

/** A path in the one form two spellings of it share. */
export function favoriteKey(path: string): string {
  return path.replace(/\\/g, "/");
}

/** Whether a note can say it is bookmarked: a markdown note, not a board. */
export function canHoldFavorite(path: string): boolean {
  return /\.(md|markdown)$/i.test(path) && !isBoardFile(path);
}

/** What a `favorite` property says: true, false, or nothing it can be read as. */
export function favoriteValue(value: unknown): boolean | undefined {
  if (value === true || value === false) return value;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (text === "true" || text === "yes") return true;
    if (text === "false" || text === "no") return false;
  }
  return undefined;
}

/** Notes' say, by `favoriteKey`, with the full path to show for each. */
export type NoteFavorites = Map<string, { path: string; favorite: boolean }>;

/** The pane's list: the bookmark list with what the notes say. */
export function bookmarksWithFavorites(list: BookmarkStore, favorites: NoteFavorites): BookmarkStore {
  const items = list.items.filter(
    (b) => b.kind !== "file" || favorites.get(favoriteKey(b.target))?.favorite !== false
  );
  const listed = new Set(items.filter((b) => b.kind === "file").map((b) => favoriteKey(b.target)));
  for (const [key, note] of favorites) {
    if (note.favorite && !listed.has(key)) items.push({ kind: "file", target: note.path });
  }
  return { groups: list.groups, items };
}

const sameItem = (a: Bookmark, b: Bookmark) =>
  a.kind === b.kind && (a.kind === "file" ? favoriteKey(a.target) === favoriteKey(b.target) : a.target === b.target);

/**
 * After a change made in the pane (`shown` became `next`): the bookmark
 * list to keep, and the notes whose `favorite` must now be false because
 * their bookmark was taken away. A note that is only bookmarked by its
 * property goes into the list when it is filed under a group, since the
 * list is where groups are kept.
 */
export function listAfterPaneChange(
  list: BookmarkStore,
  shown: BookmarkStore,
  next: BookmarkStore,
  favorites: NoteFavorites
): { list: BookmarkStore; unfavorite: string[] } {
  const unfavorite = shown.items
    .filter((b) => b.kind === "file" && !next.items.some((n) => sameItem(n, b)))
    .filter((b) => favorites.get(favoriteKey(b.target))?.favorite === true)
    .map((b) => b.target);
  const items = next.items.filter((b) => list.items.some((l) => sameItem(l, b)) || !!b.group);
  // An entry the pane did not show (the note says it is not bookmarked) stays as it was.
  const hidden = list.items.filter((l) => !shown.items.some((s) => sameItem(s, l)));
  return { list: { groups: next.groups, items: [...items, ...hidden] }, unfavorite };
}
