/**
 * The line of the note the reader is at: the cursor's line while it is being
 * edited, and in View mode, which has no cursor, the first line on screen.
 *
 * Kept outside React's state: it changes with every arrow key, and only the
 * outline has to follow it. Drawing the whole window again each time would
 * make typing slow.
 */
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { Extension } from "@codemirror/state";

export interface LinePosition {
  /** Counted from 1. Null until an editor has said where it is. */
  get(): number | null;
  set(line: number): void;
  subscribe(listener: () => void): () => void;
}

export function createLinePosition(): LinePosition {
  let line: number | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => line,
    set(next) {
      if (next === line) return;
      line = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const cursorLine = (view: EditorView) => view.state.doc.lineAt(view.state.selection.main.head).number;

/** Tells `position` the cursor's line, for an editor. */
export function followCursorLine(position: LinePosition): Extension {
  return ViewPlugin.define((view) => {
    position.set(cursorLine(view));
    return {
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet) position.set(cursorLine(update.view));
      },
    };
  });
}

/** How far below the top edge a line still counts as the first one on screen. More than a jump leaves above a heading. */
const TOP_MARGIN = 40;

/**
 * Tells `position` the first line on screen, for View mode. A place that was
 * clicked, or jumped to from the outline, counts for as long as it is on
 * screen: a heading near the end of a note cannot be scrolled to the top.
 */
export function followScrolledLine(position: LinePosition): Extension {
  return ViewPlugin.fromClass(
    class {
      private chosen = false;
      private readonly onScroll = () => this.report();

      constructor(readonly view: EditorView) {
        view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
        this.report();
      }

      update(update: ViewUpdate) {
        if (update.selectionSet) this.chosen = true;
        else if (update.docChanged) this.chosen = false;
        if (update.selectionSet || update.docChanged || update.geometryChanged) this.report();
      }

      destroy() {
        this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
      }

      private report() {
        // Read once the view is done updating, when its lines have their places.
        this.view.requestMeasure({
          key: this,
          read: (view) => {
            const { top, bottom } = view.scrollDOM.getBoundingClientRect();
            const { doc, selection } = view.state;
            if (this.chosen) {
              const block = view.lineBlockAt(selection.main.head);
              const onScreen = view.documentTop + block.bottom > top && view.documentTop + block.top < bottom;
              if (onScreen) return doc.lineAt(selection.main.head).number;
              this.chosen = false;
            }
            return doc.lineAt(view.lineBlockAtHeight(top + TOP_MARGIN - view.documentTop).from).number;
          },
          write: (line) => position.set(line),
        });
      }
    }
  );
}
