/**
 * Full paths of files and folders, as the system hands them over.
 *
 * On Windows they arrive with backslashes (`C:\Notes\Plan.md`), and a path
 * the app builds itself may mix both (`C:\Notes/Plan.md`). Everything that
 * takes a full path apart or puts one together goes through here, so that
 * the name of a note is its name on every system.
 *
 * A backslash only counts as a separator in a path that is written the
 * Windows way. On Linux and macOS it is an ordinary character in a file
 * name, and those paths are read exactly as they were before.
 *
 * Paths inside the vault (`Projects/Plan.md`) always use forward slashes
 * and are not for this file: see `link-resolve.ts` and `vault-paths.ts`.
 */

const NOTE_EXT = /\.(md|markdown)$/i;

/** Whether a path is written the Windows way: `C:\Notes`, `C:/Notes`, `C:` or `\\server\share`. */
export function isWindowsPath(path: string): boolean {
  return /^[A-Za-z]:([\\/]|$)/.test(path) || path.startsWith("\\\\");
}

/** Where the last separator of a path is, or -1. */
function lastSeparator(path: string): number {
  const slash = path.lastIndexOf("/");
  return isWindowsPath(path) ? Math.max(slash, path.lastIndexOf("\\")) : slash;
}

/** The last part of a path: `Plan.md` for `C:\Notes\Plan.md` and for `/home/me/Plan.md`. */
export function fileNameOf(path: string): string {
  return path.slice(lastSeparator(path) + 1);
}

/** The name a note is shown under: its file name without `.md` or `.markdown`. */
export function noteTitleOf(path: string): string {
  return fileNameOf(path).replace(NOTE_EXT, "");
}

/**
 * The folder a file or folder is in, without a separator at the end.
 * "" when the path has no folder in it, and for a file at the very top
 * (`/Plan.md`).
 */
export function parentFolderOf(path: string): string {
  const cut = lastSeparator(path);
  return cut < 0 ? "" : path.slice(0, cut);
}

/** Every folder a path is inside, from the nearest one up to the top. */
export function ancestorFoldersOf(path: string): string[] {
  const folders: string[] = [];
  for (let folder = parentFolderOf(path); folder !== ""; folder = parentFolderOf(folder)) folders.push(folder);
  return folders;
}

/**
 * The full path of `name` inside `folder`. On Windows the two are joined
 * with a backslash, whatever the folder itself is written with: that is
 * how the system joins them, so the path is the same text the file list
 * gives for that file, and a tab opened from one is found again from the
 * other.
 */
export function childPath(folder: string, name: string): string {
  const windows = isWindowsPath(folder);
  const trimmed = folder.replace(windows ? /[\\/]+$/ : /\/+$/, "");
  return `${trimmed}${windows ? "\\" : "/"}${name}`;
}

/** The path of a file with another name, in the same folder. */
export function siblingPath(path: string, name: string): string {
  return childPath(parentFolderOf(path), name);
}

/**
 * Whether `path` is somewhere inside `folder`. A neighbour whose name only
 * starts the same way (`Plans` beside `Plan`) is not inside it.
 */
export function isInsideFolder(path: string, folder: string): boolean {
  if (folder === "" || !path.startsWith(folder)) return false;
  const next = path[folder.length];
  return next === "/" || (next === "\\" && isWindowsPath(path));
}

/**
 * Where a path ends up when `oldPath` is renamed or moved to `newPath`:
 * the new path for the thing itself, the matching path for anything inside
 * it when it is a folder, and the path unchanged for everything else.
 */
export function pathAfterRename(path: string, oldPath: string, newPath: string): string {
  if (path === oldPath) return newPath;
  return isInsideFolder(path, oldPath) ? newPath + path.slice(oldPath.length) : path;
}

/**
 * A path inside `root`, written the way the file list writes it: the root
 * as it stands, then every part joined with a backslash. Versions up to
 * 3.0.5 built some paths on Windows with a forward slash
 * (`C:\Notes/Plan.md`), which names the same file under another text.
 * A path outside the root, and every path on Linux and macOS, comes back
 * unchanged.
 */
export function listedPath(path: string, root: string): string {
  if (!isWindowsPath(path) || !isWindowsPath(root)) return path;
  const flat = (text: string) => text.replace(/\//g, "\\");
  const base = root.replace(/[\\/]+$/, "");
  if (!flat(path).startsWith(`${flat(base)}\\`)) return path;
  const rest = flat(path).slice(base.length + 1).split("\\").filter((part) => part !== "");
  return [base, ...rest].join("\\");
}

/** Saved paths as the file list writes them, each file once and in the order they came. */
export function listedPaths(paths: string[], root: string): string[] {
  return [...new Set(paths.map((path) => listedPath(path, root)))];
}

/**
 * The name for a copy of `name` beside it (issue 106): "Name 1.md", or the
 * next number free, as Obsidian names a copy. `taken` is told each name
 * tried; names are compared without case, as Windows and macOS do.
 */
export function copyNameOf(name: string, taken: (name: string) => boolean): string {
  const dot = name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  let candidate = `${base} 1${ext}`;
  for (let n = 2; taken(candidate); n++) candidate = `${base} ${n}${ext}`;
  return candidate;
}
