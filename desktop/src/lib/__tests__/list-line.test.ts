import { describe, expect, it } from "vitest";
import { indentColumns, parseListLine } from "../list-line";

describe("parseListLine", () => {
  it("reads a bullet", () => {
    const item = parseListLine("- item");
    expect(item).toMatchObject({ kind: "bullet", marker: "-", indentLength: 0, columns: 0, contentOffset: 2, textOffset: 2, text: "item" });
    expect(item?.task).toBeNull();
    expect(item?.heading).toBeNull();
  });

  it("reads the three bullet characters", () => {
    expect(parseListLine("* a")?.marker).toBe("*");
    expect(parseListLine("+ a")?.marker).toBe("+");
    expect(parseListLine("- a")?.marker).toBe("-");
  });

  it("reads an ordered item, and how long its number is", () => {
    expect(parseListLine("1. first")).toMatchObject({ kind: "ordered", marker: "1.", contentOffset: 3, text: "first" });
    expect(parseListLine("12. twelfth")).toMatchObject({ kind: "ordered", marker: "12.", contentOffset: 4, text: "twelfth" });
  });

  it("reads a task, and where its box is", () => {
    expect(parseListLine("- [ ] open")).toMatchObject({ kind: "task", task: { bracket: 2, checked: false }, contentOffset: 6, text: "open" });
    expect(parseListLine("- [x] done")).toMatchObject({ kind: "task", task: { bracket: 2, checked: true } });
    expect(parseListLine("* [X] done")).toMatchObject({ kind: "task", task: { bracket: 2, checked: true } });
  });

  it("keeps the indent of a subtask: the box is found behind it", () => {
    const tab = parseListLine("\t- [ ] sub");
    expect(tab).toMatchObject({ kind: "task", indentLength: 1, columns: 4, task: { bracket: 3, checked: false }, contentOffset: 7, text: "sub" });
    const spaces = parseListLine("    - [x] sub");
    expect(spaces).toMatchObject({ kind: "task", indentLength: 4, columns: 4, task: { bracket: 6, checked: true }, contentOffset: 10, text: "sub" });
    const two = parseListLine("  - [ ] sub");
    expect(two).toMatchObject({ indentLength: 2, columns: 2, task: { bracket: 4, checked: false }, contentOffset: 8 });
  });

  it("counts a tab up to the next tab stop", () => {
    expect(indentColumns("\t", 4)).toEqual([4]);
    expect(indentColumns("\t\t", 4)).toEqual([4, 4]);
    expect(indentColumns("  \t", 4)).toEqual([1, 1, 2]);
    expect(indentColumns("   \t ", 4)).toEqual([1, 1, 1, 1, 1]);
    expect(indentColumns("\t", 2)).toEqual([2]);
    expect(indentColumns("\t", 8)).toEqual([8]);
    expect(parseListLine("\t\t- deep")?.columns).toBe(8);
    expect(parseListLine("\t\t- deep", 2)?.columns).toBe(4);
    expect(parseListLine("  \t- mixed")?.columns).toBe(4);
  });

  it("falls back to four columns for a tab size that makes no sense", () => {
    expect(indentColumns("\t", 0)).toEqual([4]);
    expect(indentColumns("\t", Number.NaN)).toEqual([4]);
  });

  it("puts the text after every space behind the marker", () => {
    expect(parseListLine("-   wide")).toMatchObject({ contentOffset: 4, textOffset: 4, text: "wide" });
    expect(parseListLine("1.  wide")).toMatchObject({ contentOffset: 4, text: "wide" });
    expect(parseListLine("- [ ]   wide")).toMatchObject({ contentOffset: 8, text: "wide" });
    expect(parseListLine("-\ttabbed")).toMatchObject({ contentOffset: 2, text: "tabbed" });
  });

  it("reads a heading written as an item", () => {
    const item = parseListLine("- #### Header _with italics_");
    expect(item).toMatchObject({ kind: "bullet", contentOffset: 2, heading: { level: 4, textOffset: 7 }, textOffset: 7, text: "Header _with italics_" });
    expect(parseListLine("1. # Top")).toMatchObject({ kind: "ordered", heading: { level: 1, textOffset: 5 }, text: "Top" });
    expect(parseListLine("\t- [ ] ## Task heading")).toMatchObject({ kind: "task", heading: { level: 2, textOffset: 10 }, text: "Task heading" });
  });

  it("does not take a tag or a lone # for a heading", () => {
    expect(parseListLine("- #tag at the start")?.heading).toBeNull();
    expect(parseListLine("- # ")?.heading).toBeNull();
    expect(parseListLine("- ####### seven")?.heading).toBeNull();
  });

  it("leaves a box with nothing behind it as text, as while it is typed", () => {
    expect(parseListLine("- [ ]")).toMatchObject({ kind: "bullet", text: "[ ]" });
    expect(parseListLine("- [y] other")).toMatchObject({ kind: "bullet", text: "[y] other" });
    expect(parseListLine("1. [ ] numbered")).toMatchObject({ kind: "ordered", text: "[ ] numbered" });
  });

  it("is not a list without a space behind the marker", () => {
    expect(parseListLine("-item")).toBeNull();
    expect(parseListLine("**bold** at the start")).toBeNull();
    expect(parseListLine("1.5 litres")).toBeNull();
    expect(parseListLine("---")).toBeNull();
    expect(parseListLine("plain text")).toBeNull();
    expect(parseListLine("")).toBeNull();
    expect(parseListLine("-")).toBeNull();
  });

  it("reads an empty item", () => {
    expect(parseListLine("- ")).toMatchObject({ kind: "bullet", contentOffset: 2, text: "" });
  });

  it("gives offsets that point at the text in the line", () => {
    for (const line of ["- a", "\t- [x] b", "    12. c", "  * ### d", "-   e", "\t\t+ [ ]  f"]) {
      const item = parseListLine(line)!;
      expect(line.slice(item.textOffset)).toBe(item.text);
      expect(item.indentColumns.length).toBe(item.indentLength);
      if (item.task) expect(line[item.task.bracket]).toBe("[");
    }
  });
});
