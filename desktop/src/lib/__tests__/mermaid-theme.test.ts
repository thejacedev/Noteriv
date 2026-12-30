import mermaid from "mermaid";
import { describe, expect, it } from "vitest";
import { mermaidTheme, twoColorVariables, withSlicePatterns } from "../mermaid-theme";
import { BUILT_IN_THEMES, luminance, type ThemeColors } from "../theme-utils";

const reader = (c: ThemeColors) => (name: string) =>
  c[name.slice(2).replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase()) as keyof ThemeColors];

/** What Mermaid makes of the colors it is given. */
function worked(c: ThemeColors): Record<string, string> {
  const { theme, themeVariables } = mermaidTheme(reader(c));
  mermaid.initialize({ theme, themeVariables });
  return mermaid.mermaidAPI.getConfig().themeVariables;
}

const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

describe("the colors of diagrams", () => {
  const light = BUILT_IN_THEMES.filter((t) => luminance(t.colors.bgPrimary) > luminance(t.colors.textPrimary));

  it("knows the nine light themes", () => {
    expect(light).toHaveLength(9);
  });

  it.each(light.map((t) => [t.name, t.colors] as const))("%s: the text of a diagram can be read on the page", (_, colors) => {
    const v = worked(colors);
    for (const name of ["actorTextColor", "signalTextColor", "loopTextColor", "taskTextOutsideColor", "titleColor", "pieLegendTextColor"]) {
      const value = v[name].startsWith("#") ? v[name] : v[name] === "black" ? "#000000" : "";
      expect(value, `${name} is ${v[name]}`).not.toBe("");
      // Solarized Light's own text is at 4.1.
      expect(contrast(value, colors.bgPrimary), name).toBeGreaterThanOrEqual(Math.min(4.5, contrast(colors.textPrimary, colors.bgPrimary)));
    }
  });

  it("draws for a dark page in a dark theme, as before", () => {
    const { theme, themeVariables } = mermaidTheme(reader(BUILT_IN_THEMES[0].colors));
    expect(theme).toBe("dark");
    expect(themeVariables.darkMode).toBe(true);
    expect("pie1" in themeVariables).toBe(false);
  });

  it("has every color where no theme is set yet", () => {
    expect(mermaidTheme(() => "")).toEqual(mermaidTheme(reader(BUILT_IN_THEMES[0].colors)));
  });

  it.each(["E-Ink Light", "E-Ink Dark"])("%s has two colors in every kind of diagram", (name) => {
    const { colors } = BUILT_IN_THEMES.find((t) => t.name === name)!;
    const ink = colors.textPrimary;
    const paper = colors.bgPrimary;
    const v = twoColorVariables(worked(colors), ink, paper) as Record<string, string>;
    const check = (all: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(all)) {
        if (value && typeof value === "object") check(value as Record<string, unknown>);
        else if (typeof value === "string" && /^#|^rgb|^hsl/.test(value)) expect([ink, paper], key).toContain(value);
      }
    };
    check(v);
    for (const [text, under] of [["actorTextColor", "actorBkg"], ["noteTextColor", "noteBkgColor"], ["taskTextColor", "taskBkgColor"], ["taskTextDarkColor", "critBkgColor"], ["labelTextColor", "labelBoxBkgColor"], ["classText", "mainBkg"], ["cScaleLabel0", "cScale0"], ["gitBranchLabel0", "git0"], ["actorBorder", "actorBkg"], ["signalColor", "background"], ["quadrant1TextFill", "quadrant1Fill"], ["transitionColor", "background"], ["relationColor", "background"], ["defaultLinkColor", "background"], ["arrowheadColor", "background"]]) {
      expect(v[text], `${text} on ${under}`).toBeDefined();
      expect(v[text], `${text} on ${under}`).not.toBe(v[under]);
    }
    expect(v.pieTitleTextSize).toBe("25px");
    expect(v.pie1).toBe("url(#twoColor1)");
    expect(v.pie7).toBe("url(#twoColor1)");
    expect(withSlicePatterns('<svg id="a"><path fill="url(#twoColor2)"/></svg>', ink, paper)).toMatch(/^<svg id="a"><defs><pattern id="twoColor1"/);
    expect(withSlicePatterns('<svg id="a"></svg>', ink, paper)).toBe('<svg id="a"></svg>');
  });
});
