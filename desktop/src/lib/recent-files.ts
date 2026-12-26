/**
 * The files last opened in each vault, the newest first (issue 138). Kept on
 * this computer and not in the vault: what was open here says nothing about
 * another machine the vault is synced to.
 */
import { pathAfterRename } from "./file-path";
import { fromVaultRelative, toVaultRelative } from "./vault-paths";

const STORE_KEY = "noteriv-recent-files";
const MAX_FILES = 50;

type Store = Pick<Storage, "getItem" | "setItem">;
/** By the vault's path: paths inside it, with "/" between folders. */
type Kept = Record<string, string[]>;

function load(store: Store): Kept {
  try {
    const kept: unknown = JSON.parse(store.getItem(STORE_KEY) ?? "{}");
    if (!kept || typeof kept !== "object" || Array.isArray(kept)) return {};
    return Object.fromEntries(
      Object.entries(kept)
        .filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]))
        .map(([vault, files]) => [vault, files.filter((file): file is string => typeof file === "string")])
    );
  } catch {
    return {};
  }
}

function change(store: Store, vaultPath: string, next: (files: string[]) => string[]): void {
  const kept = load(store);
  const before = kept[vaultPath] ?? [];
  const after = [...new Set(next(before))].slice(0, MAX_FILES);
  if (after.length === before.length && after.every((file, i) => file === before[i])) return;
  try {
    store.setItem(STORE_KEY, JSON.stringify({ ...kept, [vaultPath]: after }));
  } catch {}
}

/** The files last opened in a vault, as paths inside it. Some may be gone since. */
export function recentFiles(store: Store, vaultPath: string): string[] {
  return load(store)[vaultPath] ?? [];
}

/** A file came to the front. One that is not in the vault is not kept. */
export function rememberFile(store: Store, vaultPath: string, filePath: string): void {
  const file = toVaultRelative(filePath, vaultPath);
  if (file) change(store, vaultPath, (files) => [file, ...files]);
}

/** A file or a folder was renamed or moved: what was opened is found under its new path. */
export function renameRecentFiles(store: Store, vaultPath: string, oldPath: string, newPath: string): void {
  change(store, vaultPath, (files) =>
    files.map((file) => {
      const full = fromVaultRelative(file, vaultPath);
      return (full && toVaultRelative(pathAfterRename(full, oldPath, newPath), vaultPath)) ?? file;
    })
  );
}
