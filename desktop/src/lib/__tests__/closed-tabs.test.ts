import { describe, expect, it } from "vitest";
import { CLOSED_TABS_KEPT, rememberClosedTabs, reopenIndex, takeClosedTab } from "@/lib/closed-tabs";

describe("closed tabs (issue 107)", () => {
  it("brings back the tab closed last", () => {
    let stack = rememberClosedTabs([], [{ filePath: "/v/a.md", index: 0 }]);
    stack = rememberClosedTabs(stack, [{ filePath: "/v/b.md", index: 2 }]);
    const { tab, rest } = takeClosedTab(stack, () => false);
    expect(tab).toEqual({ filePath: "/v/b.md", index: 2 });
    expect(rest).toEqual([{ filePath: "/v/a.md", index: 0 }]);
  });

  it("brings tabs closed together back leftmost first, so each returns to its place", () => {
    const stack = rememberClosedTabs([], [
      { filePath: "/v/a.md", index: 1 },
      { filePath: "/v/b.md", index: 2 },
      { filePath: "/v/c.md", index: 3 },
    ]);
    // A strip that kept only its pinned tab, then each closed tab coming back.
    const strip = ["/v/pinned.md"];
    let rest = stack;
    for (;;) {
      const next = takeClosedTab(rest, (p) => strip.includes(p));
      if (!next.tab) break;
      strip.splice(reopenIndex(next.tab.index, strip.length), 0, next.tab.filePath);
      rest = next.rest;
    }
    expect(strip).toEqual(["/v/pinned.md", "/v/a.md", "/v/b.md", "/v/c.md"]);
  });

  it("skips a closed tab that is open again", () => {
    const stack = rememberClosedTabs([], [{ filePath: "/v/a.md", index: 0 }]);
    const again = rememberClosedTabs(stack, [{ filePath: "/v/b.md", index: 1 }]);
    const { tab, rest } = takeClosedTab(again, (p) => p === "/v/b.md");
    expect(tab?.filePath).toBe("/v/a.md");
    expect(rest).toEqual([]);
    expect(takeClosedTab([], () => false).tab).toBeNull();
  });

  it("keeps a file once, at the top, when it is closed again", () => {
    let stack = rememberClosedTabs([], [{ filePath: "/v/a.md", index: 0 }]);
    stack = rememberClosedTabs(stack, [{ filePath: "/v/b.md", index: 1 }]);
    stack = rememberClosedTabs(stack, [{ filePath: "/v/a.md", index: 3 }]);
    expect(stack).toEqual([{ filePath: "/v/b.md", index: 1 }, { filePath: "/v/a.md", index: 3 }]);
  });

  it("remembers a limited number", () => {
    let stack = rememberClosedTabs([], []);
    for (let i = 0; i < CLOSED_TABS_KEPT + 5; i++) stack = rememberClosedTabs(stack, [{ filePath: `/v/${i}.md`, index: 0 }]);
    expect(stack).toHaveLength(CLOSED_TABS_KEPT);
    expect(stack[stack.length - 1].filePath).toBe(`/v/${CLOSED_TABS_KEPT + 4}.md`);
  });

  it("puts a tab back no further than the end of the strip", () => {
    expect(reopenIndex(5, 2)).toBe(2);
    expect(reopenIndex(1, 4)).toBe(1);
    expect(reopenIndex(-1, 4)).toBe(0);
  });
});
