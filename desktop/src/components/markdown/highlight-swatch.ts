/**
 * In Live mode, a round swatch before the highlight the cursor is in, in that
 * highlight's color. A click on it opens the menu of colors (issue 87).
 */

import { StateEffect } from "@codemirror/state";
import { Decoration, ViewPlugin, WidgetType, type DecorationSet, type EditorView, type ViewUpdate } from "@codemirror/view";

import { highlightAt } from "@/lib/highlight-colors";
import { inCodeOrProperties } from "@/lib/tag-completion";
import { showHighlightPalette } from "./highlight-palette";

class SwatchWidget extends WidgetType {
  constructor(readonly colorId: string | null) {
    super();
  }
  eq(other: SwatchWidget) {
    return other.colorId === this.colorId;
  }
  toDOM(view: EditorView) {
    const swatch = document.createElement("span");
    swatch.className = "md-hl-swatch" + (this.colorId ? ` hl-${this.colorId}` : "");
    swatch.title = "Highlight color";
    swatch.setAttribute("role", "button");
    swatch.setAttribute("aria-label", "Highlight color");
    // The cursor stays where it is, in the highlight the color is for.
    swatch.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    swatch.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = swatch.getBoundingClientRect();
      showHighlightPalette(view, { left: rect.left, top: rect.bottom + 4, above: rect.top });
    });
    return swatch;
  }
  ignoreEvent() {
    return true;
  }
}

function swatchFor(view: EditorView): DecorationSet {
  if (view.state.readOnly) return Decoration.none;
  const sel = view.state.selection.main;
  const line = view.state.doc.lineAt(sel.head);
  if (sel.from < line.from || sel.to > line.to) return Decoration.none;
  const found = highlightAt(line.text, sel.head - line.from);
  if (!found) return Decoration.none;
  const from = line.from + found.from;
  if (inCodeOrProperties(view.state, from + 1)) return Decoration.none;
  return Decoration.set([
    Decoration.widget({ widget: new SwatchWidget(found.color?.id ?? null), side: -1 }).range(from),
  ]);
}

const moveSwatch = StateEffect.define<null>();

/** How long the swatch stays put after a click, longer than the gap in a double-click. */
const CLICK_SETTLE_MS = 500;

export const highlightSwatch = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    timer: ReturnType<typeof setTimeout> | null = null;
    constructor(view: EditorView) {
      this.decorations = swatchFor(view);
    }
    update(update: ViewUpdate) {
      const moved = update.transactions.some((tr) => tr.effects.some((e) => e.is(moveSwatch)));
      const byPointer = update.transactions.some((tr) => tr.isUserEvent("select.pointer"));
      if (update.selectionSet && byPointer && !update.docChanged && !moved) {
        // Moving the swatch now would push the words after it along, so the
        // second click of a double-click would land beside the word it was for.
        this.decorations = this.decorations.map(update.changes);
        if (this.timer) clearTimeout(this.timer);
        const view = update.view;
        this.timer = setTimeout(() => {
          this.timer = null;
          view.dispatch({ effects: moveSwatch.of(null) });
        }, CLICK_SETTLE_MS);
      } else if (update.docChanged || update.selectionSet || moved) {
        this.decorations = swatchFor(update.view);
      }
    }
    destroy() {
      if (this.timer) clearTimeout(this.timer);
    }
  },
  { decorations: (plugin) => plugin.decorations }
);
