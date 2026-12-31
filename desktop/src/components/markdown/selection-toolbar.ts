/**
 * The formatting toolbar beside selected text (issue 180). The one above the
 * note is another (`FormattingToolbar.tsx`), and both can be on.
 */

import type { Extension } from "@codemirror/state";
import { type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

import { toggleUnderline, wrapSelection } from "@/lib/editor-commands";
import { extraMarks } from "@/lib/extra-marks";
import { inCodeOrProperties } from "@/lib/tag-completion";
import { onToolbarPlaceChange, toolbarAtSelection } from "@/lib/toolbar-place";
import { showHighlightPalette } from "./highlight-palette";

let linkDialog: ((view: EditorView) => void) | null = null;
/** Says how a link is asked for in this window. Without it the toolbar has no Link button. */
export function setSelectionLinkDialog(open: ((view: EditorView) => void) | null) {
  linkDialog = open;
}

interface Button {
  label: string;
  content: string;
  className?: string;
  /** Whether it is there. It always is when this is left out. */
  shown?: () => boolean;
  run: (view: EditorView, button: HTMLElement) => void;
}

const wrap = (mark: string) => (view: EditorView) => wrapSelection(view, mark, mark);

const BUTTONS: Button[] = [
  { label: "Bold", content: "B", className: "formatting-toolbar-bold", run: wrap("**") },
  { label: "Italic", content: "I", className: "formatting-toolbar-italic", run: wrap("*") },
  { label: "Underline", content: "U", className: "formatting-toolbar-underline", run: toggleUnderline },
  { label: "Strikethrough", content: "S", className: "formatting-toolbar-strike", run: wrap("~~") },
  {
    label: "Highlight",
    content: "H",
    className: "formatting-toolbar-highlight",
    run: (view, button) => {
      const box = button.getBoundingClientRect();
      showHighlightPalette(view, { left: box.left, top: box.bottom + 4, above: box.top });
    },
  },
  { label: "Inline code", content: "<>", run: wrap("`") },
  { label: "Insert link", content: "Link", shown: () => linkDialog !== null, run: (view) => linkDialog?.(view) },
  { label: "Spoiler", content: "Spoiler", shown: () => extraMarks().spoilers, run: wrap("||") },
];

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const GAP = 6;

/**
 * Where the toolbar goes, in the window's coordinates, or null when none of
 * the selected text is on screen. `start` and `end` are the places of the
 * first and last selected character that is on screen, `area` is what the
 * editor shows. It is above the text, else below it, else over it. With
 * `keptLeft` it does not move sideways as the text does.
 */
export function toolbarPosition(
  start: Box,
  end: Box,
  area: Box,
  size: { width: number; height: number },
  keptLeft: number | null = null
): { left: number; top: number } | null {
  if (end.bottom <= area.top || start.top >= area.bottom) return null;
  const oneLine = end.top < start.bottom;
  const wantedLeft = keptLeft !== null ? keptLeft : oneLine ? (start.left + end.right) / 2 - size.width / 2 : start.left;
  const left = Math.max(area.left + GAP, Math.min(wantedLeft, area.right - size.width - GAP));

  const above = start.top - GAP - size.height;
  if (above >= area.top) return { left, top: above };
  const below = end.bottom + GAP;
  if (below + size.height <= area.bottom) return { left, top: below };
  return { left, top: area.top + GAP };
}

/** Text between backticks can be formatted, if only to take them away. */
const CODE_BLOCK = /FencedCode|CodeBlock|Comment/;

/** A selection made with the keys grows key by key: the toolbar waits until it is done. */
const KEYS_PAUSE = 400;

const plugin = ViewPlugin.fromClass(
  class {
    private bar: HTMLElement | null = null;
    private timer: ReturnType<typeof setTimeout> | null = null;
    /** Set by a click on a button: the marks it writes move the text, and must not move the next button under the pointer. */
    private left: number | null = null;
    /** A mouse button is down, and the selection is still being made. */
    private pressed = false;
    private readonly stopListening: () => void;

    constructor(private readonly view: EditorView) {
      const stop = onToolbarPlaceChange(() => (toolbarAtSelection() ? this.later(0) : this.hide()));
      const window = view.dom.ownerDocument.defaultView!;
      window.addEventListener("mouseup", this.released, true);
      window.addEventListener("resize", this.placed);
      // The editor may be in something that scrolls, and it scrolls itself.
      window.addEventListener("scroll", this.placed, true);
      this.stopListening = () => {
        stop();
        window.removeEventListener("mouseup", this.released, true);
        window.removeEventListener("resize", this.placed);
        window.removeEventListener("scroll", this.placed, true);
      };
    }

    update(update: ViewUpdate) {
      if (!this.fits()) {
        this.hide();
        return;
      }
      if (this.bar) {
        if (update.selectionSet && !update.docChanged) this.left = null;
        if (update.selectionSet || update.docChanged || update.geometryChanged) this.placed();
      } else if (!this.pressed && (update.selectionSet || update.docChanged || update.focusChanged)) {
        this.later(KEYS_PAUSE);
      }
    }

    destroy() {
      this.stopListening();
      this.hide();
    }

    /** Whether there is selected text that can be formatted, in an editor that is being used. */
    private fits(): boolean {
      const { state } = this.view;
      if (!toolbarAtSelection() || state.readOnly || !this.view.hasFocus) return false;
      if (state.selection.ranges.length > 1 || state.selection.main.empty) return false;
      const { from, to } = state.selection.main;
      return /\S/.test(state.sliceDoc(from, Math.min(to, from + 2000))) && !inCodeOrProperties(state, from + 1, CODE_BLOCK);
    }

    private later(pause: number) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.timer = null;
        if (!this.pressed && this.fits()) this.show();
      }, pause);
    }

    mouseDown() {
      this.pressed = true;
      this.hide();
    }

    private readonly released = () => {
      if (!this.pressed) return;
      this.pressed = false;
      // The click that ends a selection can still take it away.
      this.later(30);
    };

    hide() {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.bar?.remove();
      this.bar = null;
      this.left = null;
    }

    private show() {
      this.bar?.remove();
      const document = this.view.dom.ownerDocument;
      const bar = document.createElement("div");
      bar.className = "selection-toolbar";
      bar.setAttribute("role", "toolbar");
      bar.setAttribute("aria-label", "Format the selected text");
      // The text stays selected, and the editor keeps the focus.
      bar.addEventListener("mousedown", (event) => event.preventDefault());
      for (const { label, content, className, shown, run } of BUTTONS) {
        if (shown && !shown()) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.tabIndex = -1;
        button.className = `formatting-toolbar-button ${className ?? ""}`;
        button.title = label;
        button.setAttribute("aria-label", label);
        if (label === "Highlight") {
          const mark = document.createElement("mark");
          mark.textContent = content;
          button.append(mark);
        } else {
          button.textContent = content;
        }
        button.addEventListener("click", () => {
          this.left = bar.getBoundingClientRect().left;
          this.view.focus();
          run(this.view, button);
        });
        bar.append(button);
      }
      bar.style.visibility = "hidden";
      document.body.append(bar);
      this.bar = bar;
      this.placed();
    }

    /** Puts the toolbar where the selected text is now. */
    private readonly placed = () => {
      if (!this.bar) return;
      this.view.requestMeasure({
        key: this,
        read: (view) => {
          const bar = this.bar;
          if (!bar) return null;
          const { from, to } = view.state.selection.main;
          // Only what is near the screen is drawn, and has a place.
          const start = view.coordsAtPos(Math.max(from, view.viewport.from), 1);
          const end = view.coordsAtPos(Math.min(to, view.viewport.to), -1);
          if (!start || !end || to < view.viewport.from || from > view.viewport.to) return null;
          return toolbarPosition(start, end, view.scrollDOM.getBoundingClientRect(), bar.getBoundingClientRect(), this.left);
        },
        write: (place) => {
          if (!this.bar) return;
          this.bar.style.visibility = place ? "" : "hidden";
          if (!place) return;
          this.bar.style.left = `${Math.round(place.left)}px`;
          this.bar.style.top = `${Math.round(place.top)}px`;
        },
      });
    };
  },
  {
    eventObservers: {
      mousedown(event) {
        if (event.button === 0) this.mouseDown();
        else this.hide();
      },
      contextmenu() {
        this.hide();
      },
      dragstart() {
        this.hide();
      },
      keydown(event) {
        if (event.key === "Escape") this.hide();
      },
    },
  }
);

/** The formatting toolbar beside the selected text, for as long as the setting asks for it. */
export function selectionToolbar(): Extension {
  return plugin;
}
