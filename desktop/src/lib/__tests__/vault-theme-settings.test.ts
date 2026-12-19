import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, mergeSettings, type AppSettings } from "../settings";
import { settingsToStore } from "../vault-sync-settings";
import { DEFAULT_VAULT_THEME, pickVaultTheme, vaultThemeFrom, withVaultTheme } from "../vault-theme-settings";

// A settings file from 4.2.0: one theme, for every vault.
const before = { theme: "nord", followSystemTheme: false, lightTheme: "catppuccin-latte", darkTheme: "dracula", fontSize: 15 };
const nordTheme = { theme: "nord", followSystemTheme: false, lightTheme: "catppuccin-latte", darkTheme: "dracula" };

describe("vaultThemeFrom (issue 94)", () => {
  it("is the theme every vault had, for a vault with none of its own yet", () => {
    expect(vaultThemeFrom(before, "work")).toEqual(nordTheme);
    expect(vaultThemeFrom(before, null)).toEqual(nordTheme);
    expect(vaultThemeFrom({}, "work")).toEqual(DEFAULT_VAULT_THEME);
  });

  it("is the vault's own theme when it has one", () => {
    const stored = { ...before, vaultTheme: { work: { theme: "github-light", followSystemTheme: true, lightTheme: "solarized-light", darkTheme: "nord" } } };
    expect(vaultThemeFrom(stored, "work")).toEqual({ theme: "github-light", followSystemTheme: true, lightTheme: "solarized-light", darkTheme: "nord" });
    expect(vaultThemeFrom(stored, "home")).toEqual(nordTheme);
  });

  it("fills in what an entry lacks or has wrong from the shared theme", () => {
    const stored = { ...before, vaultTheme: { work: { theme: "", followSystemTheme: "yes", darkTheme: 3 } } };
    expect(vaultThemeFrom(stored, "work")).toEqual(nordTheme);
    expect(vaultThemeFrom({ ...before, vaultTheme: "odd" }, "work")).toEqual(nordTheme);
  });
});

describe("saving with a theme for each vault", () => {
  const loaded = mergeSettings(before as Partial<AppSettings>);

  it("writes the theme under the open vault and leaves the shared one, so other vaults keep theirs", () => {
    const shown = { ...withVaultTheme(loaded, vaultThemeFrom(before, "work")), theme: "github-light" };
    const next = settingsToStore(before, shown, "work");
    expect(vaultThemeFrom(next, "work").theme).toBe("github-light");
    expect(next.theme).toBe("nord");
    // A vault never given a theme still shows the one it had.
    expect(vaultThemeFrom(next, "home")).toEqual(nordTheme);
  });

  it("does not let one vault's theme reach another through any later save", () => {
    let file: Record<string, unknown> = before;
    file = settingsToStore(file, { ...withVaultTheme(loaded, vaultThemeFrom(file, "work")), theme: "github-light" }, "work");
    // A font change in "work": the theme in memory is work's.
    file = settingsToStore(file, { ...withVaultTheme(loaded, vaultThemeFrom(file, "work")), fontSize: 18 }, "work");
    expect(file.theme).toBe("nord");
    expect(vaultThemeFrom(file, "home").theme).toBe("nord");
    expect(vaultThemeFrom(file, "work").theme).toBe("github-light");
    expect(file.fontSize).toBe(18);
  });

  it("writes no theme while the open vault's is not read yet", () => {
    const next = settingsToStore(before, { ...loaded, theme: "github-light" }, null);
    expect(next.theme).toBe("nord");
    expect(next.vaultTheme).toBeUndefined();
  });

  it("writes the shared theme with no vault open at all", () => {
    const next = settingsToStore(before, { ...loaded, theme: "github-light" }, null, true);
    expect(next.theme).toBe("github-light");
  });

  it("keeps each vault's theme when following the system", () => {
    const own = { theme: "nord", followSystemTheme: true, lightTheme: "github-light", darkTheme: "tokyo-night" };
    const next = settingsToStore(before, withVaultTheme(loaded, own), "work");
    expect(vaultThemeFrom(next, "work")).toEqual(own);
    expect(pickVaultTheme(withVaultTheme(DEFAULT_SETTINGS, own))).toEqual(own);
  });
});
