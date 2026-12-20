/**
 * What is selected in View mode (issue 108).
 *
 * View mode draws parts of a note in place of their Markdown: bold text, a
 * link, a code block. The editor sees such a part as one piece, and some of
 * them (a code block, a callout's title) it leaves to the page altogether. So
 * its own selection is not always what is highlighted on screen. Copy takes
 * what is highlighted: the Markdown of whole parts, and the words themselves
 * when they were picked out inside one part.
 *
 * View mode takes the focus so that its selection can be shown, and is not
 * read-only in the editor's sense, since ticking a task there changes the
 * note. The editor would therefore also cut, paste and drop text in it, which
 * `readingSelectionExtension` keeps it from doing.
 */
import { EditorState, RangeSet, RangeValue, type Extension, type Range, type Text } from "@codemirror/state";
import { EditorView, ViewPlugin, type DecorationSet } from "@codemirror/view";
import { selectedText } from "./editor-clipboard";

class Drawn extends RangeValue {}
const drawn = new Drawn();

/**
 * The stretches of the note that are drawn as one piece each. A code or HTML
 * block is drawn on its first line and hides the lines after it
 * (`md-codeblock-hidden`, `md-html-hidden`), which belong to the same piece.
 */
export function drawnParts(sets: readonly DecorationSet[], doc: Text): RangeSet<RangeValue> {
  const parts: { from: number; to: number }[] = [];
  for (const set of sets) {
    let last: { from: number; to: number } | null = null;
    for (const cursor = set.iter(); cursor.value; cursor.next()) {
      const { from, to, value } = cursor;
      if (to > from) {
        // A mark only styles the text; what stands in for text is a point.
        if (value.point) parts.push((last = { from, to }));
      } else if (last && /-hidden\b/.test(value.spec.class ?? "")) {
        const line = doc.lineAt(from);
        if (line.from === last.to + 1) last.to = line.to;
      }
    }
  }
  const ranges: Range<RangeValue>[] = parts.map(({ from, to }) => drawn.range(from, to));
  return RangeSet.of(ranges, true);
}

/** The drawn part `node` is in, or null when it is in the note's plain text. */
function partAround(view: EditorView, node: Node | null): HTMLElement | null {
  let found: HTMLElement | null = null;
  for (let at = node; at && at !== view.contentDOM; at = at.parentNode) {
    if (!at.parentNode) return null;
    if (at instanceof HTMLElement && at.contentEditable === "false") found = at;
  }
  return found;
}

const squeeze = (text: string | null) => (text ?? "").replace(/\s+/g, "");

export interface ReadingSelection {
  text: string;
  /** Words picked out inside one drawn part, which the page itself highlights. */
  inPart: boolean;
}

/** The text Copy puts on the clipboard in View mode; empty with nothing selected. */
export function readingSelection(view: EditorView): ReadingSelection {
  const text = selectedText(view.state);
  const page = view.contentDOM.ownerDocument.getSelection();
  if (!page || page.isCollapsed) return { text, inPart: false };
  const part = partAround(view, page.anchorNode);
  if (!part || part !== partAround(view, page.focusNode)) return { text, inPart: false };
  // The whole part is highlighted when the editor selected it too.
  const at = view.posAtDOM(part);
  const selectedWhole = view.state.selection.ranges.some((range) => !range.empty && range.from <= at && range.to > at);
  const words = page.toString();
  if (selectedWhole && squeeze(words) === squeeze(part.textContent)) return { text, inPart: false };
  return { text: words, inPart: true };
}

/**
 * Refuses what a user does to the text itself: typing, pasting, cutting,
 * deleting, dragging. A ticked task, a resized picture and the note's new text
 * after a sync carry no such event, and go through.
 */
export const noTextEdits: Extension = EditorState.changeFilter.of(
  (tr) => !(tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.isUserEvent("move")),
);

/**
 * For View mode: a click selects a drawn part as a whole, Ctrl+C copies as the
 * menu does, and the text cannot be edited.
 */
export function readingSelectionExtension(): Extension {
  return [
    noTextEdits,
    EditorView.atomicRanges.of((view) => {
      const sets = view.state.facet(EditorView.decorations).map((set) => (typeof set === "function" ? set(view) : set));
      return drawnParts(sets, view.state.doc);
    }),
    // The browser sends the copy to where the selection starts. When that is
    // a drawn part, the editor does not answer and the page would be copied
    // as it looks, so this listens before either of them. Ctrl+X copies too:
    // there is nothing to cut here.
    ViewPlugin.define((view) => {
      const onCopy = (event: ClipboardEvent) => {
        if (event.target instanceof Element && event.target.closest("input, textarea")) return;
        const page = view.contentDOM.ownerDocument.getSelection();
        if (!event.clipboardData || !page) return;
        if (!view.contentDOM.contains(page.anchorNode) || !view.contentDOM.contains(page.focusNode)) return;
        const { text, inPart } = readingSelection(view);
        // Words inside a part are the browser's to copy. With nothing selected
        // the editor would copy the line of a cursor that is not shown here.
        event.stopPropagation();
        if (!text || inPart) return;
        event.clipboardData.setData("text/plain", text);
        event.preventDefault();
      };
      view.dom.addEventListener("copy", onCopy, true);
      view.dom.addEventListener("cut", onCopy, true);
      return {
        destroy: () => {
          view.dom.removeEventListener("copy", onCopy, true);
          view.dom.removeEventListener("cut", onCopy, true);
        },
      };
    }),
  ];
}
