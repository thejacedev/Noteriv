/**
 * Middle-click pastes only where you click.
 *
 * On Linux a middle click pastes the last selected text. WebKitGTK pastes it
 * where the cursor is, not where the click was: middle-click a tab to close
 * it and the text went into the note that had the cursor (issue 74). A
 * middle click in a note, or in any other place you can type, still pastes
 * there.
 *
 * The paste comes right after the button is let go, as a paste event at the
 * cursor. A paste that follows a middle click within `WINDOW_MS`, into a
 * place the click was not in, is cancelled before the editor sees it.
 */

/** How long after a middle click its paste can come, in milliseconds. */
export const WINDOW_MS = 500;

interface Inside {
  contains(other: unknown): boolean;
}

export class MiddleClickPasteGuard {
  private last: { target: unknown; at: number } | null = null;

  /** A mouse button was let go over `target`. */
  mouseUp(button: number, target: unknown, now: number): void {
    this.last = button === 1 ? { target, at: now } : null;
  }

  /** A key was pressed: a paste after it comes from the keys, not the click. */
  keyDown(): void {
    this.last = null;
  }

  /**
   * A paste is about to go into `place` (the note or field that has the
   * cursor; null when it is not a place you can type in). True when it is
   * the paste of a middle click somewhere else, and is to be cancelled.
   */
  cancels(place: Inside | null, now: number): boolean {
    const last = this.last;
    this.last = null;
    if (!last || now - last.at > WINDOW_MS) return false;
    return !place || !place.contains(last.target);
  }
}

/** The note or field a paste into `target` goes into. */
function placeOf(target: EventTarget | null): Element | null {
  const node = target as Node | null;
  const element = node && node.nodeType === 1 ? (node as Element) : node?.parentElement ?? null;
  return element?.closest('input, textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]') ?? null;
}

/** Watch `win` for middle-click pastes that land elsewhere. Returns a stop function. */
export function guardMiddleClickPaste(win: Window): () => void {
  const guard = new MiddleClickPasteGuard();
  const onMouseUp = (e: MouseEvent) => guard.mouseUp(e.button, e.target, performance.now());
  const onKeyDown = () => guard.keyDown();
  const onPaste = (e: ClipboardEvent) => {
    if (!guard.cancels(placeOf(e.target), performance.now())) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  win.addEventListener("mouseup", onMouseUp, true);
  win.addEventListener("keydown", onKeyDown, true);
  win.addEventListener("paste", onPaste, true);
  return () => {
    win.removeEventListener("mouseup", onMouseUp, true);
    win.removeEventListener("keydown", onKeyDown, true);
    win.removeEventListener("paste", onPaste, true);
  };
}
