import { describe, expect, it, vi } from "vitest";
import { applyTheme, BUILT_IN_THEMES, isTwoColor, switchKnobColor, type ThemeColors } from "../theme-utils";

const SLOTS: (keyof ThemeColors)[] = [
  "bgPrimary", "bgSecondary", "bgTertiary", "border",
  "textPrimary", "textSecondary", "textMuted", "accent",
  "green", "red", "yellow", "blue", "mauve", "peach", "teal", "pink",
  "scrollbar", "scrollbarHover",
];

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast: 4.5 is the mark for text, 3 for large text and signs. */
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe("built-in themes", () => {
  it("starts with the default, and no two share an id or a name", () => {
    expect(BUILT_IN_THEMES[0].id).toBe("catppuccin-mocha");
    expect(new Set(BUILT_IN_THEMES.map((t) => t.id)).size).toBe(BUILT_IN_THEMES.length);
    expect(new Set(BUILT_IN_THEMES.map((t) => t.name)).size).toBe(BUILT_IN_THEMES.length);
  });

  it("keeps the ids that are in people's settings", () => {
    expect(BUILT_IN_THEMES.map((t) => t.id)).toEqual(expect.arrayContaining([
      "catppuccin-mocha", "catppuccin-latte", "nord", "dracula", "solarized-dark",
      "solarized-light", "one-dark", "gruvbox-dark", "tokyo-night", "github-dark",
    ]));
  });

  it.each(BUILT_IN_THEMES.map((t) => [t.name, t] as const))("%s has every color, written as #rrggbb", (_, theme) => {
    for (const slot of SLOTS) expect(theme.colors[slot], slot).toMatch(/^#[0-9a-f]{6}$/i);
  });

  // The light sides of the dark themes (issue 109).
  const light = BUILT_IN_THEMES.filter((t) => t.id.startsWith("builtin-") && !t.id.includes("e-ink"));
  // Black on white and white on black (issues 172 and 175).
  const eInk = BUILT_IN_THEMES.filter((t) => t.id.startsWith("builtin-e-ink-"));

  it("has a light side for each dark theme that had none", () => {
    expect(light.map((t) => t.name)).toEqual([
      "Nord Light", "Dracula Light", "One Light", "Gruvbox Light", "Tokyo Night Light", "GitHub Light",
    ]);
    for (const { colors } of light) expect(luminance(colors.bgPrimary)).toBeGreaterThan(0.7);
  });

  it.each([...light, ...eInk].map((t) => [t.name, t.colors] as const))("%s can be read", (_, colors) => {
    for (const text of ["textPrimary", "textSecondary"] as const) {
      for (const bg of ["bgPrimary", "bgSecondary", "bgTertiary"] as const) {
        expect(contrast(colors[text], colors[bg]), `${text} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const bg of ["bgPrimary", "bgSecondary"] as const) {
      expect(contrast(colors.textMuted, colors[bg]), `textMuted on ${bg}`).toBeGreaterThanOrEqual(3);
      expect(contrast(colors.accent, colors[bg]), `accent on ${bg}`).toBeGreaterThanOrEqual(3);
    }
    for (const color of ["green", "red", "yellow", "blue", "mauve", "peach", "teal", "pink"] as const) {
      expect(contrast(colors[color], colors.bgPrimary), color).toBeGreaterThanOrEqual(3);
    }
  });

  it("has a light and a dark e-ink theme", () => {
    expect(eInk.map((t) => t.name)).toEqual(["E-Ink Light", "E-Ink Dark"]);
    expect(luminance(eInk[0].colors.bgPrimary)).toBeGreaterThan(0.7);
    expect(luminance(eInk[1].colors.bgPrimary)).toBeLessThan(0.05);
  });

  it.each(eInk.map((t) => [t.name, t.colors] as const))("%s is black and white, with nothing between them", (_, colors) => {
    expect([...new Set(SLOTS.map((slot) => colors[slot]))].sort()).toEqual(["#000000", "#ffffff"]);
  });

  it("knows a theme with two colors from the others", () => {
    expect(BUILT_IN_THEMES.filter((t) => isTwoColor(t.colors)).map((t) => t.name)).toEqual(["E-Ink Light", "E-Ink Dark"]);
    const amber = Object.fromEntries(SLOTS.map((slot) => [slot, slot.startsWith("bg") ? "#1A0F00" : "#ffb000"])) as unknown as ThemeColors;
    expect(isTwoColor(amber)).toBe(true);
    expect(isTwoColor({ ...amber, bgPrimary: "#1a0f00" })).toBe(true);
    expect(isTwoColor({ ...amber, border: "#805800" })).toBe(false);
    expect(isTwoColor({ ...amber, bgSecondary: "#ffb000" })).toBe(false);
  });

  it("marks the page while a theme with two colors shows, and gives it no third", () => {
    const set = new Map<string, string>();
    const root = { style: { setProperty: (name: string, value: string) => set.set(name, value) }, dataset: {} as Record<string, string> };
    vi.stubGlobal("document", { documentElement: root });
    try {
      for (const { name, colors } of eInk) {
        applyTheme(BUILT_IN_THEMES.find((t) => t.name === name)!);
        expect(root.dataset.twoColor).toBe(name === "E-Ink Light" ? "light" : "dark");
        expect(new Set(set.values())).toEqual(new Set([colors.bgPrimary, colors.textPrimary]));
      }
      applyTheme(BUILT_IN_THEMES[0]);
      expect("twoColor" in root.dataset).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each(BUILT_IN_THEMES.map((t) => [t.name, t.colors] as const))("%s: the knob of a switch shows", (_, colors) => {
    expect(contrast(switchKnobColor(colors), colors.accent)).toBeGreaterThanOrEqual(1.9);
  });

  it("keeps the knob white unless the accent is nearly white", () => {
    const own = BUILT_IN_THEMES.filter((t) => switchKnobColor(t.colors) !== "#ffffff");
    expect(own.map((t) => t.name)).toEqual(["E-Ink Dark"]);
    expect(switchKnobColor({ accent: "rgb(255, 255, 255)", bgPrimary: "#000000" })).toBe("#ffffff");
  });
});
