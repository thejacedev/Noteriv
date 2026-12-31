import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const app = path.resolve(__dirname, "../../app");
const read = (file: string) => readFileSync(path.join(app, file), "utf8").replace(/\r\n/g, "\n");
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the styles of a theme with two colors", () => {
  it("are up to date with the app's own (else run: node scripts/two-color-css.mjs)", async () => {
    const script = path.resolve(__dirname, "../../../scripts/two-color-css.mjs");
    const { twoColorCss } = (await import(/* @vite-ignore */ script)) as { twoColorCss: () => string };
    expect(read("two-color.generated.css") === twoColorCss().replace(/\r\n/g, "\n")).toBe(true);
  });

  it.each(["two-color.generated.css", "two-color.css"])("%s has no third color, nothing see-through and no shadow", (file) => {
    // The one that is not quite solid is the selection: WebKit lightens a solid one.
    const css = withoutComments(read(file)).replace(/url\("[^"]*"\)/g, "url()").replaceAll("color-mix(in srgb, var(--two-ink) 99.9%, transparent)", "ink");
    expect(css.match(/rgba?\([^)]*\)|hsla?\([^)]*\)|color-mix(?!"\])|\w*-gradient\(/g) ?? []).toEqual([]);
    expect((css.match(/#[0-9a-f]{3,8}\b/gi) ?? []).filter((c) => !/^#(?:000|fff)$/i.test(c))).toEqual([]);
    for (const [, value] of css.matchAll(/[{;\s]opacity:\s*([^;!}]+)/g)) expect(["0", "1"]).toContain(value.trim());
    for (const [, value] of css.matchAll(/(?:box|text)-shadow:\s*([^;!}]+)/g)) expect(value.trim()).toBe("none");
  });

  it.each(["two-color.generated.css", "two-color.css"])("%s changes nothing in other themes", (file) => {
    const selectors = withoutComments(read(file)).match(/[^{}]+(?=\{)/g) ?? [];
    expect(selectors.length).toBeGreaterThan(20);
    for (const part of selectors.filter((s) => !s.trim().startsWith("@"))) {
      for (const line of part.trim().split(/,\n/)) expect(line.trim()).toMatch(/^html\[data-two-color/);
    }
  });
});
