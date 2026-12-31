/**
 * Colored highlights (issue 87), written as Obsidian 1.14 writes them: a color
 * emoji right after the opening `==`, as in `==🔴Important==`. A highlight
 * without one is yellow. The emoji is part of the
 * note and stays in the file; only where the note is drawn is it left out.
 *
 * Everything that reads or changes a highlight goes through this file: the
 * live renderer, `markdownToHTML` (publish, PDF, embedded notes, canvas
 * cards), slides, the color picker and the suggestions after `==`.
 */

import { LINK_TEXT } from "./link-text";

export type HighlightColorId = "red" | "orange" | "yellow" | "green" | "blue" | "purple" | "brown" | "black" | "white";

export interface HighlightColor {
  id: HighlightColorId;
  emoji: string;
  label: string;
}

/**
 * Obsidian's six, in its order, and three of our own (issue 140). Obsidian
 * draws those three as a plain highlight with the emoji in it. An emoji is
 * two UTF-16 code units, except black and white, which are one.
 */
export const HIGHLIGHT_COLORS: readonly HighlightColor[] = [
  { id: "red", emoji: "\u{1F534}", label: "Red" },
  { id: "orange", emoji: "\u{1F7E0}", label: "Orange" },
  { id: "yellow", emoji: "\u{1F7E1}", label: "Yellow" },
  { id: "green", emoji: "\u{1F7E2}", label: "Green" },
  { id: "blue", emoji: "\u{1F535}", label: "Blue" },
  { id: "purple", emoji: "\u{1F7E3}", label: "Purple" },
  { id: "brown", emoji: "\u{1F7E4}", label: "Brown" },
  { id: "black", emoji: "\u{26AB}", label: "Black" },
  { id: "white", emoji: "\u{26AA}", label: "White" },
];

/**
 * What each color looks like on a light page and on a dark one: the first six
 * are Obsidian's default colors (issue 185), the same in every theme. Mixed
 * into the page by `HIGHLIGHT_STRENGTH`.
 */
export const HIGHLIGHT_PALETTE: Record<"light" | "dark", Record<HighlightColorId, string>> = {
  light: {
    red: "#e93147", orange: "#ec7500", yellow: "#e0ac00", green: "#08b94e", blue: "#086ddd", purple: "#7852ee",
    brown: "#a9704a", black: "#000000", white: "#ffffff",
  },
  dark: {
    red: "#fb464c", orange: "#e9973f", yellow: "#e0de71", green: "#44cf6e", blue: "#027aff", purple: "#a882ff",
    brown: "#a9704a", black: "#000000", white: "#ffffff",
  },
};

/** How much of the color there is in a highlight. The styles say it again; black and white have less there. */
export const HIGHLIGHT_STRENGTH = 0.3;

const VARIATION_SELECTOR = "\uFE0F";

/**
 * The color a highlight's text starts with, and how many code units the emoji
 * takes (with a variation selector after it, if one was typed). A highlight
 * that holds nothing but the emoji has no color: it would be drawn empty.
 */
export function leadingColor(inner: string): { color: HighlightColor; length: number } | null {
  for (const color of HIGHLIGHT_COLORS) {
    if (!inner.startsWith(color.emoji)) continue;
    let length = color.emoji.length;
    if (inner.startsWith(VARIATION_SELECTOR, length)) length += VARIATION_SELECTOR.length;
    if (length >= inner.length) return null;
    return { color, length };
  }
  return null;
}

export interface FoundHighlight {
  /** Where the opening `==` starts, in the text searched. */
  from: number;
  /** Just after the closing `==`. */
  to: number;
  color: HighlightColor | null;
  /** Where the shown text starts: after the `==` and the emoji, if any. */
  textFrom: number;
  /** Where the shown text ends: at the closing `==`. */
  textTo: number;
}

/** An address on its own, up to the `==` that ends the highlight around it. */
const ADDRESS = "https?:\\/\\/(?:[^\\s=<>\"]|=(?!=))+";
/** What may hold a `=` in a highlight: a link, whose address often does (issue 135). */
const LINK = new RegExp(`\\[\\[[^\\]\\n]*\\]\\]|\\[${LINK_TEXT}\\]\\([^()\\n]*(?:\\([^()\\n]*\\)[^()\\n]*)*\\)|${ADDRESS}`, "y");
/** The same in HTML, where a markdown link is a tag by now. */
const LINK_IN_HTML = new RegExp(`<[^>]*>|\\[\\[[^\\]<>\\n]*\\]\\]|${ADDRESS}`, "y");

/**
 * Where the text of a highlight that opens at `open` ends: at its closing
 * `==`. Null when it opens none: when there is nothing in it, or a `=`
 * outside a link, or a line's end, comes first.
 */
function closingMarks(text: string, open: number, link: RegExp): number | null {
  let at = open + 2;
  while (at < text.length) {
    const ch = text[at];
    if (ch === "=") return at > open + 2 && text[at + 1] === "=" ? at : null;
    if (ch === "\n") return null;
    if (ch === "[" || ch === "h" || ch === "<") {
      link.lastIndex = at;
      const found = link.exec(text);
      if (found) {
        at += found[0].length;
        continue;
      }
    }
    at++;
  }
  return null;
}

/** Every highlight in a piece of text, left to right. */
export function findHighlights(text: string): FoundHighlight[] {
  const found: FoundHighlight[] = [];
  let from = text.indexOf("==");
  while (from !== -1) {
    const textTo = closingMarks(text, from, LINK);
    if (textTo === null) {
      from = text.indexOf("==", from + 1);
      continue;
    }
    const lead = leadingColor(text.slice(from + 2, textTo));
    found.push({
      from,
      to: textTo + 2,
      color: lead?.color ?? null,
      textFrom: from + 2 + (lead?.length ?? 0),
      textTo,
    });
    from = text.indexOf("==", textTo + 2);
  }
  return found;
}

/** The highlight a position is in or touches, on one line of text. */
export function highlightAt(text: string, pos: number): FoundHighlight | null {
  return findHighlights(text).find((h) => pos >= h.from && pos <= h.to) ?? null;
}

/** The class list for a `<mark>`, which the app's and publish's CSS color. */
export function markClass(color: HighlightColor | null): string {
  return color ? `md-highlight md-highlight-${color.id}` : "md-highlight";
}

/**
 * Turns the highlights in HTML that markdown was already turned into, by
 * `markdownToHTML` or the slides, into `<mark>` elements.
 *
 * Earlier steps have made tags by then, so a `==` inside a tag (a link's
 * address) or inside inline code is not a highlight's edge. The text is
 * escaped already; the emoji are not touched by escaping.
 */
export function highlightsToHtml(html: string): string {
  const shielded: [number, number][] = [];
  const shield = /<code\b[^>]*>[\s\S]*?<\/code>|<[^>]*>/g;
  let s: RegExpExecArray | null;
  while ((s = shield.exec(html)) !== null) shielded.push([s.index, s.index + s[0].length]);
  const inShield = (pos: number) => shielded.some(([a, b]) => pos >= a && pos < b);

  let out = "";
  let last = 0;
  let from = html.indexOf("==");
  while (from !== -1) {
    // As in the editor, no `=` inside, except within a link or the tags made
    // already (a link's `href="…"`).
    const textTo = inShield(from) ? null : closingMarks(html, from, LINK_IN_HTML);
    if (textTo === null || inShield(textTo)) {
      // Not an edge: look again from just after this `=`, so a real
      // highlight that starts inside this one is still found.
      from = html.indexOf("==", from + 1);
      continue;
    }
    const inside = html.slice(from + 2, textTo);
    const lead = leadingColor(inside);
    out += html.slice(last, from) + `<mark class="${markClass(lead?.color ?? null)}">${lead ? inside.slice(lead.length) : inside}</mark>`;
    last = textTo + 2;
    from = html.indexOf("==", last);
  }
  return out + html.slice(last);
}

/** A change to make to the editor's text, in document positions. */
export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

export interface HighlightEdit {
  changes: TextChange[];
  /** Where the selection goes afterwards, in positions after the changes. */
  anchor: number;
  head: number;
}

/**
 * What picking a color does, on the line the selection is on.
 *
 * Inside a highlight the color is swapped (`null` takes the color away), so
 * picking blue in `==🔴x==` gives `==🔵x==`, never a highlight in a highlight.
 * Elsewhere the selection is highlighted in that color, or, with nothing
 * selected, an empty highlight is put in with the cursor in it.
 *
 * `lineText` is the line the selection starts on, which begins at `lineFrom`.
 * A selection over more than one line is highlighted up to the line's end.
 * In code, where `a == b` is no highlight, `inCode` makes it look at none.
 */
export function pickColor(
  lineText: string,
  lineFrom: number,
  selFrom: number,
  selTo: number,
  color: HighlightColor | null,
  inCode = false,
): HighlightEdit {
  const lineTo = lineFrom + lineText.length;
  const inside = inCode ? null : highlightAt(lineText, selFrom - lineFrom);
  const emoji = color?.emoji ?? "";
  if (inside && selTo <= lineFrom + inside.to) {
    const colorFrom = lineFrom + inside.from + 2;
    const colorTo = lineFrom + inside.textFrom;
    const shift = emoji.length - (colorTo - colorFrom);
    const keep = (pos: number) => (pos >= colorTo ? pos + shift : pos <= colorFrom ? pos : colorFrom + emoji.length);
    return {
      changes: [{ from: colorFrom, to: colorTo, insert: emoji }],
      anchor: keep(selFrom),
      head: keep(selTo),
    };
  }
  const to = Math.min(selTo, lineTo);
  const selected = lineText.slice(selFrom - lineFrom, to - lineFrom);
  const open = "==" + emoji;
  return {
    changes: [{ from: selFrom, to, insert: open + selected + "==" }],
    anchor: selFrom + open.length,
    head: selFrom + open.length + selected.length,
  };
}

/** Takes away the highlight the selection is in: its `==` marks and its color. */
export function removeHighlight(lineText: string, lineFrom: number, selFrom: number, selTo: number): HighlightEdit | null {
  const inside = highlightAt(lineText, selFrom - lineFrom);
  if (!inside || selTo > lineFrom + inside.to) return null;
  const openFrom = lineFrom + inside.from;
  const openTo = lineFrom + inside.textFrom;
  const closeFrom = lineFrom + inside.textTo;
  const removed = openTo - openFrom;
  // A position in the opening marks goes to where they were; one in the
  // closing marks goes to the end of the text.
  const keep = (pos: number) => (pos <= openTo ? openFrom : Math.min(pos, closeFrom) - removed);
  return {
    changes: [
      { from: openFrom, to: openTo, insert: "" },
      { from: closeFrom, to: closeFrom + 2, insert: "" },
    ],
    anchor: keep(selFrom),
    head: keep(selTo),
  };
}

/**
 * Whether the `==` just typed before `column` opens a highlight, so the
 * colors are worth offering. Not when it closes one, not in `===`, not in
 * inline code still being typed, and not when it is all there is on the line
 * under a line of text, where `==` is a heading's underline.
 */
export function opensHighlight(lineText: string, column: number, lineAboveHasText: boolean): boolean {
  const before = lineText.slice(0, column);
  if (!before.endsWith("==")) return false;
  if (before.endsWith("===") || lineText[column] === "=") return false;
  const prior = before.slice(0, -2);
  if (!prior.trim() && lineAboveHasText) return false;
  // Inside inline code whose closing backtick is not typed yet.
  if ((prior.match(/`/g)?.length ?? 0) % 2 === 1) return false;
  // A `==` left open before this one means this one closes it.
  return !prior.replace(/==[^=\n]+==/g, "").includes("==");
}
