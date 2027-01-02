import { afterEach, describe, expect, it, vi } from "vitest";
import { LANGUAGES, coverage, currentLanguage, resolveLanguage, setLanguage, subscribeLanguage, t } from "../i18n";

import { languageOf, interfaceKeys, translate } from "../i18n";
import { DEFAULT_SETTINGS, mergeSettings } from "../settings";

afterEach(() => {
  setLanguage("en");
  vi.unstubAllGlobals();
});

describe("resolveLanguage", () => {
  it("takes a chosen language, and English for one there is no table for", () => {
    expect(resolveLanguage("fr")).toBe("fr");
    expect(resolveLanguage("pt-br")).toBe("pt-BR");
    expect(resolveLanguage("xx")).toBe("en");
    expect(resolveLanguage("en")).toBe("en");
  });

  it("follows the system, by exact code first and then by language", () => {
    expect(resolveLanguage("system", ["de-AT", "en-US"])).toBe("de");
    expect(resolveLanguage("system", ["pt-PT"])).toBe("pt-BR");
    expect(resolveLanguage("system", ["zh-TW", "ja"])).toBe("zh-CN");
    expect(resolveLanguage(undefined, ["nl-NL", "es-MX"])).toBe("es");
    expect(resolveLanguage("system", ["nl-NL"])).toBe("en");
    expect(resolveLanguage("system", [])).toBe("en");
  });
});

describe("t", () => {
  it("gives the English it was handed when nothing is translated", () => {
    expect(t("A sentence nobody has translated")).toBe("A sentence nobody has translated");
    expect(t("{count} notes", { count: 3 })).toBe("3 notes");
    expect(t("{a} and {b}", { a: "x" })).toBe("x and {b}");
  });

  it("tells its listeners when the language changes, and only then", () => {
    let calls = 0;
    const stop = subscribeLanguage(() => calls++);
    setLanguage("es");
    expect(currentLanguage()).toBe("es");
    setLanguage("es");
    expect(calls).toBe(1);
    stop();
    setLanguage("fr");
    expect(calls).toBe(1);
  });

  it("names every language in its own words and measures coverage", () => {
    expect(new Set(LANGUAGES.map((l) => l.code)).size).toBe(LANGUAGES.length);
    expect(coverage("en", ["anything"])).toBe(1);
    expect(coverage("de", [])).toBe(1);
    expect(coverage("de", ["A sentence nobody has translated"])).toBe(0);
  });
});

describe("interface language", () => {
  it("keeps existing settings in English and preserves an explicit system choice", () => {
    expect(DEFAULT_SETTINGS.language).toBe("en");
    expect(mergeSettings({}).language).toBe("en");
    expect(mergeSettings({ language: "system" }).language).toBe("system");
    expect(mergeSettings({ language: "fr" }).language).toBe("fr");
    for (const invalid of ["", "unknown", 1, null, ["fr"]]) expect(languageOf(invalid)).toBe("en");
  });

  it("updates the document and follows system changes on request", () => {
    const root = { lang: "en" };
    const navigator = { languages: ["fr-CA"] };
    vi.stubGlobal("navigator", navigator);
    vi.stubGlobal("document", { documentElement: root });
    setLanguage("system");
    expect(root.lang).toBe("fr");
    expect(t("Settings")).toBe("Paramètres");
    navigator.languages = ["de-AT"];
    setLanguage("system");
    expect(root.lang).toBe("de");
    expect(t("Cancel")).toBe("Abbrechen");
    setLanguage("en");
    expect(root.lang).toBe("en");
  });

  it("keeps vault names and aliases verbatim in translated navigation", () => {
    const name = "Notes {name} $&";
    const alias = "{alias} & Docs";
    expect(translate("fr", "Change the icon of {name}", { name })).toContain(name);
    expect(translate("zh-CN", 'Remove vault "{name}"?', { name })).toBe(`移除笔记库“${name}”吗？`);
    expect(translate("de", "also called {alias}", { alias })).toBe(`auch bekannt als ${alias}`);
  });

  it("updates Quick Open and Recent Notes when the language changes", () => {
    setLanguage("fr");
    expect(t("Quick Open")).toBe("Ouverture rapide");
    expect(t("Recent Notes")).toBe("Notes récentes");
    setLanguage("en");
    expect(t("Quick Open")).toBe("Quick Open");
    expect(t("Recent Notes")).toBe("Recent Notes");
  });

  it("covers the German and French catalogs and keeps placeholders in every language", () => {
    const slots = (s: string) => s.match(/\{\w+\}/g)?.sort() ?? [];
    expect(interfaceKeys).toContain("Language");
    expect(interfaceKeys).toContain("Type a command...");
    for (const { code } of LANGUAGES) {
      if (code === "de" || code === "fr") expect(coverage(code, interfaceKeys)).toBe(1);
      for (const key of interfaceKeys) expect(slots(translate(code, key))).toEqual(slots(key));
    }
  });

  it("uses a plugin's own nonempty strings first and treats inherited keys as text", () => {
    const custom = { Settings: "Préférences", Cancel: "", Language: "  ", "Hi {name}": "Salut {name}" };
    expect(translate("fr", "Settings", undefined, custom)).toBe("Préférences");
    expect(translate("fr", "Cancel", undefined, custom)).toBe("Annuler");
    expect(translate("fr", "Language", undefined, custom)).toBe("Langue");
    expect(translate("fr", "Hi {name}", { name: "$&" }, custom)).toBe("Salut $&");
    expect(translate("fr", "toString")).toBe("toString");
    expect(translate("fr", "{constructor}", {})).toBe("{constructor}");
    expect(translate("fr", "Settings")).toBe("Paramètres");
  });
});
