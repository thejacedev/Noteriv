import { describe, expect, it } from "vitest";
import { Compartment, EditorState, type TransactionSpec } from "@codemirror/state";
import { history, undo, undoDepth } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { changeBetween, replaceDocument } from "../replace-document";
import { withModifiedProperty } from "../date-properties";
import { Transaction } from "@codemirror/state";

/** Just enough of an EditorView for state-only commands: a state and a dispatch. */
function fakeView(doc: string, historyConfig: Compartment) {
  const view = {
    state: EditorState.create({ doc, extensions: [historyConfig.of(history())] }),
    dispatch(...specs: TransactionSpec[]) {
      view.state = view.state.update(...specs).state;
    },
  };
  return view as unknown as EditorView;
}

describe("replaceDocument", () => {
  it("swaps the text in without making the swap undoable", () => {
    const historyConfig = new Compartment();
    const view = fakeView("# Note A\n\nText of note A.", historyConfig);

    // The user switches to another note: its text replaces the editor's.
    replaceDocument(view, historyConfig, "# Note B\n\nText of note B.");
    expect(view.state.doc.toString()).toBe("# Note B\n\nText of note B.");
    expect(undoDepth(view.state)).toBe(0);

    // Undo must leave note B alone rather than bring note A's text back.
    undo(view);
    expect(view.state.doc.toString()).toBe("# Note B\n\nText of note B.");
  });

  it("drops undo steps that belong to the previous text", () => {
    const historyConfig = new Compartment();
    const view = fakeView("first", historyConfig);
    view.dispatch({ changes: { from: 5, insert: " edit" }, userEvent: "input.type" });
    expect(undoDepth(view.state)).toBe(1);

    replaceDocument(view, historyConfig, "second");
    expect(undoDepth(view.state)).toBe(0);
    undo(view);
    expect(view.state.doc.toString()).toBe("second");
  });

  it("starts another note at its top, and keeps a cursor at the end of the same one there", () => {
    const historyConfig = new Compartment();
    const atEnd = () => {
      const view = fakeView("first", historyConfig);
      view.dispatch({ selection: { anchor: 5 } });
      return view;
    };
    const another = atEnd();
    replaceDocument(another, historyConfig, "second note", true);
    expect(another.state.selection.main.head).toBe(0);
    const same = atEnd();
    replaceDocument(same, historyConfig, "first, changed on disk");
    expect(same.state.selection.main.head).toBe(22);
  });

  it("still lets edits made afterwards be undone", () => {
    const historyConfig = new Compartment();
    const view = fakeView("first", historyConfig);
    replaceDocument(view, historyConfig, "second");

    view.dispatch({ changes: { from: 6, insert: " edit" }, userEvent: "input.type" });
    expect(view.state.doc.toString()).toBe("second edit");
    undo(view);
    expect(view.state.doc.toString()).toBe("second");
  });
});

describe("changeBetween", () => {
  it("is the part that differs", () => {
    expect(changeBetween("abcXdef", "abcYYdef")).toEqual({ from: 3, to: 4, insert: "YY" });
    expect(changeBetween("abc", "abc")).toBeNull();
    expect(changeBetween("", "new")).toEqual({ from: 0, to: 0, insert: "new" });
  });

  it("puts a modified date in without touching the cursor or what undo undoes", () => {
    const note = "---\nmodified: 2026-12-15T22:10\n---\nHello\n";
    let state = EditorState.create({ doc: note, extensions: [history()], selection: { anchor: note.length - 1 } });
    // Typing at the end of "Hello".
    state = state.update({ changes: { from: note.length - 1, insert: " world" }, selection: { anchor: note.length + 5 } }).state;
    const typed = state.doc.toString();
    const cursor = state.selection.main.head;
    // A save sets the date, as the app does it.
    const stamped = withModifiedProperty(typed, new Date(2026, 11, 16, 9, 5), "modified");
    const change = changeBetween(typed, stamped)!;
    expect(change.insert).toBe("6T09:05");
    state = state.update({ changes: change, annotations: Transaction.addToHistory.of(false) }).state;
    expect(state.doc.toString()).toBe(stamped);
    expect(state.selection.main.head).toBe(cursor);
    // Undo takes the typing away and keeps the date.
    const view = { state, dispatch: (tr: Transaction) => { view.state = tr.state; } };
    undo(view as unknown as EditorView);
    expect(view.state.doc.toString()).toBe("---\nmodified: 2026-12-16T09:05\n---\nHello\n");
    expect(undoDepth(view.state)).toBe(0);
  });
});
