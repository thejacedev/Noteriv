import { frontmatterLineCount } from "./frontmatter-block";
import { linkPattern } from "./link-text";

/**
 * Table of Contents utilities for auto-generating and updating TOC in markdown.
 */

export interface TocEntry {
  level: number;
  text: string;
  /** What a web link to the heading says after the "#". No two headings of a note share one. */
  slug: string;
  line: number;
}

/** Extract headings from markdown content */
export function extractHeadings(content: string, minLevel: number = 1, maxLevel: number = 6): TocEntry[] {
  const lines = content.split("\n");
  const headings: TocEntry[] = [];
  // Every slug given out so far, with how many numbered ones came from it.
  const slugs = new Map<string, number>();
  let inCodeBlock = false;
  // The properties block is YAML: a "# comment" in it is not a heading.
  const firstLine = frontmatterLineCount(content);

  for (let i = firstLine; i < lines.length; i++) {
    const line = lines[i];

    // Toggle code block state
    if (line.match(/^```/) || line.match(/^~~~/)) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    const match = line.match(/^(#{1,6})\s+(.+)/);
    if (!match) continue;

    const level = match[1].length;
    const text = match[2].trim();

    // A slug that is taken gets a number. Headings of every level count, also
    // those that are left out below: they take their slugs on the page too.
    const base = slugify(text);
    let slug = base;
    while (slugs.has(slug)) {
      const count = (slugs.get(base) ?? 0) + 1;
      slugs.set(base, count);
      slug = `${base}-${count}`;
    }
    slugs.set(slug, 0);

    if (level < minLevel || level > maxLevel) continue;
    headings.push({ level, text, slug, line: i + 1 });
  }

  return headings;
}

/** A heading as a page shows it, as far as its slug can tell: the rest of the markup is punctuation, which a slug drops. */
export function shownHeading(text: string): string {
  return text
    .replace(/\s+#+\s*$/, "") // closing hashes: "## Title ##"
    .replace(linkPattern(), "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // a picture has no text
    .replace(/\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, "$1")
    .replace(/<\/?[a-z][a-z0-9-]*(?:\s[^>]*)?\/?>/gi, "")
    // Code is as written. An underscore inside a word, or behind a backslash, is not markup.
    // This runs with every key typed, so one that is never closed is not looked for all the way.
    .replace(/(`+)[^`]*\1|(?<![\p{L}\p{N}_\\])(_{1,3})(?![\s_])(.{1,200}?)(?<![\s_\\])\2(?![\p{L}\p{N}_])/gu, (all, code, _marks, inner) =>
      code ? all : inner
    );
}

/**
 * The slug of a heading, from its text as written: what a web link to it says
 * after the "#", as in `[text](#far-away)` for "## Far away". Made the way
 * GitHub makes it: lower case, only letters, digits, "-" and "_" kept, and a
 * hyphen for each space, so "Pros & cons" is `pros--cons`.
 */
export function slugify(text: string): string {
  return shownHeading(text)
    .toLowerCase()
    .replace(/[^\p{Alphabetic}\p{M}\p{Nd}\p{Pc} -]/gu, "")
    .replace(/ /g, "-");
}

/** Generate a table of contents as markdown */
export function generateTocMarkdown(headings: TocEntry[], ordered: boolean = false): string {
  if (headings.length === 0) return "";

  const minLevel = Math.min(...headings.map((h) => h.level));
  const lines: string[] = [];

  for (const h of headings) {
    const indent = "  ".repeat(h.level - minLevel);
    const bullet = ordered ? "1." : "-";
    lines.push(`${indent}${bullet} [${h.text}](#${h.slug})`);
  }

  return lines.join("\n");
}

/** Generate a full TOC block with markers for auto-updating */
export function generateTocBlock(content: string, minLevel: number = 1, maxLevel: number = 6): string {
  const headings = extractHeadings(content, minLevel, maxLevel);
  const toc = generateTocMarkdown(headings);
  return `<!-- toc -->\n${toc}\n<!-- /toc -->`;
}

/** Insert [TOC] placeholder at a position */
export function insertTocPlaceholder(): string {
  return "[TOC]";
}

/**
 * Update existing <!-- toc --> blocks in content.
 * Returns the updated content string.
 */
export function updateTocBlocks(content: string, minLevel: number = 1, maxLevel: number = 6): string {
  const tocRegex = /<!-- toc -->\n[\s\S]*?\n<!-- \/toc -->/g;

  if (!tocRegex.test(content)) return content;

  const headings = extractHeadings(content, minLevel, maxLevel);
  const toc = generateTocMarkdown(headings);
  const replacement = `<!-- toc -->\n${toc}\n<!-- /toc -->`;

  return content.replace(/<!-- toc -->\n[\s\S]*?\n<!-- \/toc -->/g, replacement);
}

/** Check if content has a TOC block that needs updating */
export function hasTocBlock(content: string): boolean {
  return /<!-- toc -->/.test(content);
}

/**
 * Render [TOC] placeholder into HTML for the preview.
 * Returns HTML string for the table of contents.
 */
export function renderTocHTML(content: string, minLevel: number = 1, maxLevel: number = 6): string {
  const headings = extractHeadings(content, minLevel, maxLevel);
  if (headings.length === 0) return "";

  const minH = Math.min(...headings.map((h) => h.level));
  const items = headings.map((h) => {
    const indent = (h.level - minH) * 16;
    return `<li style="margin-left:${indent}px"><a href="#${h.slug}" style="color:#89b4fa;text-decoration:none">${escapeHtml(h.text)}</a></li>`;
  }).join("\n");

  return `<nav class="toc-block" style="background:#313244;border:1px solid #45475a;border-radius:8px;padding:12px 16px;margin:8px 0">
<div style="font-size:11px;font-weight:600;color:#a6adc8;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:8px">Table of Contents</div>
<ul style="list-style:none;padding:0;margin:0;font-size:13px;line-height:1.8">
${items}
</ul>
</nav>`;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
