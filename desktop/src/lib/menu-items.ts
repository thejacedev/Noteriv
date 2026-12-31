/** One row of a right-click menu. */
export interface ContextMenuItem {
  label: string;
  shortcut?: string;
  danger?: boolean;
  separator?: boolean;
  /** Shown greyed out, and does nothing. */
  disabled?: boolean;
  /** The rows of a menu that opens beside this one (issue 117). The row itself then does nothing. */
  items?: ContextMenuItem[];
  /** Its menu can be longer than the window, and is scrolled then. None of its rows can have a menu of its own. */
  long?: boolean;
  onClick: () => void;
}

/**
 * The rows a menu shows: a submenu with nothing in it goes, and so does a
 * line at the top, at the bottom or straight after another line. What is
 * left can be empty, and an empty menu is not drawn (issue 120).
 */
export function shownMenuItems(items: readonly ContextMenuItem[]): ContextMenuItem[] {
  const shown: ContextMenuItem[] = [];
  for (const item of items) {
    if (item.separator) {
      if (shown.length > 0 && !shown[shown.length - 1].separator) shown.push(item);
      continue;
    }
    if (item.items) {
      const inside = shownMenuItems(item.items);
      if (inside.length > 0) shown.push({ ...item, items: inside });
      continue;
    }
    shown.push(item);
  }
  if (shown[shown.length - 1]?.separator) shown.pop();
  return shown;
}
