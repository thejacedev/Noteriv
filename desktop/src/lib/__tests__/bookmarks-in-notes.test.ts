import { describe, expect, it } from "vitest";
import { addGroup, moveBookmark, removeBookmark, type BookmarkStore } from "../bookmarks";
import {
  bookmarksWithFavorites,
  canHoldFavorite,
  favoriteValue,
  listAfterPaneChange,
  type NoteFavorites,
} from "../bookmarks-in-notes";

const favorites = (entries: [string, boolean][]): NoteFavorites =>
  new Map(entries.map(([path, favorite]) => [path.replace(/\\/g, "/"), { path, favorite }]));

const list: BookmarkStore = {
  groups: ["Work"],
  items: [
    { kind: "file", target: "/v/Listed.md" },
    { kind: "file", target: "/v/Unstarred.md", group: "Work" },
    { kind: "folder", target: "/v/Projects" },
    { kind: "search", target: "tag:#todo" },
  ],
};

describe("favoriteValue", () => {
  it("reads true and false, written as YAML or as text", () => {
    expect(favoriteValue(true)).toBe(true);
    expect(favoriteValue("True")).toBe(true);
    expect(favoriteValue(false)).toBe(false);
    expect(favoriteValue("no")).toBe(false);
    expect(favoriteValue(null)).toBe(undefined);
    expect(favoriteValue(1)).toBe(undefined);
  });
});

describe("canHoldFavorite", () => {
  it("is a markdown note, not a board or another file", () => {
    expect(canHoldFavorite("/v/a.md")).toBe(true);
    expect(canHoldFavorite("/v/a.board.md")).toBe(false);
    expect(canHoldFavorite("/v/a.canvas")).toBe(false);
    expect(canHoldFavorite("/v/a.pdf")).toBe(false);
  });
});

describe("bookmarksWithFavorites (issue 92)", () => {
  it("adds the notes that say favorite: true and drops those that say false", () => {
    const shown = bookmarksWithFavorites(list, favorites([["/v/Starred.md", true], ["/v/Unstarred.md", false], ["/v/Listed.md", true]]));
    expect(shown.items.map((b) => b.target)).toEqual(["/v/Listed.md", "/v/Projects", "tag:#todo", "/v/Starred.md"]);
    expect(shown.groups).toEqual(["Work"]);
  });

  it("is the list itself when no note says anything", () => {
    expect(bookmarksWithFavorites(list, new Map())).toEqual(list);
  });

  it("matches a Windows path written either way", () => {
    const shown = bookmarksWithFavorites(
      { groups: [], items: [{ kind: "file", target: "C:/v/A.md" }] },
      favorites([["C:\\v\\A.md", true]])
    );
    expect(shown.items).toHaveLength(1);
  });
});

describe("listAfterPaneChange", () => {
  const notes = favorites([["/v/Starred.md", true], ["/v/Unstarred.md", false], ["/v/Listed.md", true]]);
  const shown = bookmarksWithFavorites(list, notes);

  it("never writes a note bookmarked only by its property into the list", () => {
    const next = addGroup(shown, "Later");
    const after = listAfterPaneChange(list, shown, next, notes);
    expect(after.list.items.map((b) => b.target).sort()).toEqual(["/v/Listed.md", "/v/Projects", "/v/Unstarred.md", "tag:#todo"]);
    expect(after.list.groups).toEqual(["Work", "Later"]);
    expect(after.unfavorite).toEqual([]);
  });

  it("keeps entries the pane hid, so turning the option off gives them back", () => {
    const after = listAfterPaneChange(list, shown, shown, notes);
    expect(after.list.items).toContainEqual({ kind: "file", target: "/v/Unstarred.md", group: "Work" });
  });

  it("sets favorite to false for a removed note that had it true", () => {
    const next = removeBookmark(shown, { kind: "file", target: "/v/Starred.md" });
    const after = listAfterPaneChange(list, shown, next, notes);
    expect(after.unfavorite).toEqual(["/v/Starred.md"]);
    const next2 = removeBookmark(shown, { kind: "file", target: "/v/Listed.md" });
    const after2 = listAfterPaneChange(list, shown, next2, notes);
    expect(after2.unfavorite).toEqual(["/v/Listed.md"]);
    expect(after2.list.items.some((b) => b.target === "/v/Listed.md")).toBe(false);
  });

  it("files a property-only note under a group by putting it in the list", () => {
    const next = moveBookmark(shown, { kind: "file", target: "/v/Starred.md" }, "Work");
    const after = listAfterPaneChange(list, shown, next, notes);
    expect(after.list.items).toContainEqual({ kind: "file", target: "/v/Starred.md", group: "Work" });
  });
});
