import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, mergeSettings } from "../settings";
import { resolveScheme, themeSettingFor, themeToShow } from "../system-theme";

const choice = { theme: "nord", followSystemTheme: true, lightTheme: "solarized-light", darkTheme: "dracula" };

describe("themeToShow", () => {
  it("shows the light theme while the system is light and the dark one while it is dark", () => {
    expect(themeToShow(choice, "light")).toBe("solarized-light");
    expect(themeToShow(choice, "dark")).toBe("dracula");
  });

  it("shows the chosen theme when the system is not followed", () => {
    const off = { ...choice, followSystemTheme: false };
    expect(themeToShow(off, "light")).toBe("nord");
    expect(themeToShow(off, "dark")).toBe("nord");
  });

  it("falls back on the chosen theme when a side has none", () => {
    expect(themeToShow({ ...choice, lightTheme: "" }, "light")).toBe("nord");
    expect(themeToShow({ ...choice, darkTheme: "" }, "dark")).toBe("nord");
  });
});

describe("themeSettingFor", () => {
  it("puts a picked theme in the setting that is showing", () => {
    expect(themeSettingFor(choice, "light")).toBe("lightTheme");
    expect(themeSettingFor(choice, "dark")).toBe("darkTheme");
    expect(themeSettingFor({ ...choice, followSystemTheme: false }, "dark")).toBe("theme");
  });
});

describe("resolveScheme", () => {
  it("takes the desktop's answer over the web view's", () => {
    expect(resolveScheme("dark", false)).toBe("dark");
    expect(resolveScheme("light", true)).toBe("light");
  });

  it("takes the web view's answer when the desktop gave none", () => {
    expect(resolveScheme(null, true)).toBe("dark");
    expect(resolveScheme(null, false)).toBe("light");
    expect(resolveScheme(undefined, true)).toBe("dark");
    expect(resolveScheme("no-preference", false)).toBe("light");
    expect(resolveScheme(1, true)).toBe("dark");
  });
});

describe("the settings", () => {
  it("leave the system alone until asked, with a light and a dark theme ready", () => {
    expect(DEFAULT_SETTINGS.followSystemTheme).toBe(false);
    expect(DEFAULT_SETTINGS.lightTheme).toBe("catppuccin-latte");
    expect(DEFAULT_SETTINGS.darkTheme).toBe("catppuccin-mocha");
  });

  it("keep the theme of settings saved before this was added", () => {
    const merged = mergeSettings({ theme: "nord" });
    expect(merged.followSystemTheme).toBe(false);
    expect(themeToShow(merged, "light")).toBe("nord");
    expect(themeToShow(merged, "dark")).toBe("nord");
  });
});
