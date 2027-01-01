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

type FontKey = Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "key" | "code">;

/** `1` larger, `-1` smaller, `0` back to the default, or null for any other key. */
export function fontSizeKeyDirection(e: FontKey): 1 | -1 | 0 | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || !e.shiftKey) return null;
  if (e.code === "Period" || e.key === ">" || e.key === ".") return 1;
  if (e.code === "Comma" || e.key === "<" || e.key === ",") return -1;
  if (e.code === "Digit0" || e.key === ")" || e.key === "0") return 0;
  return null;
}
