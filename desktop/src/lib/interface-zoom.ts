/**
 * The zoom of the whole app (issue 78): sidebar, tabs, notes and dialogs,
 * in percent. Ctrl+= and Ctrl+- step through `ZOOM_STEPS`, Ctrl+0 goes
 * back to 100%. The webview itself is zoomed, as a browser zooms a page.
 */

/** The zoom levels in the setting and the steps of Ctrl+= and Ctrl+-. */
export const ZOOM_STEPS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300] as const;

export const DEFAULT_ZOOM = 100;

/** A saved zoom that can be used: a number from the smallest step to the largest. */
export function usableZoom(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : DEFAULT_ZOOM;
  return Math.min(ZOOM_STEPS[ZOOM_STEPS.length - 1], Math.max(ZOOM_STEPS[0], n));
}

/** The next step up (`1`) or down (`-1`) from `current`, which need not be a step itself. */
export function stepZoom(current: number, direction: 1 | -1): number {
  const zoom = usableZoom(current);
  if (direction > 0) return ZOOM_STEPS.find((step) => step > zoom) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  return [...ZOOM_STEPS].reverse().find((step) => step < zoom) ?? ZOOM_STEPS[0];
}

type ZoomKey = Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "key" | "code">;

/**
 * What a key press does to the zoom: `1` in (Ctrl+= or Ctrl++), `-1` out
 * (Ctrl+-), `0` back to 100% (Ctrl+0), from the main keyboard or the
 * numpad, with Cmd in place of Ctrl on macOS. `null` for any other key.
 */
export function zoomKeyDirection(e: ZoomKey): 1 | -1 | 0 | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") return 1;
  if (e.key === "-" || e.code === "NumpadSubtract") return -1;
  if (e.key === "0" || e.code === "Numpad0") return 0;
  return null;
}

let shown: number | null = null;

/** Zoom this window to `percent`, unless it is there already. */
export function showZoom(percent: number): void {
  const zoom = usableZoom(percent);
  if (zoom === shown) return;
  const set = typeof window !== "undefined" ? window.electronAPI?.setInterfaceZoom : undefined;
  if (!set) return;
  shown = zoom;
  void set(zoom).catch(() => {
    shown = null;
  });
}
