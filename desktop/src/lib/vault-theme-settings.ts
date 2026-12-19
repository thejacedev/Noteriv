/**
 * The theme that belongs to one vault (issue 94).
 *
 * Each vault keeps its own theme, as in Obsidian: changing it in one vault
 * leaves the others as they are. In the settings file the theme settings
 * are under `vaultTheme`, by the vault's id. The same settings at the top
 * level of the file are the theme every vault had up to 4.2.0; a vault that
 * has no entry yet shows that one, so nothing changes on the update. Once a
 * vault is open they are not written again.
 *
 * As with the sync settings (`vault-sync-settings.ts`), the app keeps them
 * in `AppSettings`, so the code that reads `settings.theme` did not change:
 * `withVaultTheme` puts the open vault's there.
 */

import { DEFAULT_SETTINGS, mergeSettings, type AppSettings } from "./settings";

export const VAULT_THEME_KEYS = ["theme", "followSystemTheme", "lightTheme", "darkTheme"] as const;

export type VaultThemeSettings = Pick<AppSettings, (typeof VAULT_THEME_KEYS)[number]>;

type StoredSettings = Record<string, unknown>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The four settings out of a full set. */
export function pickVaultTheme(settings: AppSettings): VaultThemeSettings {
  return {
    theme: settings.theme,
    followSystemTheme: settings.followSystemTheme,
    lightTheme: settings.lightTheme,
    darkTheme: settings.darkTheme,
  };
}

/**
 * A vault's theme as the settings file has it: its own entry, or the theme
 * at the top level of the file while it has none. Anything missing or of the
 * wrong kind in its entry is taken from there too.
 */
export function vaultThemeFrom(stored: StoredSettings, vaultId: string | null | undefined): VaultThemeSettings {
  const shared = pickVaultTheme(mergeSettings(stored as Partial<AppSettings>));
  const all = stored.vaultTheme;
  const entry = vaultId && isObject(all) ? all[vaultId] : undefined;
  if (!isObject(entry)) return shared;
  const text = (key: "theme" | "lightTheme" | "darkTheme") =>
    typeof entry[key] === "string" && entry[key] ? (entry[key] as string) : shared[key];
  return {
    theme: text("theme"),
    followSystemTheme: typeof entry.followSystemTheme === "boolean" ? entry.followSystemTheme : shared.followSystemTheme,
    lightTheme: text("lightTheme"),
    darkTheme: text("darkTheme"),
  };
}

/** The settings with a vault's theme in them; null leaves them as they are. */
export function withVaultTheme(settings: AppSettings, theme: VaultThemeSettings | null): AppSettings {
  return theme ? { ...settings, ...theme } : settings;
}

/** True for the four theme settings. */
export function isVaultThemeKey(key: string): boolean {
  return (VAULT_THEME_KEYS as readonly string[]).includes(key);
}

export const DEFAULT_VAULT_THEME: VaultThemeSettings = pickVaultTheme(DEFAULT_SETTINGS);
