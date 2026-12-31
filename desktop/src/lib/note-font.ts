/**
 * The font a note asks for in its `font` property (issue 191): one name, or a
 * list of them in the order they are tried. It takes the place of the "Text
 * font" setting for that note; what none of its fonts has comes from the
 * setting's. Code keeps the code font.
 */
import type { CSSProperties } from "react";
import { parse } from "yaml";
import { MAX_FALLBACKS, plainFontName } from "./font-stacks";
import { splitFrontmatter } from "./frontmatter-block";

export const FONT_PROPERTY = "font";

const PROPERTY_LINE = /^(["']?)font\1[ \t]*:/m;

let last: { yaml: string; fonts: string[] } = { yaml: "", fonts: [] };

function fontsInYaml(yaml: string): string[] {
  let value: unknown;
  try {
    value = (parse(yaml) as Record<string, unknown> | null)?.[FONT_PROPERTY];
  } catch {
    return [];
  }
  const names = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  return names
    .filter((name): name is string => typeof name === "string")
    .map(plainFontName)
    .filter(Boolean)
    .slice(0, MAX_FALLBACKS + 1);
}

/** The fonts a note names, the first one first. */
export function noteFonts(content: string): string[] {
  if (!content.startsWith("---")) return [];
  const yaml = splitFrontmatter(content)?.yaml;
  if (!yaml || !PROPERTY_LINE.test(yaml)) return [];
  // Asked for again with every letter that is typed below the properties.
  if (yaml !== last.yaml) last = { yaml, fonts: fontsInYaml(yaml) };
  return last.fonts;
}

/** The kinds of font that are not a name, as the settings call them. */
const KINDS = new Map([
  ["serif", "ui-serif, Georgia, 'Noto Serif', serif"],
  ["sans-serif", "sans-serif"],
  ["system", "system-ui"],
]);

/**
 * The note's fonts as a list for a style, without what comes behind them. Null
 * when it names none. `codeFont` is what stands for `font: monospace`.
 */
export function noteFontList(content: string, codeFont = "var(--editor-font)"): string | null {
  const fonts = noteFonts(content).map((name) => {
    const kind = name.toLowerCase();
    return kind === "mono" || kind === "monospace" ? codeFont : KINDS.get(kind) ?? `'${name}'`;
  });
  return fonts.length > 0 ? fonts.join(", ") : null;
}

/**
 * What the element around a note's text sets for the note's font. The
 * settings' own list is `--base-text-font` (`applySettings`), so this does not
 * change when they do.
 */
export function noteFontValue(content: string): string | null {
  const list = noteFontList(content);
  return list && `${list}, var(--base-text-font)`;
}

/** The same as a `style`. Nothing for a note without a font of its own. */
export function noteFontStyle(content: string): CSSProperties | undefined {
  const value = noteFontValue(content);
  return value ? ({ "--text-font": value } as CSSProperties) : undefined;
}
