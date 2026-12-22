/**
 * Live mode without the YAML at the top of a note (issue 122).
 *
 * The properties are shown as values above the note, so their text is taken
 * off the page: one block decoration covers it, from the first `---` through
 * the last. Text that cannot be seen must not be changed by typing either.
 * The cursor and the selection are kept below it, and an edit made with the
 * keyboard or the mouse that reaches into it leaves it as it is. Edits the
 * app makes (the properties editor, the modified date) and undo go through.
 *
 * The block stays on the page, folded as before, when hiding it would leave
 * no way to get at it: when its YAML cannot be read, when it holds no
 * properties, and when no line follows it for the cursor to be on.
 */
import { EditorSelection, EditorState, StateField, type Extension, type Text, type Transaction } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import { hasInvalidProperties, readProperties } from "./properties";

/** The number of the line that closes the properties block a note starts with, or null when it has none. */
export function propertiesEndLine(doc: Text): number | null {
  if (doc.lines < 2 || doc.line(1).text !== "---") return null;
  for (let n = 2; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    if (text === "---" || text === "...") return n;
  }
  return null;
}

interface Block {
  /** The block with its closing line, as written: the same text needs no second look. */
  text: string;
  hidden: boolean;
  /** Where the note's own text starts. */
  body: number;
}

function blockOf(doc: Text, before: Block | null): Block | null {
  const end = propertiesEndLine(doc);
  if (end === null || end === doc.lines) return null;
  const body = doc.line(end + 1).from;
  const text = doc.sliceString(0, body);
  if (before?.text === text) return before;
  return { text, body, hidden: !hasInvalidProperties(text) && readProperties(text).length > 0 };
}

const block = StateField.define<Block | null>({
  create: (state) => blockOf(state.doc, null),
  update: (value, tr) => (tr.docChanged ? blockOf(tr.state.doc, value) : value),
  provide: (field) =>
    EditorView.decorations.from(field, (value) =>
      value?.hidden ? Decoration.set(Decoration.replace({ block: true }).range(0, value.body - 1)) : Decoration.none
    ),
});

/** Where the note's own text starts when its properties are hidden, and 0 when nothing is. */
export function hiddenUpTo(state: EditorState): number {
  const value = state.field(block, false);
  return value?.hidden ? value.body : 0;
}

/** Whether a change comes from typing, pasting, deleting, dragging or moving lines, and not from the app or undo. */
function isByHand(tr: Transaction): boolean {
  return tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.isUserEvent("move");
}

const keepAsWritten = EditorState.changeFilter.of((tr) => {
  const body = hiddenUpTo(tr.startState);
  if (body === 0 || !isByHand(tr)) return true;
  let reaches = false;
  let whole = false;
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    if (from >= body) return;
    reaches = true;
    // Text put in there, or in place of a stretch that starts there, has no
    // place left to go. A line moved up over the block is two changes that
    // only make sense together.
    if (inserted.length > 0 && (to === from || to > body)) whole = true;
  });
  if (!reaches) return true;
  return whole || tr.isUserEvent("move") ? false : [0, body];
});

const keepSelectionBelow = EditorState.transactionFilter.of((tr) => {
  if (!tr.selection && !tr.docChanged) return tr;
  const before = tr.startState.field(block, false) ?? null;
  const after = tr.docChanged ? blockOf(tr.newDoc, before) : before;
  if (!after?.hidden) return tr;
  const { body } = after;
  const selection = tr.newSelection;
  if (selection.ranges.every((range) => range.from >= body)) return tr;
  const ranges = selection.ranges.map((range) =>
    range.from >= body ? range : EditorSelection.range(Math.max(range.anchor, body), Math.max(range.head, body))
  );
  return [tr, { selection: EditorSelection.create(ranges, selection.mainIndex), sequential: true }];
});

/** The state of a note that was just opened, with the cursor at the start of its own text. */
export function startBelowProperties(state: EditorState): EditorState {
  const body = hiddenUpTo(state);
  return body > 0 ? state.update({ selection: { anchor: body } }).state : state;
}

/** Hides the properties block of the notes shown in this editor. */
export function hiddenProperties(): Extension {
  return [block, keepAsWritten, keepSelectionBelow];
}
