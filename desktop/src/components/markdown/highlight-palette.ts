/**
 * Picking a highlight's color (issue 87): the commands, and the small menu of
 * colors opened from the formatting toolbar, the editor's right-click menu,
 * the "Highlight Color" command and the swatch beside a highlight.
 */

import type { EditorView } from "@codemirror/view";

import { inCodeOrProperties } from "@/lib/tag-completion";
import {
  HIGHLIGHT_COLORS,
  highlightAt,
  pickColor,
  removeHighlight,
  type HighlightColor,
  type HighlightEdit,
} from "@/lib/highlight-colors";

function apply(view: EditorView, edit: HighlightEdit) {
  view.dispatch({
    changes: edit.changes,
    selection: { anchor: edit.anchor, head: edit.head },
    userEvent: "input",
    scrollIntoView: true,
  });
  view.focus();
}

/** Whether the selection starts in code or the properties, where `==` is no highlight. */
function selectionInCode(view: EditorView): boolean {
  return inCodeOrProperties(view.state, view.state.selection.main.from);
}

/** Colors the highlight the cursor is in, or highlights the selection in a color. `null` is the theme's own. */
export function setHighlightColor(view: EditorView, color: HighlightColor | null) {
  if (view.state.readOnly) return;
  const sel = view.state.selection.main;
  const line = view.state.doc.lineAt(sel.from);
  apply(view, pickColor(line.text, line.from, sel.from, sel.to, color, selectionInCode(view)));
}

/** Takes away the highlight the cursor is in. False when it is in none. */
export function clearHighlight(view: EditorView): boolean {
  if (view.state.readOnly || selectionInCode(view)) return false;
  const sel = view.state.selection.main;
  const line = view.state.doc.lineAt(sel.from);
  const edit = removeHighlight(line.text, line.from, sel.from, sel.to);
  if (!edit) return false;
  apply(view, edit);
  return true;
}

/** The Highlight command: off inside a highlight, on (in the theme's color) elsewhere. */
export function toggleHighlight(view: EditorView) {
  if (!clearHighlight(view)) setHighlightColor(view, null);
}

let openPalette: (() => void) | null = null;

/** Closes the color menu, if one is open. */
export function closeHighlightPalette() {
  openPalette?.();
}

/**
 * Opens the menu of colors at a point on screen, for the editor's selection.
 * Inside a highlight its color is marked and it can be taken away. With no
 * room below, it opens above `above`, the top of the line it is for.
 */
export function showHighlightPalette(view: EditorView, at: { left: number; top: number; above?: number }) {
  closeHighlightPalette();
  if (view.state.readOnly) return;

  const sel = view.state.selection.main;
  const line = view.state.doc.lineAt(sel.from);
  const inside = selectionInCode(view) ? null : highlightAt(line.text, sel.from - line.from);
  const current = inside ? (inside.color?.id ?? "default") : null;

  const menu = document.createElement("div");
  menu.className = "ctx-menu hl-palette";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Highlight color");

  const items: HTMLButtonElement[] = [];
  const add = (label: string, dotClass: string | null, checked: boolean, pick: () => void) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ctx-item";
    button.setAttribute("role", dotClass ? "menuitemradio" : "menuitem");
    if (dotClass) button.setAttribute("aria-checked", String(checked));
    if (dotClass) {
      const dot = document.createElement("span");
      dot.className = dotClass;
      dot.setAttribute("aria-hidden", "true");
      button.appendChild(dot);
    }
    const text = document.createElement("span");
    text.textContent = label;
    button.appendChild(text);
    if (checked) {
      const mark = document.createElement("span");
      mark.className = "hl-palette-check";
      mark.setAttribute("aria-hidden", "true");
      mark.textContent = "✓";
      button.appendChild(mark);
    }
    button.addEventListener("click", () => {
      close();
      pick();
    });
    menu.appendChild(button);
    items.push(button);
  };

  add("Default", "hl-dot", current === "default", () => setHighlightColor(view, null));
  for (const color of HIGHLIGHT_COLORS) {
    add(color.label, `hl-dot hl-${color.id}`, current === color.id, () => setHighlightColor(view, color));
  }
  if (inside) {
    const sep = document.createElement("div");
    sep.className = "ctx-sep";
    menu.appendChild(sep);
    add("Remove Highlight", null, false, () => clearHighlight(view));
  }

  menu.style.left = `${at.left}px`;
  menu.style.top = `${at.top}px`;
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  if (rect.right > window.innerWidth - 8) menu.style.left = `${Math.max(8, window.innerWidth - rect.width - 8)}px`;
  if (rect.bottom > window.innerHeight - 8) {
    const up = at.above !== undefined ? at.above - rect.height - 4 : -1;
    menu.style.top = `${up >= 8 ? up : Math.max(8, window.innerHeight - rect.height - 8)}px`;
  }

  const onPointer = (e: MouseEvent) => {
    if (!menu.contains(e.target as Node)) close();
  };
  const onKey = (e: KeyboardEvent) => {
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      view.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (e.key === "Tab") {
      close();
    }
  };
  const onAway = () => close();

  function close() {
    if (openPalette !== close) return;
    openPalette = null;
    document.removeEventListener("mousedown", onPointer, true);
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", onAway);
    window.removeEventListener("resize", onAway);
    menu.remove();
  }
  openPalette = close;
  document.addEventListener("mousedown", onPointer, true);
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("blur", onAway);
  window.addEventListener("resize", onAway);

  (items.find((b) => b.getAttribute("aria-checked") === "true") ?? items[0])?.focus();
}

/** Opens the color menu under the cursor, for the Highlight Color command. */
export function showHighlightPaletteAtCursor(view: EditorView) {
  const coords = view.coordsAtPos(view.state.selection.main.head);
  if (!coords) return;
  showHighlightPalette(view, { left: coords.left, top: coords.bottom + 4, above: coords.top });
}
