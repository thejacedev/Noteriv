import { EditorView, ViewPlugin, closeHoverTooltips, hoverTooltip, tooltips } from "@codemirror/view";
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

/** How far the pointer may stray from a reference or its popover, on the way from one to the other. */
const NEAR = 6;

function isNear(rect: DOMRect, x: number, y: number): boolean {
  return x >= rect.left - NEAR && x <= rect.right + NEAR && y >= rect.top - NEAR && y <= rect.bottom + NEAR;
}

/**
 * A reference in a table, in a highlight or in bold text is drawn as part of
 * a larger piece, and the editor knows only where that piece is. There the
 * reference is found where it is on the page: this keeps where the pointer
 * is, and closes the popover of such a reference when the pointer leaves it,
 * since to the editor the pointer is still on the same piece.
 */
const drawnReferences = ViewPlugin.fromClass(
  class {
    x = 0;
    y = 0;
    /** The drawn reference whose popover is open, and the popover. */
    open: { ref: Element; dom: HTMLElement } | null = null;

    constructor(readonly view: EditorView) {}

    /** The drawn reference under the pointer. */
    under(): Element | null {
      const ref = this.view.root.elementFromPoint(this.x, this.y)?.closest(".md-footnote-ref") ?? null;
      return ref && this.view.contentDOM.contains(ref) ? ref : null;
    }

    moved(event: MouseEvent) {
      this.x = event.clientX;
      this.y = event.clientY;
      if (!this.open) return;
      const { ref, dom } = this.open;
      const box = dom.closest(".cm-tooltip") ?? dom;
      if (isNear(ref.getBoundingClientRect(), this.x, this.y) || isNear(box.getBoundingClientRect(), this.x, this.y)) return;
      this.open = null;
      this.view.dispatch({ effects: closeHoverTooltips });
    }
  },
  {
    eventObservers: {
      mousemove(event) {
        this.moved(event);
      },
    },
  }
);

function drawnReferencePopover(view: EditorView, pos: number) {
  const drawn = view.plugin(drawnReferences);
  const ref = drawn?.under();
  const id = ref?.textContent;
  if (!drawn || !ref || !id) return null;
  let place = ref.getBoundingClientRect();
  return {
    pos,
    // To the end of its line, so that the editor leaves the closing to `moved`.
    end: view.state.doc.lineAt(pos).to,
    create: () => {
      const dom = popover(view, id);
      const open = { ref, dom };
      drawn.open = open;
      return {
        dom,
        // Beside the reference, not at the start of the piece it is in.
        getCoords: () => {
          if (ref.isConnected) place = ref.getBoundingClientRect();
          return place;
        },
        destroy: () => {
          if (drawn.open === open) drawn.open = null;
        },
      };
    },
  };
}

/**
 * Shows a footnote's text beside its reference while the pointer rests on
 * `[^1]`, in Live and in View, so that reading it does not mean going to
 * the end of the note and back. The pointer can move into the popover: a
 * link in it opens like any other, and a long footnote scrolls.
 */
export const footnotePopover = [
  drawnReferences,
  hoverTooltip(
    (view, pos, side) => {
      const ref = footnoteRefAt(view.state, pos, side);
      if (!ref) return drawnReferencePopover(view, pos);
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
