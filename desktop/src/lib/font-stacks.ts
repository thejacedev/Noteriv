/**
 * The font lists the app sets: for the interface, for note text, and for code
 * and Source mode. Each is a chosen font, the fallbacks chosen for it in their
 * order (issue 191), and behind those fonts that are always there.
 */

export interface FontSettings {
  /** The font of everything around the notes. */
  interfaceFont: string;
  interfaceFontFallbacks: string[];
  /** The font for note text in Live and Preview. */
  textFont: string;
  textFontFallbacks: string[];
  /** The monospace font: Source mode, and code inside notes. */
  editorFont: string;
  codeFontFallbacks: string[];
  /** A font of the vault that emoji are drawn with. Empty for the computer's own. */
  emojiFont: string;
}

export const DEFAULT_FONTS: FontSettings = {
  interfaceFont: "Inter",
  interfaceFontFallbacks: [],
  textFont: "Inter",
  textFontFallbacks: [],
  editorFont: "JetBrains Mono",
  codeFontFallbacks: [],
  emojiFont: "",
};

/**
 * Monospace fonts, for Source mode and for code inside notes. JetBrains Mono
 * ships with the app (src/app/fonts.css). The others are only there when the
 * computer has them, and the list says so: until 3.0.6 it offered six names
 * and on a computer with none of them installed every one gave the same
 * system typewriter face (issue 56).
 */
export const EDITOR_FONTS = [
  { name: "JetBrains Mono", value: "JetBrains Mono" },
  { name: "Fira Code (if installed)", value: "Fira Code" },
  { name: "Cascadia Code (if installed)", value: "Cascadia Code" },
  { name: "Source Code Pro (if installed)", value: "Source Code Pro" },
  { name: "SF Mono (macOS)", value: "SF Mono" },
  { name: "System Mono", value: "monospace" },
];

/** Fonts for note text in Live and Preview. Inter ships with the app; the rest are the computer's own. */
export const TEXT_FONTS = [
  { name: "Inter", value: "Inter" },
  { name: "System", value: "system" },
  { name: "Serif", value: "serif" },
  { name: "Monospace (the code font)", value: "mono" },
];

/** Fonts for the interface. */
export const INTERFACE_FONTS = TEXT_FONTS.filter((font) => font.value !== "mono");

/** A font's name as it can stand between quotes in a style. */
export function plainFontName(name: string): string {
  return name.replace(/['"\\;{}<>,\r\n]/g, "").trim();
}

/** A family by its name; nothing for a name with nothing in it. */
function named(font: string): string[] {
  const name = plainFontName(font);
  return name ? [`'${name}'`] : [];
}

/**
 * One choice as fonts to try. `own` is the choice itself, `sure` one that is
 * there on every computer in case it is not, and `rest` what the system has
 * for what is still missing. The chosen fallbacks go behind `own`, and the
 * emoji font behind `sure`: it has digits of its own, which must never be the
 * ones that are used.
 */
interface Choice {
  own: string[];
  sure: string[];
  rest: string[];
}

/** The system's own monospace font: `ui-monospace` is how a web view reaches SF Mono on a Mac. */
const SYSTEM_MONO = ["ui-monospace", "'SF Mono'", "Menlo", "Consolas", "'DejaVu Sans Mono'", "monospace"];

function codeChoice(font: string): Choice {
  if (font === "monospace") return { own: SYSTEM_MONO, sure: [], rest: [] };
  if (font === "SF Mono") {
    return { own: ["ui-monospace", "'SF Mono'"], sure: ["'JetBrains Mono'"], rest: ["Menlo", "Consolas", "monospace"] };
  }
  return { own: named(font), sure: ["'JetBrains Mono'"], rest: SYSTEM_MONO };
}

const SYSTEM_TEXT = ["system-ui", "-apple-system", "'Segoe UI'"];
const SERIF = ["ui-serif", "'Iowan Old Style'", "'Palatino Linotype'", "Georgia", "'Noto Serif'", "serif"];

function textChoice(font: string, codeFont: string): Choice {
  switch (font) {
    case "mono":
      return codeChoice(codeFont);
    case "serif":
      return { own: SERIF, sure: [], rest: [] };
    case "system":
      return { own: SYSTEM_TEXT, sure: [], rest: ["sans-serif"] };
    default:
      return { own: named(font), sure: ["'Inter'"], rest: [...SYSTEM_TEXT, "sans-serif"] };
  }
}

function stack(choice: Choice, fallbacks: string[], emoji: string): string {
  const fonts = [...choice.own, ...fallbacks, ...choice.sure, ...named(emoji), ...choice.rest];
  return [...new Set(fonts)].join(", ");
}

/** The font list for code. A font the computer lacks falls back to the one the app ships, never to a bare `monospace`. */
export function codeFontStack(font: string, fallbacks: string[] = [], emoji = ""): string {
  return stack(codeChoice(font), fallbacks.flatMap((name) => codeChoice(name).own), emoji);
}

/** The font list for note text in Live and Preview, and for the interface. */
export function textFontStack(font: string, codeFont: string, fallbacks: string[] = [], emoji = ""): string {
  return stack(textChoice(font, codeFont), fallbacks.flatMap((name) => textChoice(name, codeFont).own), emoji);
}

export function fontStacks(s: FontSettings): { interface: string; text: string; code: string } {
  return {
    interface: textFontStack(s.interfaceFont, s.editorFont, s.interfaceFontFallbacks, s.emojiFont),
    text: textFontStack(s.textFont, s.editorFont, s.textFontFallbacks, s.emojiFont),
    code: codeFontStack(s.editorFont, s.codeFontFallbacks, s.emojiFont),
  };
}

/** Every font a set of settings names, for those of the vault among them to be loaded. */
export function fontsNamed(s: FontSettings): string[] {
  return [
    s.interfaceFont,
    ...s.interfaceFontFallbacks,
    s.textFont,
    ...s.textFontFallbacks,
    s.editorFont,
    ...s.codeFontFallbacks,
    s.emojiFont,
  ].filter(Boolean);
}

/**
 * What a printed page has behind its own fonts: those chosen for letters they
 * lack, and the emoji font. The fonts of the app itself are left out, so that
 * a page is printed as it always was while nothing else is chosen.
 */
export function printFonts(s: FontSettings): { text: string; code: string; names: string[] } {
  const chosen = (fonts: string[], own: { value: string }[]) => fonts.filter((name) => !own.some((font) => font.value === name));
  const text = chosen([s.textFont, ...s.textFontFallbacks], TEXT_FONTS);
  const code = chosen([s.editorFont, ...s.codeFontFallbacks], EDITOR_FONTS);
  const list = (names: string[], sure: string) => [...new Set([...names.flatMap(named), sure, ...named(s.emojiFont)])].join(", ");
  return { text: list(text, "serif"), code: list(code, "monospace"), names: [...text, ...code, s.emojiFont].filter(Boolean) };
}

/** The most fallbacks one list holds. */
export const MAX_FALLBACKS = 8;

/** Font settings as they were saved, with anything that is not one left out. */
export function fontSettingsOf(saved: Partial<Record<keyof FontSettings, unknown>>): FontSettings {
  const text = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);
  const list = (value: unknown) =>
    Array.isArray(value)
      ? value.filter((name): name is string => typeof name === "string" && name !== "").slice(0, MAX_FALLBACKS)
      : [];
  return {
    interfaceFont: text(saved.interfaceFont, DEFAULT_FONTS.interfaceFont),
    interfaceFontFallbacks: list(saved.interfaceFontFallbacks),
    textFont: text(saved.textFont, DEFAULT_FONTS.textFont),
    textFontFallbacks: list(saved.textFontFallbacks),
    editorFont: text(saved.editorFont, DEFAULT_FONTS.editorFont),
    codeFontFallbacks: list(saved.codeFontFallbacks),
    emojiFont: text(saved.emojiFont, DEFAULT_FONTS.emojiFont),
  };
}
