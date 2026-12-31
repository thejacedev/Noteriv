import { beforeAll, describe, expect, it } from "vitest";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import type { Decoration } from "@codemirror/view";
import { registerTestRenderers } from "./markdown-test-renderers";
import { drawLine } from "../../components/markdown/line-decorations";
import { addRawListLine, listLineStyle } from "../../components/markdown/renderers/list-layout";
import { indentExtension } from "../indent-setting";
import { parseListLine } from "../list-line";

interface Drawn {
  from: number;
  to: number;
  /** "line", "mark", "hide" (replaced by nothing) or "widget". */
  kind: string;
  className: string;
  style: string;
  html: string;
}

beforeAll(() => registerTestRenderers());

/** What the editor adds to one line: as drawn, or as written when the cursor is on it. */
function draw(text: string, options: { raw?: boolean; tabSize?: number } = {}): Drawn[] {
  const state = EditorState.create({ doc: text, extensions: options.tabSize ? [indentExtension(options.tabSize)] : [] });
  const line = state.doc.line(1);
  const builder = new RangeSetBuilder<Decoration>();
  if (options.raw) addRawListLine(builder, line.from, text, state.tabSize);
  else drawLine({ builder, line, text, lineNumber: 1, state, reading: false }, { notePath: "" });
  const out: Drawn[] = [];
  const cursor = builder.finish().iter();
  for (; cursor.value; cursor.next()) {
    const spec = cursor.value.spec as { class?: string; attributes?: Record<string, string>; widget?: { html?: string; className?: string; checked?: boolean; pos?: number } };
    const isLine = cursor.from === cursor.to;
    const widget = spec.widget;
    out.push({
      from: cursor.from,
      to: cursor.to,
      kind: isLine ? "line" : widget ? "widget" : spec.class ? "mark" : "hide",
      className: spec.class ?? widget?.className ?? "",
      style: spec.attributes?.style ?? "",
      html: widget?.html ?? (widget && "checked" in widget ? `checkbox:${widget.checked}@${widget.pos}` : ""),
    });
  }
  return out;
}
const only = (drawn: Drawn[], kind: string) => drawn.filter((d) => d.kind === kind);

describe("a list line as drawn", () => {
  it("leaves the indent of a subtask in the line, in front of its box", () => {
    const drawn = draw("\t- [ ] sub");
    // The tab stays, in a box of its own; the box replaces "- [ ] " only.
    expect(only(drawn, "mark")).toMatchObject([{ from: 0, to: 1, className: "md-li-indent" }]);
    expect(only(drawn, "widget")).toMatchObject([{ from: 1, to: 7, html: "checkbox:false@3" }]);
  });

  it("tells the box where its [ is, whatever the indent", () => {
    for (const [text, bracket] of [["- [x] a", 2], ["  - [ ] a", 4], ["    - [x] a", 6], ["\t\t- [ ] a", 4], ["-   [ ]  a", 4]] as const) {
      const box = only(draw(text), "widget")[0];
      expect(text[bracket]).toBe("[");
      expect(box.html).toBe(`checkbox:${text[bracket + 1] === "x"}@${bracket}`);
    }
  });

  it("gives every character of the indent a box, a tab as wide as its columns", () => {
    const widths = (text: string, tabSize?: number) => only(draw(text, { tabSize }), "mark").filter((d) => d.className === "md-li-indent").map((d) => d.style);
    const col = (n: number) => `width:calc(var(--editor-font-size, 15px) * ${n})`;
    expect(widths("    - four spaces")).toEqual([col(0.55), col(0.55), col(0.55), col(0.55)]);
    expect(widths("\t- one tab")).toEqual([col(2.2)]);
    expect(widths("  \t- two spaces and a tab")).toEqual([col(0.55), col(0.55), col(1.1)]);
    expect(widths("\t- one tab", 2)).toEqual([col(1.1)]);
    expect(widths("- none")).toEqual([]);
  });

  it("indents by tab and by four spaces alike", () => {
    const style = (text: string) => only(draw(text), "line")[0].style;
    expect(style("\t- a")).toBe(style("    - a"));
    expect(style("\t\t- a")).toBe(style("        - a"));
    expect(style("\t- a")).not.toBe(style("  - a"));
    expect(style("  - a")).not.toBe(style("- a"));
  });

  it("hangs the line by its indent and its marker, so a wrapped line starts under the text", () => {
    expect(only(draw("- a"), "line")[0]).toMatchObject({
      className: "md-list-item",
      style: "padding-inline-start:calc(6px + var(--editor-font-size, 15px) * 0 + 1.1em);text-indent:calc(0px - var(--editor-font-size, 15px) * 0 - 1.1em)",
    });
    expect(only(draw("\t- [ ] a"), "line")[0].style).toBe(
      "padding-inline-start:calc(6px + var(--editor-font-size, 15px) * 2.2 + max(1.6em, 23px));text-indent:calc(0px - var(--editor-font-size, 15px) * 2.2 - max(1.6em, 23px))"
    );
    expect(only(draw("  12. a"), "line")[0].style).toBe(
      "padding-inline-start:calc(6px + var(--editor-font-size, 15px) * 1.1 + (2ch + 0.8em));text-indent:calc(0px - var(--editor-font-size, 15px) * 1.1 - (2ch + 0.8em))"
    );
  });

  it("puts the number of an ordered item in a box as wide as the line hangs", () => {
    expect(only(draw("1. a"), "mark")).toMatchObject([{ from: 0, to: 3, className: "md-ol-marker", style: "min-width:calc(1ch + 0.8em)" }]);
    expect(only(draw("\t100. a"), "mark")[1]).toMatchObject({ from: 1, to: 6, className: "md-ol-marker", style: "min-width:calc(3ch + 0.8em)" });
  });

  it("stops widening the indent of a line that is mostly whitespace", () => {
    const item = parseListLine(" ".repeat(100) + "- far")!;
    expect(listLineStyle(item)).toContain("* 17.6 + 1.1em");
    const boxes = only(draw(" ".repeat(100) + "- far"), "mark");
    expect(boxes.length).toBe(100);
    expect(boxes[0].style).toBe("width:calc(var(--editor-font-size, 15px) * 0.176)");
  });

  it("draws a heading written as an item: no #s, the heading's class, a bullet", () => {
    const drawn = draw("- #### Header _with italics_");
    expect(only(drawn, "line")[0].className).toBe("md-list-item md-h4");
    expect(drawn.filter((d) => d.kind === "widget" && d.className === "md-bullet")).toMatchObject([{ from: 0, to: 2 }]);
    expect(only(drawn, "hide")).toMatchObject([{ from: 2, to: 7 }]);
    expect(drawn.filter((d) => d.className === "md-italic")).toMatchObject([{ from: 14, to: 28, html: "<em>with italics</em>" }]);
  });

  it("draws inline markdown from where the text starts, also behind extra spaces", () => {
    expect(draw("-   **bold**").filter((d) => d.className === "md-bold")).toMatchObject([{ from: 4, to: 12 }]);
    expect(draw("- [ ]  *it*").filter((d) => d.className === "md-italic")).toMatchObject([{ from: 7, to: 11 }]);
    expect(draw("1.  `code`").filter((d) => d.className === "md-inline-code")).toMatchObject([{ from: 4, to: 10 }]);
  });

  it("can draw every kind of list line without the pieces getting out of order", () => {
    const lines = [
      "- _a_", "- **a**", "- [ ] _a_", "1. _a_", "\t- # _a_", "\t1. ## **a** b", "  - [x] ### `a`", "- # #tag", "-\t_a_",
      "- [[link]]", "1. https://example.com/a_b_c", "    - [ ] ==mark==", "- ", "\t- ", "1. ", "- [ ] ", "* * *", "- - -", "+ # ",
      "- #### Header _with italics_", "\t\t\t- [ ] #### _x_ **y** `z` [l](u)",
    ];
    for (const text of lines) {
      expect(() => draw(text), text).not.toThrow();
      expect(() => draw(text, { raw: true }), text).not.toThrow();
    }
  });
});

describe("a list line the cursor is on", () => {
  it("keeps its indent and its hanging wrap, and is otherwise shown as written", () => {
    const drawn = draw("\t- [ ] sub", { raw: true });
    expect(drawn).toHaveLength(2);
    expect(drawn[0]).toMatchObject({ kind: "line", className: "md-list-item md-list-raw" });
    expect(drawn[0].style).toBe(only(draw("\t- [ ] sub"), "line")[0].style);
    expect(drawn[1]).toMatchObject({ kind: "mark", from: 0, to: 1, className: "md-li-indent" });
  });

  it("is not given a heading's size while its #s are showing", () => {
    expect(draw("- ## Title", { raw: true })[0].className).toBe("md-list-item md-list-raw");
  });

  it("adds nothing to a line that is not a list", () => {
    expect(draw("plain text", { raw: true })).toEqual([]);
    expect(draw("# Heading", { raw: true })).toEqual([]);
    expect(draw("    indented text", { raw: true })).toEqual([]);
  });
});

describe("inline markdown in a heading", () => {
  it("is drawn, from behind the #s", () => {
    const drawn = draw("#### Heading with _italics_, **bold** and `code`");
    expect(only(drawn, "line")[0].className).toBe("md-h4");
    expect(only(drawn, "hide")).toMatchObject([{ from: 0, to: 5 }]);
    expect(drawn.filter((d) => d.kind === "widget").map((d) => d.html)).toEqual(["<em>italics</em>", "<strong>bold</strong>", "<code>code</code>"]);
    expect(drawn.find((d) => d.html === "<em>italics</em>")).toMatchObject({ from: 18, to: 27 });
  });

  it("hides every space behind the #s", () => {
    expect(only(draw("##   Wide *gap*"), "hide")).toMatchObject([{ from: 0, to: 5 }]);
    expect(draw("##   Wide *gap*").find((d) => d.className === "md-italic")).toMatchObject({ from: 10, to: 15 });
  });
});
