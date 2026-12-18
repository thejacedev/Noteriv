/**
 * Nested checkboxes that follow each other (issue 83).
 *
 * Two settings, both off unless turned on:
 *  - "parents": a task is ticked when every task under it is ticked, and
 *    unticked again when one of them is unticked.
 *  - "children": ticking or unticking a task by hand does the same to every
 *    task under it.
 *
 * Only a box changed by hand starts this: a click on a box in Live or View,
 * or typing in place of the mark between the brackets. Opening a note, an
 * outside change and undo change nothing. The boxes that follow are changed
 * in the same step as the one clicked, so one undo takes them all back.
 *
 * "Under" goes by indent, the way the editor draws nested lists. A plain
 * bullet between two tasks does not stop them belonging together, and a box
 * the editor does not draw (`[-]`, or a numbered `1. [ ]`) is not counted.
 */

import { Annotation, EditorState, Transaction, type Extension } from "@codemirror/state";
import { parseListLine } from "./list-line";

export interface CheckboxSyncOptions {
  /** Tick a task when all the tasks under it are ticked, and untick it when one is not. */
  parents: boolean;
  /** Ticking or unticking a task does the same to every task under it. */
  children: boolean;
}

type Row =
  | { kind: "item"; columns: number; task: boolean; checked: boolean; bracket: number }
  | { kind: "skip" }
  | { kind: "break" };

const FENCE = /^(\s*)(`{3,}|~{3,})/;

function indentWidth(text: string, tabSize: number): number {
  let column = 0;
  for (const ch of text) {
    if (ch === " ") column += 1;
    else if (ch === "\t") column += tabSize - (column % tabSize);
    else break;
  }
  return column;
}

/** What each line is to a list: an item, something inside one, or the end of one. */
function readRows(lines: string[], tabSize: number): Row[] {
  const rows: Row[] = [];
  let fence: { char: string; length: number; indented: boolean } | null = null;
  let frontmatter = lines.length > 0 && lines[0].trim() === "---";

  lines.forEach((text, i) => {
    if (frontmatter) {
      rows.push({ kind: "break" });
      if (i > 0 && (text.trim() === "---" || text.trim() === "...")) frontmatter = false;
      return;
    }
    const fenceMatch = text.match(FENCE);
    if (fence) {
      if (fenceMatch && fenceMatch[2][0] === fence.char && fenceMatch[2].length >= fence.length) {
        rows.push(fence.indented ? { kind: "skip" } : { kind: "break" });
        fence = null;
      } else {
        rows.push(fence.indented ? { kind: "skip" } : { kind: "break" });
      }
      return;
    }
    if (fenceMatch) {
      const indented = fenceMatch[1].length > 0;
      fence = { char: fenceMatch[2][0], length: fenceMatch[2].length, indented };
      rows.push(indented ? { kind: "skip" } : { kind: "break" });
      return;
    }
    if (!text.trim()) {
      rows.push({ kind: "skip" });
      return;
    }
    const item = parseListLine(text, tabSize);
    if (item) {
      rows.push({
        kind: "item",
        columns: item.columns,
        task: item.kind === "task",
        checked: !!item.task?.checked,
        bracket: item.task?.bracket ?? -1,
      });
      return;
    }
    // Text inside an item is indented; text at the margin ends the list.
    rows.push(indentWidth(text, tabSize) > 0 ? { kind: "skip" } : { kind: "break" });
  });
  return rows;
}

/** The item a row is nested in, or -1. */
function parentOf(rows: Row[], index: number): number {
  const row = rows[index];
  if (row.kind !== "item") return -1;
  for (let i = index - 1; i >= 0; i--) {
    const other = rows[i];
    if (other.kind === "break") return -1;
    if (other.kind === "item" && other.columns < row.columns) return i;
  }
  return -1;
}

/** Every item nested under a row, however deep. */
function descendantsOf(rows: Row[], index: number): number[] {
  const row = rows[index];
  if (row.kind !== "item") return [];
  const out: number[] = [];
  for (let i = index + 1; i < rows.length; i++) {
    const other = rows[i];
    if (other.kind === "break") break;
    if (other.kind !== "item") continue;
    if (other.columns <= row.columns) break;
    out.push(i);
  }
  return out;
}

const isTask = (rows: Row[], i: number) => {
  const row = rows[i];
  return row.kind === "item" && row.task;
};

/** The nearest task a row is nested in, past any plain bullets, or -1. */
function taskAbove(rows: Row[], index: number): number {
  let p = parentOf(rows, index);
  while (p >= 0 && !isTask(rows, p)) p = parentOf(rows, p);
  return p;
}

/**
 * The boxes that change because the box on line `changed` was just ticked or
 * unticked by hand: line index to its new state. Lines that keep their state
 * are left out, and so is `changed` itself.
 */
export function checkboxSyncEdits(
  lines: string[],
  changed: number,
  options: CheckboxSyncOptions,
  tabSize = 4,
): Map<number, boolean> {
  const edits = new Map<number, boolean>();
  if (!options.parents && !options.children) return edits;
  const rows = readRows(lines, tabSize);
  const start = rows[changed];
  if (!start || start.kind !== "item" || !start.task) return edits;

  const state = (i: number) => {
    if (edits.has(i)) return edits.get(i)!;
    const row = rows[i];
    return row.kind === "item" && row.checked;
  };
  const set = (i: number, checked: boolean) => {
    const row = rows[i];
    if (row.kind !== "item") return;
    if (row.checked === checked) edits.delete(i);
    else edits.set(i, checked);
  };

  if (options.children) {
    for (const d of descendantsOf(rows, changed)) {
      if (isTask(rows, d)) set(d, start.checked);
    }
  }

  if (options.parents) {
    let child = changed;
    let parent = taskAbove(rows, child);
    while (parent >= 0) {
      // The tasks that count for a parent: those under it with no other task between.
      const counted = descendantsOf(rows, parent).filter((d) => isTask(rows, d) && taskAbove(rows, d) === parent);
      set(parent, counted.every(state));
      child = parent;
      parent = taskAbove(rows, child);
    }
  }

  edits.delete(changed);
  return edits;
}

/** Where on a line its box's mark is, for the edits above. */
export function checkboxMarkOffset(line: string, tabSize = 4): number {
  const item = parseListLine(line, tabSize);
  return item?.task ? item.task.bracket + 1 : -1;
}

// The settings, where every editor in the window can read them.
let current: CheckboxSyncOptions = { parents: false, children: false };

export function setCheckboxSync(options: CheckboxSyncOptions) {
  current = { parents: !!options.parents, children: !!options.children };
}

export function currentCheckboxSync(): CheckboxSyncOptions {
  return current;
}

/** Marks the transaction of a click on a box. */
export const checkboxClick = Annotation.define<boolean>();

/**
 * The line whose box a transaction ticked or unticked by hand, as a 0-based
 * line number, or -1. Only a change inside one line that leaves it a task
 * counts, so typing a new task, pasting and outside changes do not.
 */
export function toggledLine(tr: Transaction): number {
  if (!tr.docChanged) return -1;
  const byClick = tr.annotation(checkboxClick) === true;
  if (!byClick && !tr.isUserEvent("input.type") && !tr.isUserEvent("delete")) return -1;
  const before = tr.startState.doc;
  const after = tr.newDoc;
  if (before.lines !== after.lines) return -1;

  let lineNumber = -1;
  let ok = true;
  tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    const a = before.lineAt(fromA);
    const b = after.lineAt(fromB);
    if (toA > a.to || toB > b.to || a.number !== b.number) ok = false;
    else if (lineNumber === -1) lineNumber = a.number;
    else if (lineNumber !== a.number) ok = false;
  });
  if (!ok || lineNumber < 0) return -1;

  const tabSize = tr.startState.tabSize;
  const was = parseListLine(before.line(lineNumber).text, tabSize);
  const now = parseListLine(after.line(lineNumber).text, tabSize);
  if (!was?.task || !now?.task || was.task.checked === now.task.checked) return -1;
  return lineNumber - 1;
}

/** Goes into an editor's setup: boxes follow each other as the settings say. */
export function checkboxSync(): Extension {
  return EditorState.transactionFilter.of((tr) => {
    const options = current;
    if (!options.parents && !options.children) return tr;
    const index = toggledLine(tr);
    if (index < 0) return tr;

    const doc = tr.newDoc;
    const tabSize = tr.startState.tabSize;
    const lines = doc.toString().split("\n");
    const edits = checkboxSyncEdits(lines, index, options, tabSize);
    if (edits.size === 0) return tr;

    const changes = [...edits].map(([i, checked]) => {
      const line = doc.line(i + 1);
      const at = line.from + checkboxMarkOffset(line.text, tabSize);
      return { from: at, to: at + 1, insert: checked ? "x" : " " };
    });
    return [tr, { changes, sequential: true }];
  });
}
