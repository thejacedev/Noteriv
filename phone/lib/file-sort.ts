import type { FileEntry, FileSortMode } from '@/types';

export const FILE_SORT_OPTIONS: { mode: FileSortMode; label: string }[] = [
  { mode: 'name', label: 'Name (A to Z)' },
  { mode: 'name-desc', label: 'Name (Z to A)' },
  { mode: 'modified-desc', label: 'Modified (new to old)' },
  { mode: 'modified-asc', label: 'Modified (old to new)' },
  { mode: 'created-desc', label: 'Created (new to old)' },
  { mode: 'created-asc', label: 'Created (old to new)' },
];

export function normalizeFileSortMode(value: unknown): FileSortMode {
  return FILE_SORT_OPTIONS.find(({ mode }) => mode === value)?.mode ?? 'name';
}

export function notePaths(files: readonly FileEntry[]): string[] {
  return files.filter((file) => !file.isDirectory && /\.(md|markdown)$/i.test(file.name)).map((file) => file.path);
}

export function decodedUri(uri: string): string {
  return uri.split('/').map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  }).join('/');
}

/**
 * Whether two URIs name the same file. The list holds the file system's
 * percent-encoded URI ("My%20note.md"), while a path that went through the
 * router to the editor comes back decoded ("My note.md").
 */
export function sameFileUri(a: string, b: string): boolean {
  return a === b || decodedUri(a) === decodedUri(b);
}

/** Keep the session's original order and exclude notes that no longer exist. */
export function remainingSwipePaths(order: readonly string[], files: readonly FileEntry[]): string[] {
  const available = new Set(notePaths(files));
  return order.filter((path) => available.has(path));
}

function knownDate(value?: number): number | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Folders stay first; unknown timestamps go last in either date order. */
export function sortFiles(files: readonly FileEntry[], mode: FileSortMode): FileEntry[] {
  mode = normalizeFileSortMode(mode);
  return [...files].sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;

    const byName = a.name.localeCompare(b.name);
    if (mode === 'name-desc') return -byName;
    if (mode === 'name' || a.isDirectory) return byName;

    const dateFor = (file: FileEntry) => mode.startsWith('created')
      ? knownDate(file.createdAt) ?? knownDate(file.modifiedAt)
      : knownDate(file.modifiedAt);
    const aDate = dateFor(a);
    const bDate = dateFor(b);
    if (aDate === undefined || bDate === undefined) {
      if (aDate === bDate) return byName;
      return aDate === undefined ? 1 : -1;
    }
    const byDate = mode.endsWith('-desc') ? bDate - aDate : aDate - bDate;
    return byDate || byName;
  });
}
