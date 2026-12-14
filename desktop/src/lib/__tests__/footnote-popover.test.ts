import { beforeAll, describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { registerTestRenderers } from "./markdown-test-renderers";
import { footnoteText } from "../footnotes";
import { footnoteMarkup, footnoteRefAt } from "../../components/markdown/footnote-popover";

beforeAll(() => registerTestRenderers());

describe("footnoteText", () => {
  const note = [
    "# Title[^1]",
    "",
    "A claim[^2] and one more[^long].",
    "",
    "[^1]: The title's source.",
    "[^2]:   Padded with spaces.  ",
    "[^long]: First line,",
    "    a second line of the same footnote,",
    "\tand a third.",
    "Not part of it.",
    "[^empty]:",
  ].join("\n");

  it("gives the text of the footnote a reference points at", () => {
    expect(footnoteText(note, "1")).toBe("The title's source.");
    expect(footnoteText(note, "2")).toBe("Padded with spaces.");
  });

  it("takes the indented lines that follow as part of the footnote", () => {
    expect(footnoteText(note, "long")).toBe("First line,\na second line of the same footnote,\nand a third.");
  });

  it("tells a footnote with no text from one that is not defined", () => {
    expect(footnoteText(note, "empty")).toBe("");
    expect(footnoteText(note, "3")).toBeNull();
    expect(footnoteText(note, "lon")).toBeNull();
  });

  it("takes the first definition when a label is defined twice", () => {
    expect(footnoteText("[^a]: one\n[^a]: two", "a")).toBe("one");
  });

  it("does not read a definition out of a code block", () => {
    expect(footnoteText("```\n[^1]: an example\n```", "1")).toBeNull();
    expect(footnoteText("~~~\n[^1]: an example\n~~~\n[^1]: the real one", "1")).toBe("the real one");
  });

  it("reads a note with Windows line endings", () => {
    expect(footnoteText("Text[^1]\r\n\r\n[^1]: Source.\r\n    More.\r\n", "1")).toBe("Source.\nMore.");
  });

  it("reads text in a script written from the right", () => {
    expect(footnoteText("Pattern[^3]\n\n[^3]: الگوی صندوق ورودی و صندوق خروجی", "3")).toBe("الگوی صندوق ورودی و صندوق خروجی");
  });
});

describe("footnoteRefAt", () => {
  const state = (doc: string) => {
    const s = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] });
    ensureSyntaxTree(s, s.doc.length, 5000);
    return s;
  };

  it("finds the reference under the pointer, and only there", () => {
    const s = state("# Title[^1]\n\nA claim[^22] here.");
    // "# Title" is 7 characters, so the reference takes 7 to 11.
    expect(footnoteRefAt(s, 7, 1)).toEqual({ from: 7, to: 11, id: "1" });
    expect(footnoteRefAt(s, 9, 1)).toEqual({ from: 7, to: 11, id: "1" });
    expect(footnoteRefAt(s, 11, -1)).toEqual({ from: 7, to: 11, id: "1" });
    expect(footnoteRefAt(s, 3, 1)).toBeNull();
    const second = s.doc.line(3).from + "A claim".length;
    expect(footnoteRefAt(s, second + 2, -1)).toEqual({ from: second, to: second + 5, id: "22" });
    expect(footnoteRefAt(s, second + 8, 1)).toBeNull();
  });

  it("takes the side of the pointer at the edges", () => {
    const s = state("ab[^1]cd");
    expect(footnoteRefAt(s, 2, -1)).toBeNull();
    expect(footnoteRefAt(s, 2, 1)).not.toBeNull();
    expect(footnoteRefAt(s, 6, 1)).toBeNull();
    expect(footnoteRefAt(s, 6, -1)).not.toBeNull();
  });

  it("leaves a definition, and code, alone", () => {
    expect(footnoteRefAt(state("[^1]: The source."), 2, 1)).toBeNull();
    expect(footnoteRefAt(state("An example: `[^1]` in code."), 15, 1)).toBeNull();
    const fenced = state("```\nsee[^1]\n```\n\nreal[^1]");
    expect(footnoteRefAt(fenced, fenced.doc.line(2).from + 4, 1)).toBeNull();
    expect(footnoteRefAt(fenced, fenced.doc.line(5).from + 5, 1)).toMatchObject({ id: "1" });
  });
});

describe("footnoteMarkup", () => {
  it("formats the footnote the way a line of the note is formatted", () => {
    const note = "Text[^1]\n\n[^1]: A **bold** claim, see [[Other note]] and `code`.";
    const html = footnoteMarkup(note, "1", "");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain('data-target="Other note"');
    expect(html).toContain("<code");
    expect(html).not.toContain("**");
  });

  it("keeps the lines of a footnote apart", () => {
    expect(footnoteMarkup("x[^1]\n\n[^1]: one\n    two", "1", "")).toBe("one<br>two");
  });

  it("writes markup in the footnote as text", () => {
    expect(footnoteMarkup("x[^1]\n\n[^1]: 1 < 2 & 3 > 2", "1", "")).toBe("1 &lt; 2 &amp; 3 &gt; 2");
  });

  it("says when there is nothing to show", () => {
    expect(footnoteMarkup("x[^1]", "1", "")).toBeNull();
    expect(footnoteMarkup("x[^1]\n\n[^1]:", "1", "")).toBe("");
  });
});
