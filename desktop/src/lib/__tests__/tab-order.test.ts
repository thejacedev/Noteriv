import { describe, expect, it } from "vitest";
import { neighbourTab, tabsInShownOrder } from "../tab-order";

const tab = (filePath: string) => ({ filePath });

describe("tabsInShownOrder", () => {
  it("puts pinned tabs first and keeps each group's order", () => {
    const tabs = [tab("a"), tab("b"), tab("c"), tab("d")];
    expect(tabsInShownOrder(tabs, new Set(["c", "a"])).map((t) => t.filePath)).toEqual(["a", "c", "b", "d"]);
    expect(tabsInShownOrder(tabs, new Set()).map((t) => t.filePath)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("neighbourTab", () => {
  const shown = [tab("p"), tab("a"), tab("b")];
  it("goes round at the ends", () => {
    expect(neighbourTab(shown, "b", 1)?.filePath).toBe("p");
    expect(neighbourTab(shown, "p", -1)?.filePath).toBe("b");
    expect(neighbourTab(shown, "a", 1)?.filePath).toBe("b");
  });
  it("needs two tabs", () => {
    expect(neighbourTab([tab("a")], "a", 1)).toBe(null);
  });
  it("starts at the first tab when none is active", () => {
    expect(neighbourTab(shown, null, 1)?.filePath).toBe("p");
  });
});
