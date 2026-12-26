import { describe, expect, it } from "vitest";
import { contrast, mapPage, readColor, writeColor, type Rgb, type Surface, type ThemeColors } from "../html-theme";
import { BUILT_IN_THEMES } from "../theme-utils";

const hex = (color: string): Rgb => {
  const part = (i: number) => parseInt(color.slice(i, i + 2), 16) / 255;
  return { r: part(1), g: part(3), b: part(5), alpha: 1 };
};
const themes = BUILT_IN_THEMES.map((theme): [string, ThemeColors] => [
  theme.id,
  { background: hex(theme.colors.bgPrimary), text: hex(theme.colors.textPrimary), accent: hex(theme.colors.accent) },
]);
const themeOf = (id: string) => themes.find(([name]) => name === id)![1];
const white = hex("#ffffff");
const black = hex("#000000");
const brightness = ({ r, g, b }: Rgb) => (r + g + b) / 3;

describe("colors as a browser writes them", () => {
  it("reads the forms a computed style can have", () => {
    expect(readColor("rgb(255, 0, 51)")).toEqual({ r: 1, g: 0, b: 0.2, alpha: 1 });
    expect(readColor("rgba(0, 0, 0, 0.5)")).toEqual({ r: 0, g: 0, b: 0, alpha: 0.5 });
    expect(readColor("rgb(255 0 51 / 50%)")).toEqual({ r: 1, g: 0, b: 0.2, alpha: 0.5 });
    expect(readColor("color(srgb 1 0 0.2 / 0.25)")).toEqual({ r: 1, g: 0, b: 0.2, alpha: 0.25 });
    for (const other of ["", "none", "red", "oklch(0.5 0.1 20)", "url(#a)", "color(display-p3 1 0 0)"]) expect(readColor(other)).toBeNull();
  });

  it("writes them as plain rgb, whatever it is given", () => {
    expect(writeColor({ r: 1, g: 0, b: 0.2, alpha: 1 })).toBe("rgb(255, 0, 51)");
    expect(writeColor({ r: 2, g: -1, b: 0.5, alpha: 0.5 })).toBe("rgba(255, 0, 128, 0.5)");
  });
});

describe.each(themes)("a page in %s", (_id, theme) => {
  const pages: [string, Rgb | null, Rgb][] = [
    ["that says nothing", null, black],
    ["on white in grey", white, hex("#333333")],
    ["on cream", hex("#fdf6e3"), hex("#5c4b37")],
    ["that is dark", hex("#121212"), hex("#e0e0e0")],
  ];

  it.each(pages)("%s has the theme's background and text", (_name, background, text) => {
    const map = mapPage(background, text, theme);
    expect(writeColor(map.page.is)).toBe(writeColor(theme.background));
    expect(contrast(map.text(text, map.page), map.page.is)).toBeGreaterThanOrEqual(Math.min(4.4, contrast(theme.text, theme.background) - 0.1));
  });

  it.each(pages)("%s reads as well as it did, everywhere", (_name, background, text) => {
    const map = mapPage(background, text, theme);
    const colors = ["#ffffff", "#f5f5f5", "#dddddd", "#888888", "#333333", "#000000", "#007bff", "#dc3545", "#ffff00", "#d4edda", "#155724", "#272822", "#0000ee"].map(hex);
    for (const behind of colors) {
      const surface = map.surface(behind, map.page);
      for (const color of colors) {
        const before = contrast(color, surface.was);
        if (before < 1.25) continue;
        // No color reads at 4.5 on every mid grey and on both sides; 4.4 leaves room for rounding to whole steps.
        const after = contrast(map.text(color, surface), surface.is);
        expect(after, `${writeColor(color)} on ${writeColor(behind)}`).toBeGreaterThanOrEqual(Math.min(before, 4.4) - 0.1);
      }
    }
  });
});

describe("what a color says", () => {
  const light = mapPage(white, black, themeOf("catppuccin-mocha"));
  const on = (color: string, map = light): Surface => map.surface(hex(color), map.page);

  it("keeps a color that color", () => {
    const { r, g, b } = light.text(hex("#cc0000"), light.page);
    expect(r).toBeGreaterThan(g * 1.4);
    expect(r).toBeGreaterThan(b * 1.4);
    const button = on("#007bff").is;
    expect(button.b).toBeGreaterThan(button.r * 1.5);
    expect(brightness(light.text(white, on("#007bff")))).toBeGreaterThan(0.85);
  });

  it("keeps a dark block dark on a page that turns dark, and turns a light one", () => {
    expect(brightness(on("#272822").is)).toBeLessThan(0.45);
    expect(brightness(light.text(hex("#f8f8f2"), on("#272822")))).toBeGreaterThan(0.6);
    expect(brightness(on("#f5f5f5").is)).toBeLessThan(0.25);
    // Still a step apart from the page.
    expect(writeColor(on("#f5f5f5").is)).not.toBe(writeColor(light.page.is));
  });

  it("does the same the other way round", () => {
    const dark = mapPage(hex("#121212"), hex("#eeeeee"), themeOf("catppuccin-latte"));
    expect(brightness(on("#1e1e1e", dark).is)).toBeGreaterThan(0.8);
    expect(brightness(dark.text(hex("#bbbbbb"), dark.page))).toBeLessThan(0.6);
    expect(brightness(on("#ffffff", dark).is)).toBeGreaterThan(0.75);
  });

  it("keeps a light page light in a light theme", () => {
    const latte = mapPage(white, black, themeOf("catppuccin-latte"));
    expect(writeColor(latte.page.is)).toBe("rgb(239, 241, 245)");
    expect(writeColor(latte.text(black, latte.page))).toBe("rgb(76, 79, 105)");
    expect(brightness(on("#eeeeee", latte).is)).toBeGreaterThan(0.8);
  });

  it("lets a see-through background still show what is below it", () => {
    const shade = light.background({ ...black, alpha: 0.05 }, light.page);
    expect(shade.alpha).toBe(0.05);
    expect(writeColor(light.background({ ...black, alpha: 1 }, light.page))).toBe(writeColor(on("#000000").is));
  });

  it("leaves text alone that cannot be read where it seems to be", () => {
    // White on white: it stands on a picture that is laid out below it.
    expect(light.text(white, light.page)).toEqual(white);
  });
});
