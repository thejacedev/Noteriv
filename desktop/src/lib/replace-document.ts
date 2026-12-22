import { Compartment, Transaction } from "@codemirror/state";
import { history } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";

/**
 * Replace the editor's whole text with text that came from outside it: another
 * tab was selected, or the file changed on disk.
 *
 * This must not be undoable. It used to be an ordinary edit, so pressing undo
 * right after switching notes put the previous note's text into the current
 * one, and autosave then wrote that over the file. The undo history is reset
 * as well, because it belongs to the text that was replaced.
 *
 * `anotherNote` puts the cursor at the start, where a note opens. Without it
 * a cursor that was at the end of the last note lands at the end of this one,
 * out of sight, and the outline marks the last heading.
 */
export function replaceDocument(view: EditorView, historyConfig: Compartment, text: string, anotherNote = false) {
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: text },
    selection: anotherNote ? { anchor: 0 } : undefined,
    annotations: Transaction.addToHistory.of(false),
  });
  view.dispatch({ effects: historyConfig.reconfigure([]) });
  view.dispatch({ effects: historyConfig.reconfigure(history()) });
}

/**
 * The smallest change that turns `current` into `next`: the part between
 * what they start and end with alike. Null when they are the same.
 */
export function changeBetween(current: string, next: string): { from: number; to: number; insert: string } | null {
  let start = 0;
  const max = Math.min(current.length, next.length);
  while (start < max && current[start] === next[start]) start++;
  let endA = current.length;
  let endB = next.length;
  while (endA > start && endB > start && current[endA - 1] === next[endB - 1]) {
    endA--;
    endB--;
  }
  if (start === endA && start === endB) return null;
  return { from: start, to: endA, insert: next.slice(start, endB) };
}
