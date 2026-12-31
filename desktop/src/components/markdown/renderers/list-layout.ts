import { Decoration } from "@codemirror/view";
import type { RangeSetBuilder } from "@codemirror/state";
import { parseListLine, type ListLine } from "@/lib/list-line";

/**
 * How a list line is laid out, whether it is drawn or shown as written.
 *
 * Three things have to hold together: an item is indented by how far it is
 * indented in the text, a line that wraps continues under the item's text
 * and not at the margin, and the line keeps its place when the cursor enters
 * it. All three need widths that are known without measuring, so the indent
 * and the marker each get a fixed width: every character of the indent is
 * drawn as a box of its own, and the line hangs back by the width of the
 * indent plus the marker.
 */

/** The editor's own font size. A list item that is a heading has a larger one, and its indent must not grow with it. */
const FONT = "var(--editor-font-size, 15px)";

/**
 * The width of one column of indent, in editor font sizes. Two columns are as
 * wide as a bullet, so an item indented by two spaces starts under the text
 * of the item above, and one indented by a tab or four spaces twice as far in.
 */
const COLUMN = 0.55;

/** Past this many columns the indent stops growing, so a line of stray whitespace stays on screen. */
const MAX_COLUMNS = 32;

/** The width of the marker, as the stylesheet draws it (see `theme.ts`). */
export function markerWidth(item: ListLine): string {
  if (item.kind === "task") return "max(1.6em, 23px)";
  if (item.kind === "ordered") return `(${item.marker.length - 1}ch + 0.8em)`;
  return "1.1em";
}

function columnWidth(item: ListLine): number {
  return item.columns > MAX_COLUMNS ? (COLUMN * MAX_COLUMNS) / item.columns : COLUMN;
}

const size = (n: number) => String(Math.round(n * 1000) / 1000);

/** The style that makes a list line hang: its wrapped lines start where its text starts. */
export function listLineStyle(item: ListLine): string {
  const indent = size(item.columns * columnWidth(item));
  const marker = markerWidth(item);
  return (
    `padding-inline-start:calc(6px + ${FONT} * ${indent} + ${marker});` +
    `text-indent:calc(0px - ${FONT} * ${indent} - ${marker})`
  );
}

const indentMarks = new Map<string, Decoration>();

/** A box of a fixed width around one character of indent. */
function indentMark(width: number): Decoration {
  const key = size(width);
  let mark = indentMarks.get(key);
  if (!mark) {
    mark = Decoration.mark({ class: "md-li-indent", attributes: { style: `width:calc(${FONT} * ${key})` } });
    indentMarks.set(key, mark);
  }
  return mark;
}

/**
 * Adds what every list line gets: the hanging indent on the line, and a box
 * around each character of its indent. Returns where the marker starts.
 */
export function addListFrame(
  builder: RangeSetBuilder<Decoration>,
  lineFrom: number,
  item: ListLine,
  extraClass = ""
): number {
  builder.add(
    lineFrom,
    lineFrom,
    Decoration.line({
      class: extraClass ? `md-list-item ${extraClass}` : "md-list-item",
      attributes: { style: listLineStyle(item) },
    })
  );
  const unit = columnWidth(item);
  for (let i = 0; i < item.indentLength; i++) {
    builder.add(lineFrom + i, lineFrom + i + 1, indentMark(item.indentColumns[i] * unit));
  }
  return lineFrom + item.indentLength;
}

/**
 * Hides the `#`s of an item that is a heading (`- ## Title`). The line has
 * the heading's class, which is what makes its text a heading.
 */
export function hideItemHeadingMarker(builder: RangeSetBuilder<Decoration>, lineFrom: number, item: ListLine) {
  if (!item.heading) return;
  builder.add(lineFrom + item.contentOffset, lineFrom + item.heading.textOffset, Decoration.replace({}));
}

/** The class a list line gets when its item is a heading. */
export function itemHeadingClass(item: ListLine): string {
  return item.heading ? `md-h${item.heading.level}` : "";
}

/**
 * A list line the cursor is on is shown as written, but keeps its indent and
 * its hanging wrap, so that it does not jump sideways when it is clicked.
 */
export function addRawListLine(
  builder: RangeSetBuilder<Decoration>,
  lineFrom: number,
  text: string,
  tabSize: number
): boolean {
  const item = parseListLine(text, tabSize);
  if (!item) return false;
  addListFrame(builder, lineFrom, item, "md-list-raw");
  return true;
}
