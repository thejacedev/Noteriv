/**
 * Where a vault's unique notes go and what they start with (issue 160).
 *
 * Both name a place inside a vault, so each vault keeps its own, as it does
 * its theme (`vault-theme-settings.ts`, which works the same way). In the
 * settings file they are under `vaultUniqueNotes`, by the vault's id. The
 * same settings at the top level of the file are what every vault had up to
 * 4.7.0; a vault that has no entry yet uses those, so nothing changes on the
 * update. Once a vault is open they are not written again.
 */

import { mergeSettings, type AppSettings } from "./settings";

export const VAULT_UNIQUE_NOTE_KEYS = ["uniqueNoteFolder", "uniqueNoteTemplate"] as const;

export type VaultUniqueNotes = Pick<AppSettings, (typeof VAULT_UNIQUE_NOTE_KEYS)[number]>;

type StoredSettings = Record<string, unknown>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The two settings out of a full set. */
export function pickVaultUniqueNotes(settings: AppSettings): VaultUniqueNotes {
  return { uniqueNoteFolder: settings.uniqueNoteFolder, uniqueNoteTemplate: settings.uniqueNoteTemplate };
}

/**
 * A vault's own two settings as the settings file has them, or the ones at
 * the top level of the file while it has none. An empty one is the vault's
 * own too: no folder, or no template.
 */
export function vaultUniqueNotesFrom(stored: StoredSettings, vaultId: string | null | undefined): VaultUniqueNotes {
  const shared = pickVaultUniqueNotes(mergeSettings(stored as Partial<AppSettings>));
  const all = stored.vaultUniqueNotes;
  const entry = vaultId && isObject(all) ? all[vaultId] : undefined;
  if (!isObject(entry)) return shared;
  const text = (key: (typeof VAULT_UNIQUE_NOTE_KEYS)[number]) =>
    typeof entry[key] === "string" ? (entry[key] as string) : shared[key];
  return { uniqueNoteFolder: text("uniqueNoteFolder"), uniqueNoteTemplate: text("uniqueNoteTemplate") };
}

/** True for the two settings. */
export function isVaultUniqueNoteKey(key: string): boolean {
  return (VAULT_UNIQUE_NOTE_KEYS as readonly string[]).includes(key);
}
