/**
 * Folder notes (issue 82): a note that belongs to a folder.
 *
 * A folder's note is the note inside it with the folder's own name:
 * `Projects/Projects.md`. With the setting on, a click on the folder's name
 * in the file list opens that note, the note itself is left out of the list
 * under the folder, and renaming the folder renames the note with it. The
 * note is an ordinary file: search, links, sync and every other view see it
 * as one.
 */

import { childPath, fileNameOf, isInsideFolder } from "./file-path";
import { titleKey } from "./note-titles";

/** The note a folder would have: the note inside it named after it. */
export function folderNotePath(folderPath: string): string {
  return childPath(folderPath, `${fileNameOf(folderPath)}.md`);
}

/** The same file, however its separators are written. */
export function folderNoteKey(path: string): string {
  return titleKey(path);
}

/** The keys of every folder note among `notePaths`, as `folderNoteKey` gives them. */
export function folderNoteKeys(notePaths: string[]): Set<string> {
  const keys = new Set<string>();
  for (const path of notePaths) {
    const key = folderNoteKey(path);
    const parts = key.split("/");
    if (parts.length < 2) continue;
    const name = parts[parts.length - 1];
    const folder = parts[parts.length - 2];
    if (name === `${folder}.md`) keys.add(key);
  }
  return keys;
}

/** The folder note of `folderPath` when it is among `keys`, else null. */
export function existingFolderNote(folderPath: string, keys: Set<string>): string | null {
  const path = folderNotePath(folderPath);
  return keys.has(folderNoteKey(path)) ? path : null;
}

/**
 * The rename a folder's note needs after the folder was renamed from
 * `oldFolder` to `newFolder`: the note, now inside the new folder under the
 * old name, takes the new one. Null when the name did not change.
 */
export function folderNoteRename(oldFolder: string, newFolder: string): { from: string; to: string } | null {
  const oldName = fileNameOf(oldFolder);
  const newName = fileNameOf(newFolder);
  if (oldName === newName) return null;
  return { from: childPath(newFolder, `${oldName}.md`), to: childPath(newFolder, `${newName}.md`) };
}

/** Whether `filePath` is the note of the folder it is in. */
export function isFolderNote(filePath: string, folderPath: string): boolean {
  return isInsideFolder(filePath, folderPath) && folderNoteKey(filePath) === folderNoteKey(folderNotePath(folderPath));
}
