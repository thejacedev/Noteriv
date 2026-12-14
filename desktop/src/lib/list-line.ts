/**
 * One line of a list, taken apart: how far it is indented, its marker, and
 * where its text starts.
 *
 * The editor draws a list line by line, so everything it needs has to come
 * from the line's own text. The indent is counted in columns, with a tab
 * reaching the next tab stop, so that a list indented with tabs, with two
 * spaces or with four all come out nested.
 */

export type ListKind = "bullet" | "ordered" | "task";

export interface ListLine {
  kind: ListKind;
  /** How many characters of whitespace the line starts with. */
  indentLength: number;
  /** For each of those characters, the columns it spans: 1 for a space, up to the next tab stop for a tab. */
  indentColumns: number[];
  /** The columns the whole indent spans. */
  columns: number;
  /** The marker as written: `-`, `*`, `+` or a number with its dot. */
  marker: string;
  /** For a task, where its `[` is in the line and whether it is ticked. */
  task: { bracket: number; checked: boolean } | null;
  /** Where the marker ends: after the whitespace behind it, and behind the `[ ]` of a task. */
  contentOffset: number;
  /** A heading written as the item's text (`- ## Title`): its level, and where its text starts in the line. */
  heading: { level: number; textOffset: number } | null;
  /** Where the text to draw starts in the line: after the marker, and after the `#`s of a heading. */
  textOffset: number;
  /** The text from `textOffset` on. */
  text: string;
}

const LIST_LINE = /^(\s*)(?:([-*+])|(\d+)\.)(\s+)(.*)$/;
const TASK_BOX = /^\[([ xX])\](\s+)/;
const ITEM_HEADING = /^(#{1,6})(\s+)\S/;

/** The columns each character of an indent spans, counted from the start of the line. */
export function indentColumns(indent: string, tabSize: number): number[] {
  const size = tabSize > 0 ? Math.floor(tabSize) : 4;
  const columns: number[] = [];
  let column = 0;
  for (const ch of indent) {
    const width = ch === "\t" ? size - (column % size) : 1;
    columns.push(width);
    column += width;
  }
  return columns;
}

/** Reads a line as a list item, or returns null when it is not one. */
export function parseListLine(line: string, tabSize = 4): ListLine | null {
  const match = line.match(LIST_LINE);
  if (!match) return null;

  const indent = match[1];
  const bullet = match[2];
  const marker = bullet ?? `${match[3]}.`;
  const afterMarker = indent.length + marker.length + match[4].length;
  let rest = match[5];
  let contentOffset = afterMarker;
  let kind: ListKind = bullet ? "bullet" : "ordered";
  let task: ListLine["task"] = null;

  // A task is a bullet whose text starts with a box. A box with nothing
  // behind it is left as text, as it is while it is being typed.
  if (bullet) {
    const box = rest.match(TASK_BOX);
    if (box) {
      kind = "task";
      task = { bracket: afterMarker, checked: box[1] !== " " };
      contentOffset = afterMarker + box[0].length;
      rest = rest.slice(box[0].length);
    }
  }

  let heading: ListLine["heading"] = null;
  let textOffset = contentOffset;
  const hashes = rest.match(ITEM_HEADING);
  if (hashes) {
    textOffset = contentOffset + hashes[1].length + hashes[2].length;
    heading = { level: hashes[1].length, textOffset };
    rest = rest.slice(hashes[1].length + hashes[2].length);
  }

  const columns = indentColumns(indent, tabSize);
  return {
    kind,
    indentLength: indent.length,
    indentColumns: columns,
    columns: columns.reduce((sum, width) => sum + width, 0),
    marker,
    task,
    contentOffset,
    heading,
    textOffset,
    text: rest,
  };
}
