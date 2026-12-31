/**
 * "Move to Folder" in the file list's right-click menu (issue 178), and the
 * list of folders its last row and the command open.
 */

import { childPath, isInsideFolder, parentFolderOf } from "./file-path";
import type { ContextMenuItem } from "./menu-items";

/** With more folders than this the menu has the ones at the top of the vault, and the rest are found by typing. */
export const MOVE_MENU_FOLDERS = 20;

export interface FolderTarget {
  /** The full path, written as the file list writes it. */
  path: string;
  /** The path inside the vault, `Work/Plans`, or "" for the vault itself. */
  relative: string;
}

/** The vault itself and every folder in it, given their paths inside the vault. */
export function folderTargets(vaultPath: string, folders: readonly string[]): FolderTarget[] {
  return [
    { path: vaultPath, relative: "" },
    ...folders.map((relative) => ({ path: relative.split("/").reduce(childPath, vaultPath), relative })),
  ];
}

/** Whether a file or folder can be moved into a folder: not into the one it is in, and a folder not into itself. */
export function canMoveInto(path: string, folder: string): boolean {
  return parentFolderOf(path) !== folder && path !== folder && !isInsideFolder(folder, path);
}

/** What of `paths` moves when all of them are moved into `folder`. A file in a folder that moves too goes with it. */
export function movedInto(paths: readonly string[], folder: string): string[] {
  return paths.filter((path) => canMoveInto(path, folder) && !paths.some((other) => isInsideFolder(path, other)));
}

/** The folders whose path has the typed words in it, the ones named like that first. */
export function matchingFolders(targets: readonly FolderTarget[], query: string, vaultName: string): FolderTarget[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = (target: FolderTarget) => (target.relative || vaultName).toLowerCase();
  const found = targets.filter((target) => words.every((word) => text(target).includes(word)));
  if (words.length === 0) return found;
  const named = (target: FolderTarget) => {
    const name = text(target).split("/").pop() ?? "";
    return name.startsWith(words[0]) ? 0 : name.includes(words[0]) ? 1 : 2;
  };
  return found.sort((a, b) => named(a) - named(b));
}

/** The menu's row, with the folders in a menu of its own. */
export function moveMenu(options: {
  paths: readonly string[];
  targets: readonly FolderTarget[];
  vaultName: string;
  onMove: (folder: string) => void;
  onMore: () => void;
}): ContextMenuItem {
  const { paths, targets, vaultName, onMove, onMore } = options;
  const all = targets.length - 1 <= MOVE_MENU_FOLDERS;
  const listed = all ? targets : targets.filter((target) => !target.relative.includes("/")).slice(0, MOVE_MENU_FOLDERS + 1);
  const row = (target: FolderTarget): ContextMenuItem => ({
    label: target.relative || vaultName,
    disabled: movedInto(paths, target.path).length === 0,
    onClick: () => onMove(target.path),
  });
  const [vault, ...folders] = listed;
  return {
    label: "Move to Folder",
    long: true,
    onClick: () => {},
    items: [
      ...(vault ? [row(vault)] : []),
      { label: "", separator: true, onClick: () => {} },
      ...folders.map(row),
      ...(all ? [] : [{ label: "", separator: true, onClick: () => {} }, { label: "Find Another Folder…", onClick: onMore }]),
    ],
  };
}

/** What the status bar says once files were moved. `links` is what was said about the links to them. */
export function movedMessage(moved: number, failed: readonly string[], folder: string, links = ""): string {
  const place = `“${folder}”`;
  if (failed.length > 0) {
    const names = failed.length === 1 ? `“${failed[0]}”` : `${failed.length} files`;
    const others = moved === 0 ? "" : ` ${moved} ${moved === 1 ? "other was" : "others were"} moved.`;
    return `${names} could not be moved to ${place}: something with ${failed.length === 1 ? "that name" : "those names"} may be there already.${others}`;
  }
  return [`${moved === 1 ? "Moved" : `${moved} files moved`} to ${place}.`, links && `${links}.`].filter(Boolean).join(" ");
}
