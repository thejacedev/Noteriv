/**
 * Notes listed under their `title` property instead of their file name
 * (issue 68), when the "Show titles in the file list" setting is on. A folder
 * with a note of its own is listed under that note's title (issue 165).
 */

/**
 * The key a note's path is looked up by. The file list and the vault index
 * can write the same path with different slashes on Windows, so both are
 * brought to "/".
 */
export function titleKey(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/{2,}/g, "/");
}

/** The title a note's properties give it: a `title` that is text or a number, on one line. Null when there is none. */
export function titleFromProperties(properties: Record<string, unknown>): string | null {
  const value = properties.title;
  if (typeof value !== "string" && typeof value !== "number") return null;
  const title = String(value).replace(/\s+/g, " ").trim();
  return title || null;
}

/** Every note that has a title, by `titleKey` of its path. */
export function noteTitleMap(notes: { filePath: string; properties: Record<string, unknown> }[]): Map<string, string> {
  const titles = new Map<string, string>();
  for (const note of notes) {
    const title = titleFromProperties(note.properties);
    if (title) titles.set(titleKey(note.filePath), title);
  }
  return titles;
}
