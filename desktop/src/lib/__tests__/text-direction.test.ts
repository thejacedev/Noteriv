import { afterEach, describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import {
  defaultDirection,
  directionInYaml,
  directionMatters,
  leftToRightLines,
  leftToRightPieces,
  noteDirection,
  onDefaultDirectionChange,
  ownDirection,
  setDefaultDirection,
} from "../text-direction";
import { runsRightToLeft, textDirection } from "../direction-setting";
import { setProperty } from "../properties";

afterEach(() => setDefaultDirection("ltr"));

describe("the direction of a note (issue 145)", () => {
  it.each([
    ["direction: rtl", "rtl"],
    ["direction: ltr", "ltr"],
    ["title: A\ndirection: RTL\ntags: [a]", "rtl"],
    ['direction: "rtl"', "rtl"],
    ["direction: rtl # Persian", "rtl"],
    ["direction: rtl\r", "rtl"],
    ["direction:", null],
    ["direction: north", null],
    ["direction: rtl-ish", null],
    ["text-direction: rtl", null],
    ["place:\n  direction: rtl", null],
  ])("reads %j", (yaml, expected) => {
    expect(directionInYaml(yaml)).toBe(expected);
  });

  it("is only read from the properties, not from the text", () => {
    expect(ownDirection("---\ndirection: rtl\n---\nText")).toBe("rtl");
    expect(ownDirection("Text\ndirection: rtl\n")).toBeNull();
    expect(ownDirection("---\ntitle: A\n---\ndirection: rtl\n")).toBeNull();
  });

  it("follows the setting when the note has none", () => {
    expect(noteDirection("Text")).toBe("ltr");
    let told = 0;
    const stop = onDefaultDirectionChange(() => told++);
    setDefaultDirection("rtl");
    setDefaultDirection("rtl");
    expect(told).toBe(1);
    expect(noteDirection("Text")).toBe("rtl");
    expect(noteDirection("---\ndirection: ltr\n---\nText")).toBe("ltr");
    setDefaultDirection("sideways");
    expect(defaultDirection()).toBe("ltr");
    stop();
  });

  it("is written so that it is read again", () => {
    for (const note of ["Text", "---\ntitle: A\n---\nText", "---\r\ndirection: ltr\r\n---\r\nText"]) {
      expect(ownDirection(setProperty(note, "direction", "rtl"))).toBe("rtl");
    }
  });

  it("is offered for a note it says something about", () => {
    expect(directionMatters("Plain English")).toBe(false);
    expect(directionMatters("Emoji 😀 and é and 中文")).toBe(false);
    for (const text of ["سلام", "שלום", "مرحبا", "---\ndirection: ltr\n---\nA"]) expect(directionMatters(text)).toBe(true);
    setDefaultDirection("rtl");
    expect(directionMatters("Plain English")).toBe(true);
  });
});

describe("what runs left to right in every note", () => {
  const lines = (text: string) => leftToRightLines(text.split("\n"));

  it("is the YAML, code in fences and math blocks", () => {
    expect(lines("---\na: 1\n---\ntext\n```js\nx\n```\ntext\n$$\nx^2\n$$\ntext\n$$ y $$\nend")).toEqual([[1, 3], [5, 7], [9, 11], [13, 13]]);
  });

  it("reads fences in lists and quotes, and longer ones around shorter ones", () => {
    expect(lines("- ```\n  x\n  ```\n> ~~~\n> y\n> ~~~\n````\n```\n````\nend")).toEqual([[1, 3], [4, 6], [7, 9]]);
  });

  it("does not turn the rest of the note around for a fence that is still being typed", () => {
    expect(lines("one\n```\ntwo\nthree")).toEqual([[2, 2]]);
    expect(lines("---\ntwo\nthree")).toEqual([[1, 1]]);
  });

  it("is inline code, inline math and web addresses in a line", () => {
    const pieces = (line: string) => leftToRightPieces(line).map(([from, to]) => line.slice(from, to));
    expect(pieces("متن `a + b` و $x^2$ و https://example.com/a(b) پایان")).toEqual(["`a + b`", "$x^2$", "https://example.com/a(b)"]);
    expect(pieces("[متن](https://example.com/a)")).toEqual(["https://example.com/a"]);
    expect(pieces("``a ` b`` costs $5 and $6")).toEqual(["``a ` b``"]);
    expect(pieces("متن ساده")).toEqual([]);
  });
});

describe("the editor", () => {
  const open = (doc: string) => EditorState.create({ doc, extensions: [textDirection()] });

  it("reads the direction as it is typed", () => {
    let state = open("---\ndirection: rt\n---\nText");
    expect(runsRightToLeft(state)).toBe(false);
    state = state.update({ changes: { from: 17, insert: "l" } }).state;
    expect(runsRightToLeft(state)).toBe(true);
    state = state.update({ changes: { from: 0, to: state.doc.length, insert: "Another note" } }).state;
    expect(runsRightToLeft(state)).toBe(false);
  });

  it("starts with the setting", () => {
    setDefaultDirection("rtl");
    expect(runsRightToLeft(open("Text"))).toBe(true);
    expect(runsRightToLeft(open("---\ndirection: ltr\n---\nText"))).toBe(false);
  });
});
