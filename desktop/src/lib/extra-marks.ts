/**
 * Two marks that are not part of Markdown and are off until they are turned
 * on in Settings > Editor: spoilers, `||hidden||` (issue 158), and underline,
 * `++text++` (issue 159).
 *
 * Everything that draws them goes through this file: the live renderer,
 * `markdownToHTML` (publish, PDF, embedded notes, canvas cards) and slides.
 * While a mark is off, its text is drawn exactly as it is written.
 *
 * Settings are applied to the whole window at once (`applySettings`), so
 * which marks are on is kept here for every note that is open.
 */

export interface ExtraMarks {
  spoilers: boolean;
  underline: boolean;
}

let on: ExtraMarks = { spoilers: false, underline: false };
const listeners = new Set<() => void>();

/** The marks that are on. The same object until one of them changes. */
export function extraMarks(): ExtraMarks {
  return on;
}

export function setExtraMarks(next: { spoilers: unknown; underline: unknown }) {
  const spoilers = next.spoilers === true;
  const underline = next.underline === true;
  if (spoilers === on.spoilers && underline === on.underline) return;
  on = { spoilers, underline };
  for (const listener of [...listeners]) listener();
}

/** Calls `listener` whenever one of the settings changes. Returns the call that stops it. */
export function onExtraMarksChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Runs `draw` with both marks off, for text that is not a note: an answer in
 * the AI chat writes `a || b` and `i++` and means just that.
 */
export function withoutExtraMarks<T>(draw: () => T): T {
  const before = on;
  on = { spoilers: false, underline: false };
  try {
    return draw();
  } finally {
    on = before;
  }
}

export type ExtraMark = "||" | "++";

export interface FoundMark {
  /** Where the opening mark starts, in the text searched. */
  from: number;
  /** Just after the closing mark. */
  to: number;
  textFrom: number;
  textTo: number;
}

/**
 * An address on its own. It ends before a mark that could be the closing one,
 * so `++https://a.b++` is an underlined address, and the `++` in
 * `https://a.b/c++/d` is part of the address.
 */
const address = (mark: ExtraMark) => {
  const pair = mark === "||" ? "\\|\\|" : "\\+\\+";
  return `https?:\\/\\/(?:(?!${pair}(?![A-Za-z0-9/]))[^\\s<>"])+`;
};
const CODE = "(`+)(?!`)[^\\n]*?[^`]\\1(?!`)";
const MATH = "(?<!\\$)\\$(?!\\$)[^$\\n]+\\$(?!\\$)";
const WIKILINK = "\\[\\[[^\\]\\n]*\\]\\]";
const LINK = "\\]\\([^()\\n]*(?:\\([^()\\n]*\\)[^()\\n]*)*\\)";
const TAG = "<\\/?[a-z][^<>]*>";

/**
 * What a mark cannot start or end in: code, math, a link's address, a tag.
 * The text of a link is not in here: it is drawn on its own.
 */
const shieldInNote = (mark: ExtraMark) => new RegExp([CODE, MATH, WIKILINK, LINK, TAG, address(mark)].join("|"), "gi");
/** The same in HTML, where markdown's code and links are elements by now. */
const shieldInHtml = (mark: ExtraMark) =>
  new RegExp([`<code\\b[^>]*>[\\s\\S]*?<\\/code>`, `<[^>]*>`, MATH, WIKILINK, address(mark)].join("|"), "gi");

function find(text: string, mark: ExtraMark, shield: RegExp, fits: (inside: string) => boolean): FoundMark[] {
  const char = mark[0];
  if (!text.includes(mark)) return [];
  const shielded = Array.from(text.matchAll(shield), (m) => [m.index, m.index + m[0].length] as const);
  let next = 0;

  // Where the mark stands on its own, with what it can do there.
  const places: { at: number; opens: boolean; closes: boolean }[] = [];
  for (let at = 0; at < text.length; ) {
    while (next < shielded.length && shielded[next][1] <= at) next++;
    if (next < shielded.length && at >= shielded[next][0]) {
      at = shielded[next][1];
      continue;
    }
    if (text[at] === "\n") {
      // A mark ends on the line it starts on.
      places.push({ at, opens: false, closes: false });
      at++;
      continue;
    }
    if (text[at] !== char) {
      at++;
      continue;
    }
    let end = at + 1;
    while (text[end] === char) end++;
    // Exactly two of them, and none behind a backslash: `+++` and `|||` are text.
    if (end - at === 2 && text[at - 1] !== "\\") {
      const before = text[at - 1] ?? " ";
      const after = text[end] ?? " ";
      // As in `C++` and `C++11`: a plus right behind a Latin letter or a digit
      // starts nothing, and one right before it ends nothing. Persian or
      // Chinese text around a mark is fine, as those join words without a space.
      const word = /[A-Za-z0-9]/;
      places.push({
        at,
        opens: !/\s/.test(after) && !(mark === "++" && word.test(before)),
        closes: !/\s/.test(before) && !(mark === "++" && word.test(after)),
      });
    }
    at = end;
  }

  const found: FoundMark[] = [];
  let open: number | null = null;
  for (const place of places) {
    if (text[place.at] === "\n") {
      open = null;
    } else if (open !== null && place.closes && fits(text.slice(open + 2, place.at))) {
      found.push({ from: open, to: place.at + 2, textFrom: open + 2, textTo: place.at });
      open = null;
    } else if (open === null && place.opens) {
      open = place.at;
    }
  }
  return found;
}

/** Every spoiler or underlined piece in a piece of a note's text, left to right. */
export function findMarks(text: string, mark: ExtraMark): FoundMark[] {
  return find(text, mark, shieldInNote(mark), () => true);
}

export const underlineHtml = (html: string) => `<u class="md-underline">${html}</u>`;

/** Covered until it is clicked: see `spoiler-clicks.ts`. */
export const spoilerHtml = (html: string) =>
  `<span class="md-spoiler" title="Click to show"><span class="md-spoiler-text">${html}</span></span>`;

/** For a published page, which has no script: a spoiler that can take the focus, and the page's CSS shows it while it has. */
export function spoilersForPage(html: string): string {
  return html.replace(/<span class="md-spoiler" title="Click to show">/g, '<span class="md-spoiler" tabindex="0" title="Click to show">');
}

/** Whether every tag that is opened in a piece of HTML is closed in it, and the other way around. */
function wholeTags(html: string): boolean {
  let depth = 0;
  for (const [, slash, name] of html.matchAll(/<(\/?)([a-z][a-z0-9]*)[^>]*>/gi)) {
    if (/^(?:br|img|hr|input|wbr|source)$/i.test(name)) continue;
    depth += slash ? -1 : 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

function replaceMarks(html: string, mark: ExtraMark, wrap: (inside: string) => string): string {
  let out = "";
  let last = 0;
  for (const m of find(html, mark, shieldInHtml(mark), wholeTags)) {
    out += html.slice(last, m.from) + wrap(html.slice(m.textFrom, m.textTo));
    last = m.to;
  }
  return out + html.slice(last);
}

/**
 * Draws the marks that are on in HTML that the rest of the markdown was
 * already turned into, by `markdownToHTML` or the slides.
 */
export function extraMarksToHtml(html: string): string {
  let result = html;
  if (on.underline) result = replaceMarks(result, "++", underlineHtml);
  if (on.spoilers) result = replaceMarks(result, "||", spoilerHtml);
  return result;
}

/**
 * Whether a line that starts with a spoiler could be taken for a row of a
 * table: `||hidden||` starts and ends with a bar, as a row does.
 */
export function startsWithSpoiler(line: string): boolean {
  return on.spoilers && line.startsWith("||") && findMarks(line, "||")[0]?.from === 0;
}

/** Whether a line has a bar that is not a spoiler's, as the head of a table has. */
export function hasTableBar(line: string): boolean {
  if (!on.spoilers || !line.includes("||")) return line.includes("|");
  let rest = "";
  let last = 0;
  for (const m of findMarks(line, "||")) {
    rest += line.slice(last, m.from);
    last = m.to;
  }
  return (rest + line.slice(last)).includes("|");
}
