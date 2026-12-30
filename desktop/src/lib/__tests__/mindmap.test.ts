import { describe, expect, it } from "vitest";
import {
  buildMindmap,
  countUnder,
  firstLook,
  fitMap,
  foldableIds,
  keepInReach,
  layoutMindmap,
  pathToLine,
  plainHeading,
  sectionText,
  shownNodes,
  zoomAt,
  type Box,
  type MindmapNode,
} from "../mindmap";

const text = (node: MindmapNode): unknown => (node.children.length ? { [node.text]: node.children.map(text) } : node.text);
const all = (root: MindmapNode) => shownNodes(root, new Set()).map(({ node }) => node);
const size = () => ({ width: 100, height: 30 });

describe("the tree of a note", () => {
  it("puts each heading under the nearest one above it of a lower level", () => {
    const map = buildMindmap("# A\n## B\n### C\n## D\n# E", "Note");
    expect(text(map)).toEqual({ Note: [{ A: [{ B: ["C"] }, "D"] }, "E"] });
  });

  it("has no gaps where levels are left out, and takes a deeper heading first", () => {
    expect(text(buildMindmap("### Deep\n# A\n#### B\n## C", "N"))).toEqual({ N: ["Deep", { A: ["B", "C"] }] });
  });

  it("leaves out code and properties, and is just the note without headings", () => {
    const map = buildMindmap("---\n# no: heading\n---\ntext\n```\n# code\n```\n", "N");
    expect(map.children).toEqual([]);
    expect(sectionText("---\ntitle: x\n---\n\ntext\n", buildMindmap("---\ntitle: x\n---\n\ntext\n", "N"))).toBe("text");
  });

  it("gives every line of the note to the note or to one heading, so nothing is left out", () => {
    const note = "intro\n\n# A\none\n\n## B\n# C\n- two\n- three\n### D\nfour";
    const nodes = all(buildMindmap(note, "N"));
    const lines = nodes.flatMap((node) => {
      const own = [];
      for (let line = node.from; line < node.to; line++) own.push(line);
      return node.line ? [node.line, ...own] : own;
    });
    expect(lines).toEqual(note.split("\n").map((_, i) => i + 1));
    expect(nodes.map((node) => sectionText(note, node))).toEqual(["intro", "one", "", "- two\n- three", "four"]);
  });

  it("keeps the indent of a section's first line, and Windows line endings", () => {
    const note = "# A\r\n\r\n    code\r\nmore\r\n\r\n# B\r\n";
    const [, a, b] = all(buildMindmap(note, "N"));
    expect([a.text, b.text]).toEqual(["A", "B"]);
    expect(sectionText(note, a)).toBe("    code\r\nmore");
    expect(sectionText(note, b)).toBe("");
  });

  it("gives headings with the same text ids of their own, which stay when lines are added", () => {
    const before = all(buildMindmap("# A\n## Notes\n## Notes\n# B\n## Notes\n# A/Notes", "N")).map((n) => n.id);
    expect(new Set(before).size).toBe(before.length);
    const after = all(buildMindmap("more\n\n# A\n## Notes\nx\n## Notes\n# B\n## Notes\n# A/Notes", "N")).map((n) => n.id);
    expect(after).toEqual(before);
  });

  it("numbers the main branches", () => {
    expect(all(buildMindmap("# A\n## B\n# C\n### D", "N")).map((n) => n.branch)).toEqual([-1, 0, 0, 1, 1]);
  });

  it("finds the headings a line is under", () => {
    const map = buildMindmap("intro\n# A\n## B\nx\n# C", "N");
    const names = (line: number) => pathToLine(map, line).map((n) => n.text);
    expect([1, 2, 4, 5].map(names)).toEqual([["N"], ["N", "A"], ["N", "A", "B"], ["N", "C"]]);
  });

  it("counts what is under a heading and knows what can be folded", () => {
    const map = buildMindmap("# A\n## B\n### C\n# D", "N");
    expect(countUnder(map)).toBe(4);
    expect(foldableIds(map)).toEqual(["/A", "/A/B"]);
    expect(shownNodes(map, new Set(["/A"])).map(({ node }) => node.text)).toEqual(["N", "A", "D"]);
  });
});

describe("a heading's text", () => {
  it("is shown without its markup", () => {
    expect(plainHeading("**Bold** and *it* `co**de**`")).toBe("Bold and it co**de**");
    expect(plainHeading("[a link](https://x.y) and [[Note|label]] ==hi== ~~no~~")).toBe("a link and label hi no");
    expect(plainHeading("🚀 Launch _day_ %%hidden%%")).toBe("🚀 Launch day");
  });

  it("keeps what is not markup", () => {
    expect(plainHeading("2 * 3 * 4 = 24")).toBe("2 * 3 * 4 = 24");
    expect(plainHeading("snake_case_name \\*not italic\\*")).toBe("snake_case_name *not italic*");
    expect(plainHeading("C++ == C#")).toBe("C++ == C#");
  });

  it("falls back to the text as written when nothing is left", () => {
    expect(buildMindmap("# ![](a.png)", "N").children[0].text).toBe("![](a.png)");
  });
});

describe("the layout", () => {
  const note = Array.from({ length: 60 }, (_, i) => `${"#".repeat((i * 7) % 5 + 1)} H${i}`).join("\n");

  it("lets no two headings overlap", () => {
    const map = buildMindmap(note, "N");
    let n = 0;
    const heights = new Map(all(map).map((node) => [node.id, 24 + (n++ % 4) * 17]));
    const { boxes, width, height } = layoutMindmap(map, new Set(), (node) => ({ width: 80 + node.text.length * 9, height: heights.get(node.id)! }));
    const list = [...boxes.values()];
    expect(list).toHaveLength(61);
    const apart = (a: Box, b: Box) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => expect(apart(a, b)).toBe(true)));
    for (const box of list) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(-0.001);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height + 0.001);
    }
  });

  it("puts a heading in the middle of those that hang from it, to their left", () => {
    const { boxes } = layoutMindmap(buildMindmap("# A\n# B\n# C", "N"), new Set(), size);
    expect(boxes.get("")!.y).toBe(boxes.get("/B")!.y);
    expect(boxes.get("/A")!.x).toBeGreaterThan(boxes.get("")!.x + 100);
  });

  it("gives a folded heading's room back", () => {
    const map = buildMindmap("# A\n## B\n## C\n## D\n# E", "N");
    const open = layoutMindmap(map, new Set(), size);
    const folded = layoutMindmap(map, new Set(["/A"]), size);
    expect(folded.height).toBeLessThan(open.height);
    expect([...folded.boxes.keys()]).toEqual(["", "/A", "/E"]);
  });
});

describe("the view of the map", () => {
  const view = { width: 1000, height: 600 };

  it("fits the whole map, in the middle and never enlarged", () => {
    expect(fitMap({ width: 200, height: 100 }, view)).toEqual({ scale: 1, x: 400, y: 250 });
    const big = fitMap({ width: 1840, height: 520 }, view);
    expect(big.scale).toBe(0.5);
    expect(big.x).toBe(40);
  });

  it("starts at a size that can be read, at the note, when the map is too big", () => {
    const look = firstLook({ width: 900, height: 9000 }, { x: 0, y: 4000, width: 100, height: 40 }, view);
    expect(look.scale).toBe(0.6);
    expect(look.y + 4020 * look.scale).toBeCloseTo(300);
    expect(firstLook({ width: 200, height: 100 }, { x: 0, y: 0, width: 10, height: 10 }, view).scale).toBe(1);
  });

  it("never lets the map be moved out of sight", () => {
    const map = { width: 500, height: 1000 };
    const at = (x: number, y: number, scale = 1) => keepInReach({ x, y, scale }, map, view);
    expect(at(100, 100)).toEqual({ x: 100, y: 100, scale: 1 });
    expect(at(-5000, 9000)).toEqual({ x: -420, y: 520, scale: 1 });
    expect(at(5000, -9000, 0.5)).toEqual({ x: 920, y: -420, scale: 0.5 });
    // One smaller than the part that has to show stays whole.
    expect(keepInReach({ x: -300, y: 900, scale: 1 }, { width: 50, height: 20 }, view)).toEqual({ x: 0, y: 580, scale: 1 });
  });

  it("zooms around the pointer, within limits", () => {
    const from = { x: 10, y: 20, scale: 1 };
    const to = zoomAt(from, 2, 110, 220);
    expect([(110 - to.x) / to.scale, (220 - to.y) / to.scale]).toEqual([100, 200]);
    expect(zoomAt(from, 99, 0, 0).scale).toBe(3);
    expect(zoomAt(from, 0, 0, 0).scale).toBe(0.1);
  });
});
