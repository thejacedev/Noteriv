/** The colors of Mermaid diagrams, taken from the theme of the app. */

import { BUILT_IN_THEMES, luminance, type ThemeColors } from "./theme-utils";

type Variables = Record<string, unknown>;

/** Reads a color of the app by its CSS name, such as `--accent`. */
type Read = (name: string) => string;

export interface MermaidTheme {
  theme: "dark" | "base";
  themeVariables: Variables;
}

const slot = (name: string) => name.slice(2).replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase()) as keyof ThemeColors;

/**
 * Mermaid works most of its colors out itself, for a dark page or for a light
 * one. Drawn for the wrong one, the text of a sequence diagram is nearly the
 * color of the page.
 */
export function mermaidTheme(readColor: Read): MermaidTheme {
  // Until a theme is set, the page has only some of the colors, and Mermaid
  // draws nothing at all when one is empty.
  const read: Read = (name) => readColor(name) || BUILT_IN_THEMES[0].colors[slot(name)];
  // Dark also where a theme writes its colors in a way that cannot be compared.
  const dark = luminance(read("--bg-primary")) <= luminance(read("--text-primary"));
  const themeVariables: Variables = {
    darkMode: dark,
    primaryColor: read("--bg-tertiary"),
    primaryTextColor: read("--text-primary"),
    primaryBorderColor: read("--accent"),
    lineColor: read("--text-muted"),
    secondaryColor: read("--border"),
    tertiaryColor: read("--bg-primary"),
    background: read("--bg-primary"),
    mainBkg: read("--bg-tertiary"),
    nodeBorder: read("--accent"),
    clusterBkg: read("--bg-secondary"),
    clusterBorder: read("--border"),
    titleColor: read("--text-primary"),
    edgeLabelBackground: read("--bg-secondary"),
    nodeTextColor: read("--text-primary"),
  };
  if (dark) return { theme: "dark", themeVariables };
  const slices = ["--blue", "--green", "--yellow", "--mauve", "--peach", "--teal", "--pink", "--red"];
  slices.forEach((name, i) => (themeVariables[`pie${i + 1}`] = read(name)));
  return { theme: "base", themeVariables };
}

const LINE = /text|title|label|border|line|stroke|grid|signal|arrow|edge|point|curve|axis|palette|gradient|graticule|link|transition|relation|^git\d|^cScale(?:Peer|Inv)|^surfacePeer|^specialState|^innerEnd/i;
const NOT_LINE = /background|bkg|^gitBranchLabel|^gitInv|^sequenceNumber/i;
const NO_COLOR = /font|width|size|radius/i;

/** All of Mermaid's own colors, as it worked them out, in the two that a theme has. */
export function twoColorVariables(all: Variables, ink: string, paper: string): Variables {
  const out: Variables = {};
  for (const [name, value] of Object.entries(all)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      out[name] = twoColorVariables(value as Variables, ink, paper);
    } else if (/opacity/i.test(name)) {
      out[name] = "1";
    } else if (typeof value === "string" && /shadow/i.test(name)) {
      out[name] = "none";
    } else if (typeof value !== "string" || NO_COLOR.test(name)) {
      out[name] = value;
    } else if (/^pie\d+$/.test(name)) {
      out[name] = `url(#twoColor${((Number(name.slice(3)) - 1) % SLICES.length) + 1})`;
    } else {
      out[name] = /^innerEnd/.test(name) || (LINE.test(name) && !NOT_LINE.test(name)) ? ink : paper;
    }
  }
  return out;
}

/** What a slice of a pie is filled with, so that it can be found in the legend. */
const SLICES = [
  "",
  '<path d="M0 8L8 0M-2 2L2 -2M6 10L10 6" stroke-width="1.5"/>',
  '<circle cx="4" cy="4" r="1.5" stroke="none" class="dot"/>',
  '<path d="M0 4H8" stroke-width="2"/>',
  '<path d="M0 4H8M4 0V8" stroke-width="1"/>',
  '<path d="M4 0V8" stroke-width="3"/>',
];

export function withSlicePatterns(svg: string, ink: string, paper: string): string {
  if (!svg.includes("#twoColor")) return svg;
  const patterns = SLICES.map(
    (lines, i) =>
      `<pattern id="twoColor${i + 1}" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="${paper}"/><g stroke="${ink}" fill="none">${lines.replace('class="dot"', `fill="${ink}"`)}</g></pattern>`,
  ).join("");
  return svg.replace(/<svg[^>]*>/, (tag) => `${tag}<defs>${patterns}</defs>`);
}
