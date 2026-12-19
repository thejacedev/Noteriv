/**
 * Tabs closed in this vault, for Undo Close Tab (issue 107). The newest is
 * last. Each keeps where it stood, so it comes back to that place.
 */
export interface ClosedTab {
  filePath: string;
  /** Its place in the tab strip when it was closed. */
  index: number;
}

/** How many closed tabs are remembered. */
export const CLOSED_TABS_KEPT = 20;

/**
 * `stack` with the tabs of one close added. Several closed at once (Close
 * All, Close Others) are put so the leftmost comes back first: each then
 * returns to its own place, and they end up in the order they had. A file
 * closed again moves to the top instead of being there twice.
 */
export function rememberClosedTabs(
  stack: readonly ClosedTab[],
  closing: readonly ClosedTab[],
  kept = CLOSED_TABS_KEPT
): ClosedTab[] {
  const paths = new Set(closing.map((tab) => tab.filePath));
  const newestLast = [...closing].sort((a, b) => b.index - a.index);
  return [...stack.filter((tab) => !paths.has(tab.filePath)), ...newestLast].slice(-kept);
}

/**
 * The newest closed tab that is not open now, and the stack without it.
 * Tabs that are open again (opened another way since) are dropped on the way.
 */
export function takeClosedTab(
  stack: readonly ClosedTab[],
  isOpen: (filePath: string) => boolean
): { tab: ClosedTab | null; rest: ClosedTab[] } {
  const rest = [...stack];
  while (rest.length > 0) {
    const tab = rest.pop()!;
    if (!isOpen(tab.filePath)) return { tab, rest };
  }
  return { tab: null, rest };
}

/** Where a tab coming back at `index` goes in a strip of `length` tabs. */
export function reopenIndex(index: number, length: number): number {
  return Math.max(0, Math.min(index, length));
}
