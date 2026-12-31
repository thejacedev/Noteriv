import { describe, expect, it } from "vitest";
import { changePinned, fullPath, parsePinnedNotes, pathInVault, placePinned, removePinned, renamePinned, serializePinnedNotes, shownAt, togglePinned, type PinnedNote } from "../pinned-notes";
import { mergeSettings } from "../settings";

const V = "/home/me/Notes";
const pins = (...paths: string[]) => paths.reduce<PinnedNote[]>(togglePinned, []);
const paths = (notes: readonly PinnedNote[]) => notes.map((n) => n.path);

describe("pinning", () => {
  it("is off until it is turned on", () => {
    expect(mergeSettings({}).homeNotes).toBe(false);
  });

  it("adds a note once, and takes it off again", () => {
    expect(paths(pins("a.md", "b.md"))).toEqual(["a.md", "b.md"]);
    expect(paths(pins("a.md", "b.md", "a.md"))).toEqual(["b.md"]);
  });

  it("gives each new note a color of its own while there are any", () => {
    expect(new Set(pins("1", "2", "3", "4", "5", "6").map((n) => n.color)).size).toBe(6);
    expect(pins("1", "2", "3", "1", "4").map((n) => n.color)).toEqual(["blue", "pink", "yellow"]);
  });
});

describe("paths", () => {
  it("are those inside the vault, the same on every system", () => {
    expect(pathInVault(`${V}/Daily/a.md`, V)).toBe("Daily/a.md");
    expect(pathInVault("C:\\Notes\\Daily\\a.md", "C:\\Notes")).toBe("Daily/a.md");
    expect(fullPath("Daily/a.md", "C:\\Notes")).toBe("C:\\Notes\\Daily\\a.md");
    expect(fullPath("Daily/a.md", V)).toBe(`${V}/Daily/a.md`);
    expect([pathInVault("/home/me/Notes 2/a.md", V), pathInVault(V, V), pathInVault("/tmp/a.md", V)]).toEqual([null, null, null]);
  });

  it("follow a renamed note and a moved folder", () => {
    const list = pins("Daily/a.md", "Daily 2/b.md", "c.md");
    expect(paths(renamePinned(list, `${V}/Daily`, `${V}/Archive/Daily`, V))).toEqual(["Archive/Daily/a.md", "Daily 2/b.md", "c.md"]);
    expect(paths(renamePinned(list, `${V}/c.md`, `${V}/d.md`, V))).toEqual(["Daily/a.md", "Daily 2/b.md", "d.md"]);
    expect(renamePinned(list, `${V}/x.md`, `${V}/y.md`, V)).toBe(list);
    expect(paths(renamePinned(list, `${V}/c.md`, "/tmp/c.md", V))).toEqual(["Daily/a.md", "Daily 2/b.md"]);
  });

  it("go with a deleted note or folder", () => {
    const list = pins("Daily/a.md", "Daily 2/b.md", "c.md");
    expect(paths(removePinned(list, `${V}/Daily`, V))).toEqual(["Daily 2/b.md", "c.md"]);
    expect(removePinned(list, `${V}/x.md`, V)).toBe(list);
  });
});

describe("the file", () => {
  it("is read as it was written", () => {
    const list = placePinned(pins("a.md", "Daily/b.md"), 900);
    expect(parsePinnedNotes(serializePinnedNotes(list))).toEqual(list);
    expect(parsePinnedNotes(serializePinnedNotes(pins("a.md")))).toEqual(pins("a.md"));
  });

  it("can hold anything without harm", () => {
    for (const text of [null, "", "{", "[]", "null", '{"notes":7}', '{"notes":[null,3,{}]}']) expect(parsePinnedNotes(text)).toEqual([]);
    const odd = { notes: [
      { path: "a.md", color: "url(x)", width: 1e9, height: "7", x: -50, y: 20 },
      { path: "a.md" },
      { path: "../b.md" }, { path: "x/../../b.md" }, { path: "/etc/passwd" }, { path: "C:\\b.md" }, { path: "\\\\server\\b.md" },
      { path: "..name.md", x: 5 },
    ] };
    expect(parsePinnedNotes(JSON.stringify(odd))).toEqual([
      { path: "a.md", color: "yellow", width: 1200, height: 200, x: 0, y: 20 },
      { path: "..name.md", color: "yellow", width: 250, height: 200 },
    ]);
  });
});

describe("places", () => {
  it("are given row by row, around what is there", () => {
    expect(placePinned(pins("1", "2", "3"), 600).map((n) => [n.x, n.y])).toEqual([[24, 24], [298, 24], [24, 248]]);
    const moved = changePinned(placePinned(pins("1"), 600), "1", { x: 200, y: 30 });
    expect(placePinned(togglePinned(moved, "2"), 600).map((n) => [n.x, n.y])).toEqual([[200, 30], [24, 248]]);
  });

  it("work in a home screen narrower than a note", () => {
    expect(placePinned(pins("1", "2"), 100).map((n) => n.y)).toEqual([24, 248]);
  });

  it("stay as they are once given", () => {
    const list = placePinned(pins("1", "2"), 600);
    expect(placePinned(list, 300)).toBe(list);
  });

  it("are inside the window it is shown in, without being changed", () => {
    const [note] = changePinned(placePinned(pins("1"), 1600), "1", { x: 1200 });
    expect(shownAt(note, 1600)).toEqual({ x: 1200, y: 24, width: 250 });
    expect(shownAt(note, 700)).toEqual({ x: 450, y: 24, width: 250 });
    expect(shownAt(note, 200)).toEqual({ x: 0, y: 24, width: 200 });
  });

  it("a changed note is on top of the others", () => {
    expect(paths(changePinned(pins("1", "2", "3"), "1", { color: "green" }))).toEqual(["2", "3", "1"]);
    expect(paths(changePinned(pins("1"), "gone", { color: "green" }))).toEqual(["1"]);
  });
});
