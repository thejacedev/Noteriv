import { describe, expect, it } from "vitest";
import { EditorState, Text } from "@codemirror/state";
import { Decoration, WidgetType, type DecorationSet } from "@codemirror/view";
import { drawnParts, noTextEdits } from "../reading-selection";

class Box extends WidgetType {
  toDOM(): HTMLElement { throw new Error("not drawn in a test"); }
}
const box = () => Decoration.replace({ widget: new Box() });
const hidden = (name: string) => Decoration.line({ class: name });

function parts(doc: Text, sets: DecorationSet[]): string[] {
  const found: string[] = [];
  drawnParts(sets, doc).between(0, doc.length, (from, to) => { found.push(doc.sliceString(from, to)); });
  return found;
}

describe("drawnParts", () => {
  it("is each part that stands in for Markdown, and not styled text", () => {
    const doc = Text.of(["Some **bold** and ==marked== text"]);
    const set = Decoration.set([box().range(5, 13), Decoration.mark({ class: "hl" }).range(18, 28)]);
    expect(parts(doc, [set])).toEqual(["**bold**"]);
  });

  it("takes the hidden lines of a code block with the line it is drawn on", () => {
    const doc = Text.of(["Before", "```js", "one()", "", "```", "After **b**"]);
    const at = (n: number) => doc.line(n).from;
    const set = Decoration.set([
      box().range(at(2), doc.line(2).to),
      hidden("md-codeblock-hidden").range(at(3)),
      hidden("md-codeblock-hidden").range(at(4)),
      hidden("md-codeblock-hidden").range(at(5)),
      box().range(at(6) + 6, at(6) + 11),
    ]);
    expect(parts(doc, [set])).toEqual(["```js\none()\n\n```", "**b**"]);
  });

  it("leaves lines alone that do not follow a drawn one", () => {
    const doc = Text.of(["**a** b", "x", "y"]);
    const set = Decoration.set([
      box().range(0, 5),
      Decoration.line({ class: "md-comment-line" }).range(doc.line(2).from),
      hidden("md-codeblock-hidden").range(doc.line(3).from),
    ]);
    expect(parts(doc, [set])).toEqual(["**a**"]);
  });

  it("puts the parts of several sources in the order of the note", () => {
    const doc = Text.of(["$x$ and **b**"]);
    const bold = Decoration.set([box().range(8, 13)]);
    const math = Decoration.set([box().range(0, 3)]);
    expect(parts(doc, [bold, math])).toEqual(["$x$", "**b**"]);
  });
});

describe("noTextEdits", () => {
  const state = EditorState.create({ doc: "- [ ] Open task", extensions: noTextEdits });
  const after = (userEvent?: string) =>
    state.update({ changes: { from: 3, to: 4, insert: "x" }, userEvent }).state.doc.toString();

  it.each(["input.type", "input.paste", "input.drop", "delete.cut", "delete.backward", "move.drop"])("refuses %s", (event) => {
    expect(after(event)).toBe("- [ ] Open task");
  });

  it("lets a ticked task and the note's new text through", () => {
    expect(after()).toBe("- [x] Open task");
  });
});
