import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { checkboxClick, checkboxSync, checkboxSyncEdits, setCheckboxSync } from "../checkbox-sync";

const both = { parents: true, children: true };
const up = { parents: true, children: false };
const down = { parents: false, children: true };

/** Applies the edits for a box on `line` that was just changed, and gives the text back. */
function after(text: string, line: number, options = both, tabSize = 4): string {
  const lines = text.split("\n");
  const edits = checkboxSyncEdits(lines, line, options, tabSize);
  for (const [i, checked] of edits) {
    lines[i] = lines[i].replace(/\[[ xX]\]/, checked ? "[x]" : "[ ]");
  }
  return lines.join("\n");
}

describe("ticking the last task under a parent", () => {
  it("ticks the parent", () => {
    const text = ["- [ ] Trip", "  - [x] Book", "  - [x] Pack"].join("\n");
    expect(after(text, 2, up)).toBe(["- [x] Trip", "  - [x] Book", "  - [x] Pack"].join("\n"));
  });

  it("leaves the parent while another task is still open", () => {
    const text = ["- [ ] Trip", "  - [ ] Book", "  - [x] Pack"].join("\n");
    expect(after(text, 2, up)).toBe(text);
  });

  it("goes up through every level", () => {
    const text = ["- [ ] A", "  - [x] B", "  - [ ] C", "    - [x] D", "    - [x] E"].join("\n");
    expect(after(text, 4, up)).toBe(["- [x] A", "  - [x] B", "  - [x] C", "    - [x] D", "    - [x] E"].join("\n"));
  });

  it("stops going up where a level is still open", () => {
    const text = ["- [ ] A", "  - [ ] B", "  - [ ] C", "    - [x] D"].join("\n");
    expect(after(text, 3, up)).toBe(["- [ ] A", "  - [ ] B", "  - [x] C", "    - [x] D"].join("\n"));
  });
});

describe("unticking a task", () => {
  it("unticks every task above it", () => {
    const text = ["- [x] A", "  - [x] B", "    - [ ] C", "  - [x] D"].join("\n");
    expect(after(text, 2, up)).toBe(["- [ ] A", "  - [ ] B", "    - [ ] C", "  - [x] D"].join("\n"));
  });
});

describe("ticking a parent by hand", () => {
  it("ticks every task under it with children on", () => {
    const text = ["- [x] A", "  - [ ] B", "    - [ ] C", "  - [x] D", "- [ ] E"].join("\n");
    expect(after(text, 0, down)).toBe(["- [x] A", "  - [x] B", "    - [x] C", "  - [x] D", "- [ ] E"].join("\n"));
  });

  it("unticks them again", () => {
    const text = ["- [ ] A", "  - [x] B", "  - [x] C"].join("\n");
    expect(after(text, 0, down)).toBe(["- [ ] A", "  - [ ] B", "  - [ ] C"].join("\n"));
  });

  it("leaves the tasks under it with only parents on", () => {
    const text = ["- [x] A", "  - [ ] B"].join("\n");
    expect(after(text, 0, up)).toBe(text);
  });

  it("does nothing with both off", () => {
    const text = ["- [ ] A", "  - [x] B"].join("\n");
    expect(after(text, 1, { parents: false, children: false })).toBe(text);
  });
});

describe("what counts as under", () => {
  it("looks past a plain bullet between two tasks", () => {
    const text = ["- [ ] A", "  - Notes", "    - [x] B"].join("\n");
    expect(after(text, 2, up)).toBe(["- [x] A", "  - Notes", "    - [x] B"].join("\n"));
  });

  it("counts only the nearest tasks for a parent", () => {
    // C is under B, so only B counts for A; B is ticked.
    const text = ["- [ ] A", "  - [x] B", "    - [ ] C"].join("\n");
    expect(after(text, 1, up)).toBe(["- [x] A", "  - [x] B", "    - [ ] C"].join("\n"));
  });

  it("reads tabs by the tab size", () => {
    const text = ["- [ ] A", "\t- [x] B", "\t\t- [x] C"].join("\n");
    expect(after(text, 2, up, 4)).toBe(["- [x] A", "\t- [x] B", "\t\t- [x] C"].join("\n"));
  });

  it("keeps an item together across a blank line and text inside it", () => {
    const text = ["- [ ] A", "", "  Some text", "  - [x] B"].join("\n");
    expect(after(text, 3, up)).toBe(["- [x] A", "", "  Some text", "  - [x] B"].join("\n"));
  });

  it("stops at text at the margin", () => {
    const text = ["- [ ] A", "Paragraph", "  - [x] B"].join("\n");
    expect(after(text, 2, up)).toBe(text);
  });

  it("does not count a box inside a code block", () => {
    const text = ["- [ ] A", "  - [x] B", "  ```", "  - [ ] not a task", "  ```"].join("\n");
    expect(after(text, 1, up)).toBe(["- [x] A", "  - [x] B", "  ```", "  - [ ] not a task", "  ```"].join("\n"));
  });

  it("does not touch a box inside a code block with children on", () => {
    const text = ["- [x] A", "  ```", "  - [ ] not a task", "  ```", "  - [ ] B"].join("\n");
    expect(after(text, 0, down)).toBe(["- [x] A", "  ```", "  - [ ] not a task", "  ```", "  - [x] B"].join("\n"));
  });

  it("does not count a box the editor does not draw", () => {
    const text = ["- [ ] A", "  - [-] Dropped", "  1. [ ] Numbered", "  - [x] B"].join("\n");
    expect(after(text, 3, up)).toBe(["- [x] A", "  - [-] Dropped", "  1. [ ] Numbered", "  - [x] B"].join("\n"));
  });

  it("leaves a task under a numbered item to that item", () => {
    const text = ["1. Step", "   - [x] B", "   - [x] C"].join("\n");
    expect(after(text, 2, both)).toBe(text);
  });

  it("reads a capital X as ticked", () => {
    const text = ["- [ ] A", "  - [X] B", "  - [x] C"].join("\n");
    expect(after(text, 2, up)).toBe(["- [x] A", "  - [X] B", "  - [x] C"].join("\n"));
  });

  it("ignores lines in the properties", () => {
    const text = ["---", "list:", "  - [ ] x", "---", "- [ ] A", "  - [x] B"].join("\n");
    expect(after(text, 5, up)).toBe(["---", "list:", "  - [ ] x", "---", "- [x] A", "  - [x] B"].join("\n"));
  });
});

describe("in an editor", () => {
  const make = (text: string) => EditorState.create({ doc: text, extensions: [checkboxSync()] });
  const markAt = (state: EditorState, line: number) => state.doc.line(line).from + state.doc.line(line).text.indexOf("[") + 1;

  it("changes the boxes in the same step as a click", () => {
    setCheckboxSync(both);
    const state = make(["- [ ] A", "  - [ ] B", "  - [x] C"].join("\n"));
    const at = markAt(state, 2);
    const tr = state.update({ changes: { from: at, to: at + 1, insert: "x" }, annotations: checkboxClick.of(true) });
    expect(tr.newDoc.toString()).toBe(["- [x] A", "  - [x] B", "  - [x] C"].join("\n"));
    setCheckboxSync({ parents: false, children: false });
  });

  it("follows typing in place of the mark", () => {
    setCheckboxSync(both);
    const state = make(["- [x] A", "  - [x] B"].join("\n"));
    const at = markAt(state, 2);
    const tr = state.update({ changes: { from: at, to: at + 1, insert: " " }, userEvent: "input.type" });
    expect(tr.newDoc.toString()).toBe(["- [ ] A", "  - [ ] B"].join("\n"));
    setCheckboxSync({ parents: false, children: false });
  });

  it("leaves a change that is not by hand alone", () => {
    setCheckboxSync(both);
    const state = make(["- [ ] A", "  - [ ] B"].join("\n"));
    const at = markAt(state, 2);
    const tr = state.update({ changes: { from: at, to: at + 1, insert: "x" } });
    expect(tr.newDoc.toString()).toBe(["- [ ] A", "  - [x] B"].join("\n"));
    const undo = state.update({ changes: { from: at, to: at + 1, insert: "x" }, userEvent: "undo" });
    expect(undo.newDoc.toString()).toBe(["- [ ] A", "  - [x] B"].join("\n"));
    setCheckboxSync({ parents: false, children: false });
  });

  it("leaves typing a new task alone", () => {
    setCheckboxSync(both);
    const state = make(["- [x] A", "  - [x] B", ""].join("\n"));
    const end = state.doc.length;
    const tr = state.update({ changes: { from: end, insert: "  - [ ] C" }, userEvent: "input.type" });
    expect(tr.newDoc.toString()).toBe(["- [x] A", "  - [x] B", "  - [ ] C"].join("\n"));
    setCheckboxSync({ parents: false, children: false });
  });

  it("does nothing with the settings off", () => {
    setCheckboxSync({ parents: false, children: false });
    const state = make(["- [ ] A", "  - [ ] B"].join("\n"));
    const at = markAt(state, 2);
    const tr = state.update({ changes: { from: at, to: at + 1, insert: "x" }, annotations: checkboxClick.of(true) });
    expect(tr.newDoc.toString()).toBe(["- [ ] A", "  - [x] B"].join("\n"));
  });
});
