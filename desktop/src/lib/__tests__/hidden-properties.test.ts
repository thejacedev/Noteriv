import { describe, expect, it } from "vitest";
import { EditorState, type StateCommand, type Transaction } from "@codemirror/state";
import {
  copyLineUp, cursorDocStart, deleteCharBackward, deleteCharForward, history, indentMore,
  moveLineUp, redo, selectAll, undo,
} from "@codemirror/commands";
import { hiddenProperties, hiddenUpTo, propertiesEndLine, startBelowProperties } from "../hidden-properties";

const YAML = "---\ntitle: One # kept\ntags: [a, b]\n---\n";
const BODY = "First\nSecond\n";

/** The note as the editor has it right after opening it. */
const open = (doc: string) =>
  startBelowProperties(EditorState.create({ doc, extensions: [hiddenProperties(), history(), EditorState.allowMultipleSelections.of(true)] }));

function run(state: EditorState, ...commands: unknown[]): EditorState {
  let now = state;
  // The commands used here only ask for the state and for a way to hand on a transaction.
  for (const command of commands) (command as StateCommand)({ state: now, dispatch: (tr: Transaction) => { now = tr.state; } });
  return now;
}
const type = (state: EditorState, text: string) => state.update(state.replaceSelection(text), { userEvent: "input.type" }).state;
/** What a command that needs an editor on screen does to the note: it takes out a stretch of it. */
const cut = (state: EditorState, from: number, to: number, how: string) =>
  state.update({ changes: { from, to }, userEvent: `delete.${how}` }).state;
const text = (state: EditorState) => state.doc.toString();

describe("the hidden properties block", () => {
  it("is hidden when it holds properties and a line follows it", () => {
    expect(hiddenUpTo(open(YAML + BODY))).toBe(YAML.length);
    expect(hiddenUpTo(open(YAML))).toBe(YAML.length);
  });

  it("stays on the page when it could not be got at otherwise", () => {
    expect(hiddenUpTo(open("No properties"))).toBe(0);
    expect(hiddenUpTo(open(YAML.trimEnd()))).toBe(0);
    expect(hiddenUpTo(open("---\na: [\n---\nx"))).toBe(0);
    expect(hiddenUpTo(open("---\n---\nx"))).toBe(0);
    expect(hiddenUpTo(open("---\nnot closed\nx"))).toBe(0);
    expect(hiddenUpTo(EditorState.create({ doc: YAML + BODY }))).toBe(0);
  });

  it("finds the line that closes the block", () => {
    expect(propertiesEndLine(open(YAML + BODY).doc)).toBe(4);
    expect(propertiesEndLine(open("---\na: 1\n...\nx").doc)).toBe(3);
    expect(propertiesEndLine(open("a\n---\nb\n---").doc)).toBeNull();
  });
});

describe("editing a note whose properties are hidden", () => {
  const note = () => open(YAML + BODY);

  it("types into the note's own text right after opening it", () => {
    expect(text(type(note(), "x"))).toBe(`${YAML}x${BODY}`);
  });

  it("types into the note's own text from the start of the document", () => {
    expect(text(type(run(note(), cursorDocStart), "x"))).toBe(`${YAML}x${BODY}`);
  });

  it("leaves the block alone at Backspace and at delete to the start of the line", () => {
    expect(text(run(note(), deleteCharBackward))).toBe(YAML + BODY);
    expect(text(cut(note(), YAML.length - 1, YAML.length, "backward"))).toBe(YAML + BODY);
    expect(text(run(note(), deleteCharForward))).toBe(`${YAML}irst\nSecond\n`);
  });

  it("selects and deletes everything but the block", () => {
    const all = run(note(), selectAll);
    expect(all.selection.main.from).toBe(YAML.length);
    expect(all.selection.main.to).toBe(YAML.length + BODY.length);
    expect(text(run(all, deleteCharBackward))).toBe(YAML);
    expect(text(type(all, "New"))).toBe(`${YAML}New`);
    expect(text(type(run(all, deleteCharBackward), "New"))).toBe(`${YAML}New`);
  });

  it("does not move, copy or delete a line into it", () => {
    expect(text(run(note(), moveLineUp))).toBe(YAML + BODY);
    expect(text(run(note(), copyLineUp))).toBe(`${YAML}First\n${BODY}`);
    // Delete line takes the line break before the line with it.
    expect(text(cut(note(), YAML.length - 1, YAML.length + 5, "line"))).toBe(`${YAML}\nSecond\n`);
    expect(text(run(note(), selectAll, indentMore)).startsWith(YAML)).toBe(true);
  });

  it("replaces a word in the note and not in the block", () => {
    const doc = "---\ntitle: cat\n---\ncat and cat";
    const at = [...doc.matchAll(/cat/g)].map((m) => ({ from: m.index, to: m.index + 3, insert: "dog" }));
    const state = open(doc).update({ changes: at, userEvent: "input.replace.all" }).state;
    expect(text(state)).toBe("---\ntitle: cat\n---\ndog and dog");
  });

  it("refuses an edit by hand in the middle of the block", () => {
    expect(text(note().update({ changes: { from: 0, insert: "x" }, userEvent: "input.type" }).state)).toBe(YAML + BODY);
    expect(text(note().update({ changes: { from: 6, insert: "x" }, userEvent: "input.drop" }).state)).toBe(YAML + BODY);
  });

  it("lets the app change the block, and keeps the cursor where it was in the text", () => {
    const at = YAML.length + 3;
    const placed = note().update({ selection: { anchor: at } }).state;
    const changed = placed.update({ changes: { from: 4, insert: "new: 1\n" } }).state;
    expect(text(changed)).toBe(`---\nnew: 1\n${YAML.slice(4)}${BODY}`);
    expect(changed.selection.main.head).toBe(at + 7);
    const undone = run(changed, undo);
    expect(text(undone)).toBe(YAML + BODY);
    expect(undone.selection.main.head).toBeGreaterThanOrEqual(YAML.length);
    expect(text(run(undone, redo))).toBe(text(changed));
  });

  it("moves the cursor below a block the app adds, and lets go when it is taken out", () => {
    const plain = open(BODY);
    const added = plain.update({ changes: { from: 0, insert: YAML } }).state;
    expect(added.selection.main.head).toBe(YAML.length);
    expect(text(type(added, "x"))).toBe(`${YAML}x${BODY}`);
    const removed = added.update({ changes: { from: 0, to: YAML.length } }).state;
    expect(hiddenUpTo(removed)).toBe(0);
    expect(text(type(removed, "x"))).toBe(`x${BODY}`);
  });

  it("starts below the block when another note is loaded", () => {
    const other = open("Plain text").update({ changes: { from: 0, to: 10, insert: YAML + BODY } }).state;
    expect(other.selection.main.head).toBeGreaterThanOrEqual(YAML.length);
    expect(text(type(other, "x")).startsWith(YAML)).toBe(true);
  });

  it("keeps several cursors out of it", () => {
    const state = note().update({ selection: { anchor: 0, head: YAML.length + 2 } }).state;
    expect([state.selection.main.from, state.selection.main.to]).toEqual([YAML.length, YAML.length + 2]);
  });

  it("shows the block again when its YAML stops being readable", () => {
    const broken = note().update({ changes: { from: 4, insert: "a: [\n" } }).state;
    expect(hiddenUpTo(broken)).toBe(0);
    expect(text(broken.update({ changes: { from: 4, to: 9 }, userEvent: "delete.selection" }).state)).toBe(YAML + BODY);
  });
});
