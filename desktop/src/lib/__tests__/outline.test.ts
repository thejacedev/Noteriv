import { describe, expect, it } from "vitest";
import { headingAt, outlineHeadings } from "../outline";

const note = ["---", "title: x", "# not a heading", "---", "intro", "# One", "text", "~~~", "# code", "~~~", "## Two ##", "text"].join("\n");

describe("the outline", () => {
  it("lists the headings with their lines, without properties and code", () => {
    expect(outlineHeadings(note)).toEqual([
      { level: 1, text: "One", line: 6 },
      { level: 2, text: "Two", line: 11 },
    ]);
  });

  it("knows the heading a line is under (issue 118)", () => {
    const headings = outlineHeadings(note);
    expect([1, 5, 6, 7, 10, 11, 12].map((line) => headingAt(headings, line))).toEqual([-1, -1, 0, 0, 0, 1, 1]);
    expect(headingAt(headings, null)).toBe(-1);
    expect(headingAt([], 3)).toBe(-1);
  });
});
