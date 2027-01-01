/**
 * The editor's font size and its keys: Ctrl+Shift+. makes it larger and
 * Ctrl+Shift+, smaller; Ctrl+Shift+0 goes back to the default. Ctrl+= and
 * Ctrl+- zoom the whole app (see interface-zoom.ts).
 */

export const FONT_SIZE_MIN = 11;
export const FONT_SIZE_MAX = 24;
export const FONT_SIZE_DEFAULT = 15;

/** The next font size up (`1`) or down (`-1`), or the default (`0`). */
export function stepFontSize(current: number, direction: 1 | -1 | 0): number {
  if (direction === 0) return FONT_SIZE_DEFAULT;
  const size = Number.isFinite(current) ? Math.round(current) : FONT_SIZE_DEFAULT;
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, size + direction));
}

/** Shows the notes in this font size. */
export function showFontSize(px: number): void {
  document.documentElement.style.setProperty("--editor-font-size", `${px}px`);
}

type FontKey = Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "key" | "code">;

/** `1` larger, `-1` smaller, `0` back to the default, or null for any other key. */
export function fontSizeKeyDirection(e: FontKey): 1 | -1 | 0 | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || !e.shiftKey) return null;
  if (e.key === ">" || e.key === ".") return 1;
  if (e.key === "<" || e.key === ",") return -1;
  if (e.key === "0") return 0;
  // With Shift these keys type something else on many keyboards, and are then
  // known by where they are. Not when they type a letter: on a Dvorak
  // keyboard V and W are in these places.
  if (/^[a-z]$/i.test(e.key)) return null;
  if (e.code === "Period") return 1;
  // A French keyboard has the comma where others have M; with Shift it types "?".
  if (e.code === "Comma" || (e.code === "KeyM" && e.key === "?")) return -1;
  if (e.code === "Digit0") return 0;
  return null;
}
