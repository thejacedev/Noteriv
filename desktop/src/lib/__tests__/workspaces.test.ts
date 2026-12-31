import { describe, expect, it } from "vitest";
import {
  EMPTY_LAYOUTS,
  cleanLayoutName,
  describeLayout,
  fromStoredLayout,
  layoutNames,
  openPanels,
  panelsToWorkspace,
  parseLayouts,
  putLayout,
  removeLayout,
  renameLayout,
  serializeLayouts,
  toStoredLayout,
  workspacePanels,
  type Layout,
  type PanelName,
} from "../workspaces";

const layout: Layout = {
  openTabs: ["/v/Plan.md", "/v/Projects/Alpha.md", "/elsewhere/Loose.md"],
  activeTab: "/v/Projects/Alpha.md",
  splitTab: "/v/Plan.md",
  pinnedTabs: ["/v/Plan.md"],
  expandedFolders: ["/v/Projects"],
  fileViewModes: { "/v/Plan.md": "split", "/elsewhere/Loose.md": "source" },
  viewMode: "live",
  sidebarCollapsed: false,
  sidebarWidth: 300,
  panels: ["outline", "backlinks"],
};

describe("stored layouts", () => {
  it("writes paths from the top of the vault and leaves out what is outside it", () => {
    const stored = toStoredLayout(layout, "/v");
    expect(stored.openTabs).toEqual(["Plan.md", "Projects/Alpha.md"]);
    expect(stored.activeTab).toBe("Projects/Alpha.md");
    expect(stored.splitTab).toBe("Plan.md");
    expect(stored.pinnedTabs).toEqual(["Plan.md"]);
    expect(stored.expandedFolders).toEqual(["Projects"]);
    expect(stored.fileViewModes).toEqual({ "Plan.md": "split" });
    expect(stored.panels).toEqual(["outline", "backlinks"]);
  });

  it("comes back with full paths for the vault where it is now", () => {
    const stored = toStoredLayout(layout, "/v");
    const there = fromStoredLayout(stored, "C:\\Notes");
    expect(there.openTabs).toEqual(["C:\\Notes\\Plan.md", "C:\\Notes\\Projects\\Alpha.md"]);
    expect(there.activeTab).toBe("C:\\Notes\\Projects\\Alpha.md");
    expect(there.fileViewModes).toEqual({ "C:\\Notes\\Plan.md": "split" });
    const back = fromStoredLayout(stored, "/v");
    expect(back.openTabs).toEqual(["/v/Plan.md", "/v/Projects/Alpha.md"]);
    expect(back.splitTab).toBe("/v/Plan.md");
  });

  it("drops a stored path that tries to leave the vault", () => {
    const bad = { ...toStoredLayout(layout, "/v"), openTabs: ["../secret.md", "Plan.md"], activeTab: "../secret.md" };
    const restored = fromStoredLayout(bad, "/v");
    expect(restored.openTabs).toEqual(["/v/Plan.md"]);
    expect(restored.activeTab).toBe("/v/Plan.md");
  });
});

describe("the layouts file", () => {
  it("round-trips and keeps the active layout", () => {
    let store = putLayout(EMPTY_LAYOUTS, "  Writing   desk ", toStoredLayout(layout, "/v"));
    store = putLayout(store, "Review", { ...toStoredLayout(layout, "/v"), panels: [] });
    expect(layoutNames(store)).toEqual(["Review", "Writing desk"]);
    expect(store.active).toBe("Review");
    expect(parseLayouts(serializeLayouts(store))).toEqual(store);
  });

  it("reads a damaged file without failing", () => {
    expect(parseLayouts("nonsense")).toEqual(EMPTY_LAYOUTS);
    expect(parseLayouts(null)).toEqual(EMPTY_LAYOUTS);
    const odd = parseLayouts(
      JSON.stringify({
        layouts: {
          Good: { openTabs: ["A.md", 7, ""], activeTab: "Gone.md", viewMode: "sideways", sidebarWidth: 9000, pinnedTabs: ["B.md"] },
          "": { openTabs: [] },
          Bad: "text",
        },
        active: "Missing",
      })
    );
    expect(Object.keys(odd.layouts)).toEqual(["Good"]);
    expect(odd.layouts.Good).toMatchObject({
      openTabs: ["A.md"],
      activeTab: "A.md",
      viewMode: "live",
      sidebarWidth: 520,
      pinnedTabs: [],
      panels: [],
    });
    expect(odd.active).toBeNull();
  });

  it("renames and removes", () => {
    let store = putLayout(putLayout(EMPTY_LAYOUTS, "One", layout), "Two", layout);
    store = renameLayout(store, "Two", "Second");
    expect(layoutNames(store)).toEqual(["One", "Second"]);
    expect(store.active).toBe("Second");
    // A taken or empty name changes nothing.
    expect(renameLayout(store, "One", "Second")).toBe(store);
    expect(renameLayout(store, "One", "   ")).toBe(store);
    store = removeLayout(store, "Second");
    expect(layoutNames(store)).toEqual(["One"]);
    expect(store.active).toBeNull();
    expect(removeLayout(store, "Nope")).toBe(store);
    expect(putLayout(store, "  ", layout)).toBe(store);
  });

  it("cleans a name and describes a layout", () => {
    expect(cleanLayoutName("  a \t b  ")).toBe("a b");
    expect(describeLayout(layout)).toBe("3 notes open, split, outline, backlinks");
    expect(describeLayout({ ...layout, openTabs: ["/v/A.md"], splitTab: null, panels: [] })).toBe("1 note open");
    expect(describeLayout({ ...layout, openTabs: [], splitTab: null, panels: [] })).toBe("No notes open");
  });
});

describe("the side panels in the vault's workspace file (issue 70)", () => {
  const none: Record<PanelName, boolean> = {
    outline: false,
    backlinks: false,
    footnotes: false,
    tags: false,
    bookmarks: false,
    properties: false,
    lint: false,
    "note properties": false,
    calendar: false,
    "ai chat": false,
    "version history": false,
    trash: false,
  };

  it("names the panels that are showing, in a fixed order", () => {
    expect(openPanels({ ...none, calendar: true, outline: true, "note properties": true })).toEqual([
      "outline",
      "note properties",
      "calendar",
    ]);
    expect(openPanels(none)).toEqual([]);
  });

  it("round-trips the panels and the bookmarks pane", () => {
    const open = openPanels({ ...none, calendar: true, backlinks: true });
    for (const pane of [true, false, null]) {
      const saved = JSON.parse(JSON.stringify({ openTabs: [], ...panelsToWorkspace(open, pane) }));
      expect(workspacePanels(saved)).toEqual({ open: ["backlinks", "calendar"], bookmarksPane: pane });
    }
  });

  it("keeps the bookmarks pane apart, so a pane that shows itself is not written as opened by hand", () => {
    const written = panelsToWorkspace(["bookmarks", "calendar"], null);
    expect(written).toEqual({ panels: ["calendar"] });
    expect(workspacePanels({ panels: ["bookmarks", "calendar"] })).toEqual({ open: ["calendar"], bookmarksPane: null });
    expect(panelsToWorkspace([], false)).toEqual({ panels: [], bookmarksPane: "closed" });
  });

  it("tells a file with no panels from one with every panel closed", () => {
    // Written up to 3.4.0: nothing about panels, so they stay as they are.
    expect(workspacePanels({ openTabs: ["/v/a.md"], activeTab: "/v/a.md", sidebarCollapsed: false, viewMode: "live" })).toBeNull();
    // Written since: an empty list closes them all.
    expect(workspacePanels({ openTabs: [], panels: [] })).toEqual({ open: [], bookmarksPane: null });
  });

  it("reads a damaged file without failing", () => {
    expect(workspacePanels(null)).toBeNull();
    expect(workspacePanels("panels")).toBeNull();
    expect(workspacePanels({ panels: "calendar" })).toBeNull();
    expect(workspacePanels({ panels: [7, null, "calendar", "calendar", "a plugin", "lint"], bookmarksPane: "maybe" })).toEqual({
      open: ["lint", "calendar"],
      bookmarksPane: null,
    });
  });
});
