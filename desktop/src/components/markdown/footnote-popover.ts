import { hoverTooltip, tooltips, type EditorView } from "@codemirror/view";
import type { EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { footnoteText } from "@/lib/footnotes";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { notePathFacet } from "@/lib/note-path";
import { footnoteRefPattern } from "./renderers/footnotes";
import { inlineHtml } from "./line-decorations";

/** Where code is: a `[^1]` in it is an example, not a reference. */
const CODE_NODES = new Set(["FencedCode", "CodeBlock", "InlineCode", "CodeText"]);

function inCode(state: EditorState, pos: number): boolean {
  for (let node: { name: string; parent: unknown } | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent as typeof node) {
    if (CODE_NODES.has(node.name)) return true;
  }
  return false;
}

/**
 * The footnote reference at a place in the note, or null. `side` says which
 * side of the place the pointer is on: at the very start of a reference it
 * has to be to the right, at its very end to the left.
 */
export function footnoteRefAt(state: EditorState, pos: number, side: number): { from: number; to: number; id: string } | null {
  const line = state.doc.lineAt(pos);
  for (const match of line.text.matchAll(footnoteRefPattern())) {
    const from = line.from + match.index;
    const to = from + match[0].length;
    if (pos < from || pos > to) continue;
    if ((pos === from && side < 0) || (pos === to && side > 0)) continue;
    return inCode(state, from + 1) ? null : { from, to, id: match[1] };
  }
  return null;
}

/**
 * A footnote's text as HTML, each of its lines formatted the way a line of
 * the note is: null when the note has no line that defines the footnote, and
 * empty when that line has no text. It is note content and not sanitized
 * here: the popover does that where it puts it in the page.
 */
export function footnoteMarkup(content: string, id: string, notePath: string): string | null {
  const text = footnoteText(content, id);
  if (!text) return text;
  return text
    .split("\n")
    .map((line) => inlineHtml(line, { notePath }))
    .join("<br>");
}

function popover(view: EditorView, id: string): HTMLElement {
  const dom = document.createElement("div");
  dom.className = "md-footnote-popover";
  // A footnote in Persian, Arabic or Hebrew reads from the right, whichever
  // way the text around its reference runs.
  dom.dir = "auto";
  const markup = footnoteMarkup(view.state.doc.toString(), id, view.state.facet(notePathFacet));
  if (markup) {
    dom.innerHTML = sanitizeHtml(markup);
  } else {
    dom.classList.add("md-footnote-popover-empty");
    dom.textContent = markup === null
      ? `No text: this note has no line that starts with [^${id}]:`
      : "This footnote has no text.";
  }
  return dom;
}

/**
 * Shows a footnote's text beside its reference while the pointer rests on
 * `[^1]`, in Live and in View, so that reading it does not mean going to
 * the end of the note and back. The pointer can move into the popover: a
 * link in it opens like any other, and a long footnote scrolls.
 */
export const footnotePopover = [
  hoverTooltip(
    (view, pos, side) => {
      const ref = footnoteRefAt(view.state, pos, side);
      if (!ref) return null;
      return {
        pos: ref.from,
        end: ref.to,
        create: () => ({ dom: popover(view, ref.id) }),
      };
    },
    { hoverTime: 250, hideOnChange: true }
  ),
  // A popover near the edge of the window stops a little short of it.
  tooltips({
    tooltipSpace: () => ({ top: 8, left: 8, bottom: window.innerHeight - 8, right: window.innerWidth - 8 }),
  }),
];
