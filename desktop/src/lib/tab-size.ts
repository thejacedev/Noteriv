/**
 * The "Tab size" setting, where every editor can read it.
 *
 * Settings are applied to the whole window at once (`applySettings`), and an
 * editor may be created before they are loaded or changed while it is open,
 * so each editor follows this value (see `indent-setting.ts`).
 */

export const DEFAULT_TAB_SIZE = 4;

let current = DEFAULT_TAB_SIZE;
const listeners = new Set<() => void>();

/** The tab size to use for a stored value: a whole number from 1 to 8, or the default. */
export function tabSizeOf(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 8 ? value : DEFAULT_TAB_SIZE;
}

export function currentTabSize(): number {
  return current;
}

/** Sets the tab size for every editor in the window. */
export function setTabSize(value: unknown) {
  const next = tabSizeOf(value);
  if (next === current) return;
  current = next;
  for (const listener of [...listeners]) listener();
}

/** Calls `listener` whenever the tab size changes. Returns the call that stops it. */
export function onTabSizeChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
