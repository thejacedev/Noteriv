/**
 * The tabs in the order the tab bar shows them: pinned tabs first, then the
 * rest, each group in the order the tabs were opened or dragged into.
 * Ctrl+Tab, Ctrl+Shift+Tab and Ctrl+1 to Ctrl+9 count tabs this way, so
 * "the next tab" and "tab 3" are the ones the user sees there.
 */
export function tabsInShownOrder<T extends { filePath: string }>(tabs: readonly T[], pinned: ReadonlySet<string>): T[] {
  return [...tabs.filter((t) => pinned.has(t.filePath)), ...tabs.filter((t) => !pinned.has(t.filePath))];
}

/** The tab `step` places from `current` in the shown order, going round at the ends. */
export function neighbourTab<T extends { filePath: string }>(
  shown: readonly T[],
  current: string | null,
  step: 1 | -1
): T | null {
  if (shown.length < 2) return null;
  const idx = shown.findIndex((t) => t.filePath === current);
  if (idx === -1) return shown[0];
  return shown[(idx + step + shown.length) % shown.length];
}
