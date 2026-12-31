/**
 * The "Formatting toolbar" setting (issue 180), where every editor can read
 * it: settings are applied to the whole window at once, and an editor may be
 * open already. The toolbar above the note is a part of the page, which reads
 * the setting itself; the one beside selected text belongs to the editor.
 */

/** Above the note, beside selected text, at both places or nowhere. */
export type ToolbarPlace = "top" | "selection" | "both" | "off";

export function toolbarPlaceOf(value: unknown): ToolbarPlace {
  return value === "selection" || value === "both" || value === "off" ? value : "top";
}

export function toolbarOnTop(place: ToolbarPlace): boolean {
  return place === "top" || place === "both";
}

let atSelection = false;
const listeners = new Set<() => void>();

export function toolbarAtSelection(): boolean {
  return atSelection;
}

export function setToolbarPlace(place: unknown) {
  const next = place === "selection" || place === "both";
  if (next === atSelection) return;
  atSelection = next;
  for (const listener of [...listeners]) listener();
}

/** Calls `listener` whenever the setting changes. Returns the call that stops it. */
export function onToolbarPlaceChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
