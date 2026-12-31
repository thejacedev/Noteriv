/**
 * The "Drag handles beside blocks" setting (issue 156), where every editor can
 * read it: settings are applied to the whole window at once, and an editor may
 * be open already.
 */

let shown = true;
const listeners = new Set<() => void>();

export function blockHandlesShown(): boolean {
  return shown;
}

export function setBlockHandles(value: unknown) {
  const next = value !== false;
  if (next === shown) return;
  shown = next;
  for (const listener of [...listeners]) listener();
}

/** Calls `listener` whenever the setting changes. Returns the call that stops it. */
export function onBlockHandlesChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
