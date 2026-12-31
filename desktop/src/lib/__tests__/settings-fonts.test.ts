import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_SETTINGS,
  EDITOR_FONTS,
  TEXT_FONTS,
  codeFontStack,
  mergeSettings,
  textFontStack,
} from "../settings";
import { printFonts } from "../font-stacks";

const fontsCss = readFileSync(path.resolve(__dirname, "../../app/fonts.css"), "utf8");
/** The families the app ships with, read from the rules it loads. */
const shipped = new Set([...fontsCss.matchAll(/font-family: '([^']+)'/g)].map((m) => m[1]));

describe("fonts the app ships", () => {
  it("ships the two fonts its styles name", () => {
    expect([...shipped].sort()).toEqual(["Inter", "JetBrains Mono"]);
  });

  it("has upright and italic rules for each, and every file is there", () => {
    for (const family of shipped) {
      const rules = fontsCss.split("@font-face").filter((rule) => rule.includes(`font-family: '${family}'`));
      expect(rules.some((rule) => rule.includes("font-style: normal"))).toBe(true);
      expect(rules.some((rule) => rule.includes("font-style: italic"))).toBe(true);
    }
    const files = [...fontsCss.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      // Reading throws for a file the package no longer has.
      expect(readFileSync(path.resolve(__dirname, "../../app", file)).length).toBeGreaterThan(1000);
    }
  });

  it("defaults to fonts that are shipped", () => {
    expect(shipped.has(DEFAULT_SETTINGS.editorFont)).toBe(true);
    expect(shipped.has(DEFAULT_SETTINGS.textFont)).toBe(true);
  });
});

describe("codeFontStack", () => {
  it("never ends in a bare monospace before a shipped or system font was tried", () => {
    // A Mac's bare `monospace` is a typewriter face; every choice has to pass
    // the shipped font or the system's own monospace first (issue 56).
    for (const { value } of EDITOR_FONTS) {
      const stack = codeFontStack(value);
      expect(stack.endsWith("monospace")).toBe(true);
      expect(/'JetBrains Mono'|ui-monospace/.test(stack)).toBe(true);
    }
  });

  it("puts the chosen font first and the shipped one behind it", () => {
    expect(codeFontStack("Fira Code")).toMatch(/^'Fira Code', 'JetBrains Mono', /);
    expect(codeFontStack("JetBrains Mono")).toMatch(/^'JetBrains Mono', ui-monospace/);
    expect(codeFontStack("SF Mono")).toMatch(/^ui-monospace, 'SF Mono', 'JetBrains Mono'/);
    expect(codeFontStack("monospace")).toMatch(/^ui-monospace, /);
    expect(codeFontStack("monospace")).not.toContain("JetBrains");
  });

  it("reads a missing choice as the default and keeps a name from breaking out of its quotes", () => {
    expect(codeFontStack("")).toBe(codeFontStack("JetBrains Mono"));
    expect(codeFontStack("x'; color: red; '")).toMatch(/^'x color: red', 'JetBrains Mono'/);
  });
});

describe("textFontStack", () => {
  it("sets note text in Inter unless another choice was made", () => {
    expect(textFontStack("Inter", "JetBrains Mono")).toMatch(/^'Inter', system-ui/);
    // A font the vault or the computer may have, with Inter for when it has not (issue 191).
    expect(textFontStack("Vazirmatn", "JetBrains Mono")).toBe(`'Vazirmatn', ${textFontStack("Inter", "JetBrains Mono")}`);
    expect(textFontStack("system", "JetBrains Mono")).toMatch(/^system-ui/);
    expect(textFontStack("serif", "JetBrains Mono")).toMatch(/serif$/);
  });

  it("the monospace choice is the code font, whatever that is", () => {
    for (const { value } of EDITOR_FONTS) {
      expect(textFontStack("mono", value)).toBe(codeFontStack(value));
    }
  });

  it("offers each choice once", () => {
    expect(new Set(TEXT_FONTS.map((f) => f.value)).size).toBe(TEXT_FONTS.length);
    expect(TEXT_FONTS[0].value).toBe(DEFAULT_SETTINGS.textFont);
  });
});

describe("fallbacks and the emoji font (issue 191)", () => {
  const order = (stack: string, ...fonts: string[]) => {
    const places = fonts.map((font) => stack.split(", ").indexOf(font));
    expect(places, stack).toEqual([...places].sort((a, b) => a - b));
    expect(places, stack).not.toContain(-1);
  };

  it("changes nothing for settings without them", () => {
    // What 4.13.0 set, letter for letter.
    expect(codeFontStack("Fira Code")).toBe("'Fira Code', 'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace");
    expect(codeFontStack("JetBrains Mono")).toBe("'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace");
    expect(codeFontStack("SF Mono")).toBe("ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, Consolas, monospace");
    expect(codeFontStack("monospace")).toBe("ui-monospace, 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace");
    expect(textFontStack("Inter", "")).toBe("'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif");
    expect(textFontStack("system", "")).toBe("system-ui, -apple-system, 'Segoe UI', sans-serif");
    expect(textFontStack("serif", "")).toBe("ui-serif, 'Iowan Old Style', 'Palatino Linotype', Georgia, 'Noto Serif', serif");
  });

  it("tries the fallbacks in their order, before the system's fonts", () => {
    order(textFontStack("Inter", "", ["Vazirmatn", "Noto Naskh Arabic"]), "'Inter'", "'Vazirmatn'", "'Noto Naskh Arabic'", "system-ui");
    order(textFontStack("Lora", "", ["Vazirmatn"]), "'Lora'", "'Vazirmatn'", "'Inter'", "system-ui");
    // The kinds that are always there come first themselves, so that a fallback is one.
    order(textFontStack("serif", "", ["Vazirmatn"]), "Georgia", "serif", "'Vazirmatn'");
    order(textFontStack("system", "", ["Vazirmatn"]), "system-ui", "'Vazirmatn'", "sans-serif");
    order(codeFontStack("JetBrains Mono", ["Vazir Code"]), "'JetBrains Mono'", "'Vazir Code'", "ui-monospace");
    order(codeFontStack("monospace", ["Vazir Code"]), "monospace", "'Vazir Code'");
    order(textFontStack("mono", "Fira Code", ["Vazirmatn"]), "'Fira Code'", "'Vazirmatn'", "'JetBrains Mono'");
  });

  it("names no font twice", () => {
    for (const stack of [textFontStack("Inter", "", ["Inter", "system", "serif"], "E"), codeFontStack("X", ["X", "monospace", "JetBrains Mono"], "E")]) {
      const fonts = stack.split(", ");
      expect(new Set(fonts).size, stack).toBe(fonts.length);
    }
  });

  it("puts the emoji font behind one that has digits, whatever is chosen", () => {
    for (const { value } of TEXT_FONTS) {
      const fonts = textFontStack(value, "Fira Code", [], "Noto Color Emoji").split(", ");
      const sure = fonts.findIndex((font) => ["'Inter'", "'JetBrains Mono'", "system-ui", "serif"].includes(font));
      expect(sure, fonts.join()).toBeGreaterThanOrEqual(0);
      expect(fonts.indexOf("'Noto Color Emoji'"), fonts.join()).toBeGreaterThan(sure);
    }
    order(textFontStack("Not Installed", "", [], "Emoji"), "'Not Installed'", "'Inter'", "'Emoji'", "system-ui");
    order(codeFontStack("Not Installed", [], "Emoji"), "'JetBrains Mono'", "'Emoji'", "ui-monospace");
    order(codeFontStack("monospace", [], "Emoji"), "monospace", "'Emoji'");
  });
});

describe("printFonts", () => {
  const print = (saved: Parameters<typeof mergeSettings>[0]) => printFonts(mergeSettings(saved));

  it("adds nothing to a printed page while only the app's own fonts are chosen", () => {
    expect(print({})).toEqual({ text: "serif", code: "monospace", names: [] });
    expect(print({ textFont: "serif", textFontFallbacks: ["system"], editorFont: "Fira Code" })).toEqual({ text: "serif", code: "monospace", names: [] });
  });

  it("adds what was chosen, with the emoji font behind one that has digits", () => {
    expect(print({ textFontFallbacks: ["Vazirmatn"], codeFontFallbacks: ["Vazir Code"], emojiFont: "Noto Color Emoji" })).toEqual({
      text: "'Vazirmatn', serif, 'Noto Color Emoji'",
      code: "'Vazir Code', monospace, 'Noto Color Emoji'",
      names: ["Vazirmatn", "Vazir Code", "Noto Color Emoji"],
    });
  });
});

describe("font settings as they were saved", () => {
  it("are kept, and anything that is not one is not", () => {
    const merged = mergeSettings({ textFont: "Vazirmatn", textFontFallbacks: ["Inter", "", 3] as string[], codeFontFallbacks: "x" as unknown as string[], emojiFont: null as unknown as string });
    expect(merged.textFont).toBe("Vazirmatn");
    expect(merged.textFontFallbacks).toEqual(["Inter"]);
    expect(merged.codeFontFallbacks).toEqual([]);
    expect(merged.emojiFont).toBe("");
    expect(merged.interfaceFont).toBe("Inter");
  });
});

describe("settings saved before the text font existed", () => {
  it("get the default text font and keep their code font", () => {
    const merged = mergeSettings({ editorFont: "Fira Code", fontSize: 17 });
    expect(merged.textFont).toBe("Inter");
    expect(merged.editorFont).toBe("Fira Code");
    expect(merged.fontSize).toBe(17);
  });
});
