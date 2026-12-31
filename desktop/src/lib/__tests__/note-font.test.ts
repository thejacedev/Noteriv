import { afterEach, describe, expect, it, vi } from "vitest";
import { noteFontList, noteFonts, noteFontStyle, noteFontValue } from "../note-font";
import { generatePublishHTML } from "../publish";

const note = (yaml: string) => `---\n${yaml}\n---\n\nText\n`;

describe("noteFonts", () => {
  it("reads one font, or several in their order", () => {
    expect(noteFonts(note('font: "Vazirmatn"'))).toEqual(["Vazirmatn"]);
    expect(noteFonts(note("title: x\nfont: Noto Naskh Arabic # for this one"))).toEqual(["Noto Naskh Arabic"]);
    expect(noteFonts(note("font: Vazirmatn, Noto Serif"))).toEqual(["Vazirmatn", "Noto Serif"]);
    expect(noteFonts(note("font: [Vazirmatn, 'Noto Serif']"))).toEqual(["Vazirmatn", "Noto Serif"]);
    expect(noteFonts(note("font:\n  - Vazirmatn\n  - Noto Serif"))).toEqual(["Vazirmatn", "Noto Serif"]);
    expect(noteFonts("---\r\nfont: Vazirmatn\r\n---\r\nText")).toEqual(["Vazirmatn"]);
  });

  it("is nothing for a note that names none", () => {
    for (const text of ["", "font: X", "Text\n\n---\nfont: X\n---\n", note("fonts: X"), note("font:"), note("font: 12"), note("font: [1, null]"), note("font: [X"), note("a:\n  font: X")]) {
      expect(noteFonts(text), text).toEqual([]);
      expect(noteFontStyle(text)).toBeUndefined();
    }
  });

  it("follows the note as it is changed", () => {
    expect(noteFonts(note("font: A"))).toEqual(["A"]);
    expect(noteFonts(note("font: AB"))).toEqual(["AB"]);
    expect(noteFonts(note("font: A"))).toEqual(["A"]);
  });
});

describe("the note's font as a style", () => {
  it("comes before the fonts from the settings", () => {
    expect(noteFontValue(note("font: Vazirmatn"))).toBe("'Vazirmatn', var(--base-text-font)");
    expect(noteFontStyle(note("font: Vazirmatn"))).toEqual({ "--text-font": "'Vazirmatn', var(--base-text-font)" });
  });

  it("can be a kind of font", () => {
    expect(noteFontValue(note("font: monospace"))).toBe("var(--editor-font), var(--base-text-font)");
    expect(noteFontValue(note("font: Serif"))).toMatch(/ serif, var\(--base-text-font\)$/);
    expect(noteFontList(note("font: mono"), "Courier")).toBe("Courier");
    // A word every object knows is still only a name.
    expect(noteFontList(note("font: constructor"))).toBe("'constructor'");
  });

  it("cannot be more than a name", () => {
    expect(noteFontValue(note(`font: "x'; } body { display: none; } \\"</style>"`))).toBe("'x  body  display: none  /style', var(--base-text-font)");
  });
});

describe("a published page", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("names the note's font, and no other when there is none", () => {
    vi.stubGlobal("document", { documentElement: { dataset: {} } });
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
    expect(generatePublishHTML(note("font: Vazirmatn"), "x")).toContain("font-family: 'Vazirmatn', 'Inter', -apple-system");
    expect(generatePublishHTML(note("title: y"), "x")).toContain("font-family: 'Inter', -apple-system");
  });
});
