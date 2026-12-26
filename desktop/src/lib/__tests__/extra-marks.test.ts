import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import type { Decoration } from "@codemirror/view";
import { inlineHtml, cellHtml } from "../../components/markdown/line-decorations";
import { RenderedMarkdownWidget } from "../../components/markdown/widget";
import { standsInTable, tableRenderer } from "../../components/markdown/renderers/tables";
import { answerHtml } from "../ai-chat";
import {
  extraMarks,
  extraMarksToHtml,
  findMarks,
  onExtraMarksChange,
  setExtraMarks,
  spoilersForPage,
  withoutExtraMarks,
  type ExtraMark,
} from "../extra-marks";
import { markdownToHTML } from "../markdown-to-html";
import { DEFAULT_SETTINGS, mergeSettings } from "../settings";
import { splitCells } from "../table-row";
import { registerTestRenderers } from "./markdown-test-renderers";

beforeAll(registerTestRenderers);
afterEach(() => setExtraMarks({ spoilers: false, underline: false }));

const both = () => setExtraMarks({ spoilers: true, underline: true });
/** The texts of the pieces found. */
const pieces = (text: string, mark: ExtraMark) => findMarks(text, mark).map((m) => text.slice(m.textFrom, m.textTo));
const live = (text: string) => inlineHtml(text, { notePath: "" });
const cover = (html: string) => `<span class="md-spoiler" title="Click to show"><span class="md-spoiler-text">${html}</span></span>`;

describe("what is a spoiler or underlined (issues 158 and 159)", () => {
  it("is the text between two marks", () => {
    expect(pieces("This is a ||hidden text|| spoiler.", "||")).toEqual(["hidden text"]);
    expect(pieces("This is ++underlined text++.", "++")).toEqual(["underlined text"]);
    expect(pieces("||a|| and ||b||", "||")).toEqual(["a", "b"]);
    expect(findMarks("x ||ab|| y", "||")).toEqual([{ from: 2, to: 8, textFrom: 4, textTo: 6 }]);
  });

  it("can hold one of the characters, and other marks", () => {
    expect(pieces("||a | b||", "||")).toEqual(["a | b"]);
    expect(pieces("++1 + 1++", "++")).toEqual(["1 + 1"]);
    expect(pieces("||**bold** and ++under++||", "||")).toEqual(["**bold** and ++under++"]);
  });

  it("is not code written in a sentence", () => {
    expect(pieces("if a || b || c", "||")).toEqual([]);
    expect(pieces("C++ and g++ are not Java", "++")).toEqual([]);
    expect(pieces("C++11 and C++14", "++")).toEqual([]);
    expect(pieces("i++; j++;", "++")).toEqual([]);
    expect(pieces("i++ and ++x++", "++")).toEqual(["x"]);
    expect(pieces("++C++11++", "++")).toEqual(["C++11"]);
  });

  it("needs exactly two, on one line, with something between", () => {
    for (const text of ["||||", "|||a|||", "|| ||", "||a", "a||", "||a|", "||a\nb||", "\\||a||"]) expect(pieces(text, "||")).toEqual([]);
    for (const text of ["++++", "+++a+++", "++ ++", "++a", "++a\nb++", "\\++a++"]) expect(pieces(text, "++")).toEqual([]);
  });

  it("does not start or end in code, math, a link's address or a tag", () => {
    expect(pieces("`a ||b` c||", "||")).toEqual([]);
    expect(pieces("`a || b` or `c || d`", "||")).toEqual([]);
    expect(pieces("`i++` and `j++`", "++")).toEqual([]);
    expect(pieces("$||x||$ is a norm", "||")).toEqual([]);
    expect(pieces("[[a||b]] c||", "||")).toEqual([]);
    expect(pieces("[t](x++a) b++", "++")).toEqual([]);
    expect(pieces('<a title="++a">b++</a>', "++")).toEqual([]);
    expect(pieces("||`a || b`||", "||")).toEqual(["`a || b`"]);
  });

  it("takes an address whole", () => {
    expect(pieces("++https://a.b/c++", "++")).toEqual(["https://a.b/c"]);
    expect(pieces("||https://a.b/c|| d", "||")).toEqual(["https://a.b/c"]);
    expect(pieces("++see https://a.b/c++/d now++", "++")).toEqual(["see https://a.b/c++/d now"]);
  });

  it("works in text without spaces between the words", () => {
    expect(pieces("这是++下划线++文字", "++")).toEqual(["下划线"]);
    expect(pieces("متن ++زیرخط++دار", "++")).toEqual(["زیرخط"]);
  });

  it("is quick on a long line of marks", () => {
    const started = performance.now();
    findMarks("||a ".repeat(20000), "||");
    findMarks("`".repeat(3000) + "++a".repeat(5000), "++");
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe("with both settings off, which is how they start", () => {
  const texts = ["a ||b|| c ++d++", "||b||\n---\nx", "| a | b |\n|---|---|\n| \\|\\|x\\|\\| | ++y++ |", "- ||a||\n- ++b++", "> ||a||"];

  it("is off", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ spoilers: false, underlineMarks: false });
    expect(mergeSettings({})).toMatchObject({ spoilers: false, underlineMarks: false });
    expect(extraMarks()).toEqual({ spoilers: false, underline: false });
  });

  it("draws the text as it is written", () => {
    for (const text of texts) {
      expect(markdownToHTML(text)).not.toMatch(/md-spoiler|<u[ >]/);
      expect(live(text)).not.toMatch(/md-spoiler|<u[ >]/);
    }
    expect(markdownToHTML(texts[0])).toBe("<p>a ||b|| c ++d++</p>");
    // A line with a bar over a rule is a table, as it always was.
    expect(markdownToHTML(texts[1])).toContain("<table>");
  });
});

describe("drawn", () => {
  beforeEach(both);

  it("in the editor", () => {
    expect(live("a ||b|| c")).toBe(`a <span class="md-spoiler-wrapper">${cover("b")}</span> c`);
    expect(live("a ++b++ c")).toBe(`a <span class="md-underline-wrapper"><u class="md-underline">b</u></span> c`);
  });

  it("in a page that leaves the app", () => {
    expect(markdownToHTML("a ||b|| c ++d++")).toBe(`<p>a ${cover("b")} c <u class="md-underline">d</u></p>`);
  });

  it("with the formatting in it, and in other formatting", () => {
    for (const draw of [live, markdownToHTML]) {
      expect(draw("||**b** [[N]]||")).toMatch(/md-spoiler-text">.*<strong>b<\/strong>.*N/);
      expect(draw("**a ++b++**")).toMatch(/<strong>a .*<u class="md-underline">b<\/u>.*<\/strong>/);
      expect(draw("==a ++b++==")).toMatch(/<mark class="md-highlight">a .*<u class="md-underline">b<\/u>.*<\/mark>/);
      expect(draw("++a ==b==++")).toMatch(/<u class="md-underline">a .*<mark class="md-highlight">b<\/mark>.*<\/u>/);
      expect(draw("||a ++b++||")).toMatch(/md-spoiler-text">a .*<u class="md-underline">b<\/u>/);
      expect(draw("++a ||b||++")).toMatch(/<u class="md-underline">a .*md-spoiler-text">b</);
    }
  });

  it("not in code", () => {
    for (const draw of [live, markdownToHTML]) {
      expect(draw("`a ||b|| ++c++`")).toContain("a ||b|| ++c++");
      expect(draw("`a || b` or `c || d`")).not.toContain("md-spoiler");
    }
    expect(markdownToHTML("```\n||a|| ++b++\n```")).toBe("<pre><code>||a|| ++b++</code></pre>");
  });

  it("not across the edge of other formatting", () => {
    expect(extraMarksToHtml("<em>a ++b</em> c++")).toBe("<em>a ++b</em> c++");
    expect(extraMarksToHtml('<a href="x++a">b++</a>')).toBe('<a href="x++a">b++</a>');
  });

  it("in a cell of a table, where the bars are written with a backslash", () => {
    const [cell] = splitCells(" \\|\\|x\\|\\| ");
    expect(cellHtml(cell, { notePath: "" })).toContain(cover("x"));
    const table = markdownToHTML("| a | b |\n|---|---|\n| \\|\\|x\\|\\| | ++y++ |");
    expect(table).toContain(`${cover("x")}</td>`);
    expect(table).toContain(`<u class="md-underline">y</u></td>`);
  });

  it("one without the other", () => {
    setExtraMarks({ spoilers: false, underline: true });
    expect(markdownToHTML("||a|| ++b++")).toBe(`<p>||a|| <u class="md-underline">b</u></p>`);
    setExtraMarks({ spoilers: true, underline: false });
    expect(markdownToHTML("||a|| ++b++")).toBe(`<p>${cover("a")} ++b++</p>`);
  });

  it("not in an answer of the AI chat, which means `a || b`", () => {
    expect(answerHtml("Use x||y||z or ++i and j++")).toBe("<p>Use x||y||z or ++i and j++</p>");
    expect(extraMarks()).toEqual({ spoilers: true, underline: true });
    expect(() => withoutExtraMarks(() => { throw new Error("x"); })).toThrow();
    expect(extraMarks().spoilers).toBe(true);
  });

  it("so that a published page, which has no script, can show it", () => {
    expect(spoilersForPage(markdownToHTML("||a||"))).toContain('<span class="md-spoiler" tabindex="0" ');
  });
});

describe("a line that starts and ends with a spoiler", () => {
  /** Whether the table renderer takes a line of a note. */
  const isRow = (note: string, lineNumber: number) => {
    const state = EditorState.create({ doc: note });
    const line = state.doc.line(lineNumber);
    const builder = new RangeSetBuilder<Decoration>();
    return tableRenderer.process({ builder, line, text: line.text, lineNumber, state }, { notePath: "" });
  };

  it("is no row of a table", () => {
    both();
    expect(isRow("||hidden||", 1)).toBe(false);
    expect(isRow("a\n||x|| and ||y||\nb", 2)).toBe(false);
    expect(isRow("||x||\n||y||", 2)).toBe(false);
    expect(markdownToHTML("||hidden||\n---\nb")).not.toContain("<table>");
  });

  it("is one in a table, where the first cell is empty", () => {
    both();
    const table = "| a | b | c |\n|---|---|---|\n| 1 | 2 | 3 |\n||x||";
    expect(isRow(table, 4)).toBe(true);
    expect(isRow("||x||\n|---|---|---|", 1)).toBe(true);
    expect(isRow(table, 1)).toBe(true);
    expect(markdownToHTML("||x||\n|---|---|---|\n| 1 | 2 | 3 |")).toContain("<table>");
    expect(standsInTable((n) => ["", "||x||"][n] ?? null, 1)).toBe(false);
  });

  it("is a row while spoilers are off, as it always was", () => {
    expect(isRow("||hidden||", 1)).toBe(true);
  });
});

describe("the element of a spoiler", () => {
  it("is kept while its markup is the same, so that it stays uncovered when the cursor moves", () => {
    const widget = (html: string) => new RenderedMarkdownWidget(html, "md-spoiler-wrapper");
    expect(widget(cover("a")).eq(widget(cover("a")))).toBe(true);
    expect(widget(cover("a")).eq(widget(cover("b")))).toBe(false);
    expect(widget("<b>a</b>").eq(widget("<b>a</b>"))).toBe(false);
  });
});

describe("the settings", () => {
  it("reach the notes that are open", () => {
    const heard = vi.fn();
    const stop = onExtraMarksChange(heard);
    setExtraMarks({ spoilers: true, underline: false });
    setExtraMarks({ spoilers: true, underline: false });
    expect(heard).toHaveBeenCalledTimes(1);
    setExtraMarks({ spoilers: "yes", underline: 1 });
    expect(extraMarks()).toEqual({ spoilers: false, underline: false });
    stop();
    both();
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
