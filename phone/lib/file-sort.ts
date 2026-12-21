import type { FileEntry, FileSortMode } from '@/types';

export const FILE_SORT_OPTIONS: { mode: FileSortMode; label: string }[] = [
  { mode: 'name', label: 'Name (A to Z)' },
  { mode: 'name-desc', label: 'Name (Z to A)' },
  { mode: 'modified-desc', label: 'Modified (new to old)' },
  { mode: 'modified-asc', label: 'Modified (old to new)' },
];

function knownDate(value?: number): number | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Folders stay first; unknown timestamps go last in either date order. */
export function sortFiles(files: readonly FileEntry[], mode: FileSortMode): FileEntry[] {
  return [...files].sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;

    const byName = a.name.localeCompare(b.name);
    if (mode === 'name-desc') return -byName;
    if (mode === 'name' || a.isDirectory) return byName;

    const aDate = knownDate(a.modifiedAt);
    const bDate = knownDate(b.modifiedAt);
    if (aDate === undefined || bDate === undefined) {
      if (aDate === bDate) return byName;
      return aDate === undefined ? 1 : -1;
    }
    const byDate = mode.endsWith('-desc') ? bDate - aDate : aDate - bDate;
    return byDate || byName;
  });
}
