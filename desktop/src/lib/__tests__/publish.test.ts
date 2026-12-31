import { afterEach, describe, expect, it, vi } from "vitest";
import { generatePublishHTML } from "../publish";
import { applyTheme, BUILT_IN_THEMES } from "../theme-utils";

const styles = (page: string) => page.slice(page.indexOf("<style>"), page.indexOf("</style>"));

/** The page with a theme on it: a stand-in, as the tests run without one. */
function use(name: string) {
  const set = new Map<string, string>();
  const style = { setProperty: (key: string, value: string) => set.set(key, value), removeProperty: (key: string) => set.delete(key) };
  vi.stubGlobal("document", { documentElement: { style, dataset: {} } });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (key: string) => set.get(key) ?? "" }));
  applyTheme(BUILT_IN_THEMES.find((theme) => theme.name === name)!);
}

describe("the published page", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("marks links, highlights and spoilers with lines in a theme of two colors", () => {
    use("E-Ink Light");
    const css = styles(generatePublishHTML("==🔴red== and ||hidden||", "Note"));
    expect(css).toContain("--bg: #ffffff;");
    expect(css).toContain("--text: #000000;");
    expect(css).toContain("a { text-decoration: underline; }");
    expect(css).toContain(".md-spoiler { background: var(--text); }");
    // The later rule wins, so the lines have to come after the tints.
    expect(css.lastIndexOf("mark.md-highlight-red {")).toBeGreaterThan(css.lastIndexOf("color-mix("));
  });

  it("keeps its tints in every other theme", () => {
    use("GitHub Light");
    const css = styles(generatePublishHTML("==🔴red==", "Note"));
    expect(css).toContain("mark.md-highlight-red { background: color-mix(in srgb, var(--hl-red) 30%, transparent); }");
    expect(css).toContain("--hl-red: #e93147;");
    expect(css).not.toContain("a { text-decoration: underline; }");
  });
});
