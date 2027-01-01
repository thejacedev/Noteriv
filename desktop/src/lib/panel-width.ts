/** How wide a right-hand panel can be dragged, and a saved width read back safely. */

export const PANEL_MIN_WIDTH = 180;
export const PANEL_MAX_WIDTH = 560;

export function clampPanelWidth(width: number, fallback: number): number {
  const value = Number.isFinite(width) ? Math.round(width) : fallback;
  return Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, value));
}

/** A saved width, or `fallback` when there is none or it is not a number. */
export function savedPanelWidth(raw: string | null, fallback: number): number {
  if (raw === null || raw.trim() === "") return fallback;
  const width = Number(raw);
  return Number.isFinite(width) ? clampPanelWidth(width, fallback) : fallback;
}
