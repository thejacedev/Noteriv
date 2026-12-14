import { beforeAll, describe, expect, it } from "vitest";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import type { Decoration } from "@codemirror/view";
import { registerTestRenderers } from "./markdown-test-renderers";
import { drawLine } from "../../components/markdown/line-decorations";

beforeAll(() => registerTestRenderers());

/** The inline pieces the editor draws in a line: the text each replaces and the markup it becomes. */
function drawn(text: string): { text: string; html: string; className: string }[] {
  const state = EditorState.create({ doc: text });
  const builder = new RangeSetBuilder<Decoration>();
  drawLine({ builder, line: state.doc.line(1), text, lineNumber: 1, state, reading: false }, { notePath: "" });
  const out: { text: string; html: string; className: string }[] = [];
  const cursor = builder.finish().iter();
  for (; cursor.value; cursor.next()) {
    const widget = (cursor.value.spec as { widget?: { html?: string; className?: string } }).widget;
    if (widget?.html !== undefined) out.push({ text: text.slice(cursor.from, cursor.to), html: widget.html, className: widget.className ?? "" });
  }
  return out;
}
const emphasis = (text: string) => drawn(text).filter((d) => /^md-(italic|bold|bold-italic)$/.test(d.className)).map((d) => d.html);

describe("emphasis written with underscores", () => {
  it("is drawn like emphasis written with stars", () => {
    expect(emphasis("some _italic_ text")).toEqual(["<em>italic</em>"]);
    expect(emphasis("some __bold__ text")).toEqual(["<strong>bold</strong>"]);
    expect(emphasis("some ___both___ text")).toEqual(["<strong><em>both</em></strong>"]);
    expect(emphasis("_start_ and _end_")).toEqual(["<em>start</em>", "<em>end</em>"]);
    expect(emphasis("item with _underscore italics_, *star italics*, __underscore bold__ and **star bold**")).toEqual([
      "<em>underscore italics</em>",
      "<em>star italics</em>",
      "<strong>underscore bold</strong>",
      "<strong>star bold</strong>",
    ]);
  });

  it("works next to punctuation and in other scripts", () => {
    expect(emphasis("(_aside_), \"_quoted_\" and _last_.")).toEqual(["<em>aside</em>", "<em>quoted</em>", "<em>last</em>"]);
    expect(emphasis("ein _schönes_ Wort")).toEqual(["<em>schönes</em>"]);
    expect(emphasis("это _важно_ здесь")).toEqual(["<em>важно</em>"]);
    expect(emphasis("_foo_bar_")).toEqual(["<em>foo_bar</em>"]);
  });

  it("leaves an underscore inside a word alone", () => {
    expect(emphasis("A paragraph with snake_case_words and a file_name.md that must stay as written.")).toEqual([]);
    expect(emphasis("my_var and your_var and their_var")).toEqual([]);
    expect(emphasis("über_schön_ist and naïve_café_x")).toEqual([]);
    expect(emphasis("a_b_ and _c_d")).toEqual([]);
    expect(emphasis("2_000_000 and x_1_y")).toEqual([]);
  });

  it("leaves lone and spaced underscores alone", () => {
    expect(emphasis("a _ b _ c")).toEqual([]);
    expect(emphasis("_ not italic _")).toEqual([]);
    expect(emphasis("____")).toEqual([]);
    expect(emphasis("fill in: ______")).toEqual([]);
    expect(emphasis("one _lonely underscore")).toEqual([]);
  });

  it("leaves an underscore behind a backslash alone", () => {
    expect(emphasis("\\_not italic\\_")).toEqual([]);
  });

  it("draws __init__ as bold, as markdown says", () => {
    expect(emphasis("the __init__ method")).toEqual(["<strong>init</strong>"]);
  });

  it("does not reach into code, links, addresses, math or tags", () => {
    expect(emphasis("`_private_` and `__init__`")).toEqual([]);
    expect(emphasis("[[note_name_here]] and [[_draft_]]")).toEqual([]);
    expect(emphasis("see [the _docs_](https://example.com/a_b_c)")).toEqual([]);
    expect(emphasis("https://example.com/_next_/static and https://example.com/__init__.py")).toEqual([]);
    expect(emphasis("$a_1 + b_1$ and $x_i$")).toEqual([]);
    expect(emphasis("#tag_name, #other_tag_ and #a_b_c")).toEqual([]);
  });

  it("keeps the address, the code and the link drawn as before", () => {
    expect(drawn("https://example.com/_next_/static").map((d) => d.text)).toEqual(["https://example.com/_next_/static"]);
    expect(drawn("`_private_`").map((d) => d.html)).toEqual(["<code>_private_</code>"]);
    expect(drawn("[[note_name_here]]").map((d) => d.text)).toEqual(["[[note_name_here]]"]);
  });
});
