import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { selectedText } from "../editor-clipboard";

describe("selectedText", () => {
  it("is the selected part of the note", () => {
    const state = EditorState.create({ doc: "one two three", selection: EditorSelection.single(4, 7) });
    expect(selectedText(state)).toBe("two");
  });

  it("puts each selected range on its own line, as Ctrl+C does", () => {
    const state = EditorState.create({
      doc: "one two three",
      selection: EditorSelection.create([EditorSelection.range(0, 3), EditorSelection.range(8, 13)]),
      extensions: EditorState.allowMultipleSelections.of(true),
    });
    expect(selectedText(state)).toBe("one\nthree");
  });

  it("is empty with only a cursor", () => {
    const state = EditorState.create({ doc: "one", selection: EditorSelection.cursor(1) });
    expect(selectedText(state)).toBe("");
  });
});
