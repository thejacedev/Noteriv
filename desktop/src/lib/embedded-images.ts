/**
 * Pictures that are stored in the note itself, as Base64:
 * `![alt](data:image/png;base64,iVBORw0…)` (issue 169).
 *
 * Such a picture is one word of up to millions of characters. It is no text
 * to count, to search or to send to an AI chat, and what looks for formatting
 * in it takes long and can find some: a picture's data may end in `==`, which
 * opens a highlight. A pattern that has to step back through so much text
 * runs out of room, and then WebKit finds nothing and Chromium throws. So
 * whatever works on a note's text puts the data aside first, with one of
 * these. They find the end of the data by looking ahead only.
 */

/** Data shorter than this is left alone. */
const SHORTEST = 64;

const ADDRESS = /data:image\/[\w.+-]+(?:;[\w.+-]+=[\w.+-]*)*;base64,/gi;
const NOT_DATA = /[^A-Za-z0-9+/]/g;

/** Where the data of each picture is in a text. */
export function imageDataIn(text: string): { from: number; to: number }[] {
  const found: { from: number; to: number }[] = [];
  if (!/;base64,/i.test(text)) return found;
  for (const match of text.matchAll(ADDRESS)) {
    const from = match.index + match[0].length;
    NOT_DATA.lastIndex = from;
    let to = NOT_DATA.exec(text)?.index ?? text.length;
    if (to - from < SHORTEST) continue;
    for (let padding = 0; padding < 2 && text[to] === "="; padding++) to++;
    found.push({ from, to });
  }
  return found;
}

/** The text with something else in the place of each picture's data. */
function replaceData(text: string, instead: (from: number, to: number) => string): string {
  let out = "";
  let done = 0;
  for (const { from, to } of imageDataIn(text)) {
    out += text.slice(done, from) + instead(from, to);
    done = to;
  }
  return done === 0 ? text : out + text.slice(done);
}

/** The text with `instead` in the place of each picture's data. */
export function withoutImageData(text: string, instead: string): string {
  return replaceData(text, () => instead);
}

/** The text without the addresses that hold a picture: what is left is what somebody wrote. */
export function withoutEmbeddedImages(text: string): string {
  const short = withoutImageData(text, OPEN);
  return short === text ? text : short.replace(new RegExp(ADDRESS.source + OPEN, "gi"), "");
}

/** Characters that no note has in this order: they stand around the number of the data that was put aside. */
const OPEN = "\uE16A";
const CLOSE = "\uE16B";
const MARK = new RegExp(`${OPEN}(\\d+)${CLOSE}`, "g");

/** A text whose pictures' data was put aside. */
export interface ShortText {
  /** The text with a short mark in the place of each picture's data. */
  short: string;
  /** Puts the data back into something that was made of the short text. */
  restore: (made: string) => string;
  /** Where a place in the short text is in the whole one. */
  position: (at: number) => number;
}

/** The text without its pictures' data, and the way back, or null when no picture is stored in it. */
export function imageDataAside(text: string): ShortText | null {
  const aside: string[] = [];
  /** Where each mark ends in the short text, and how much shorter the text is from there on. */
  const marks: { from: number; to: number; saved: number }[] = [];
  let saved = 0;
  const short = replaceData(text, (from, to) => {
    const mark = `${OPEN}${aside.push(text.slice(from, to)) - 1}${CLOSE}`;
    const at = from - saved;
    saved += to - from - mark.length;
    marks.push({ from: at, to: at + mark.length, saved });
    return mark;
  });
  if (aside.length === 0) return null;
  return {
    short,
    restore: (made) => (made.includes(OPEN) ? made.replace(MARK, (mark, at: string) => aside[Number(at)] ?? mark) : made),
    position: (at) => {
      let before = 0;
      for (const mark of marks) {
        if (at <= mark.from) break;
        // No place is inside the data: it is all of it or none.
        if (at < mark.to) return mark.from + before;
        before = mark.saved;
      }
      return at + before;
    },
  };
}

/** What `format` makes of a text, with each picture's data out of its way. The data comes back unchanged. */
export function withImageDataAside(text: string, format: (text: string) => string): string {
  const aside = imageDataAside(text);
  return aside ? aside.restore(format(aside.short)) : format(text);
}

/** How many bytes a picture's data stands for. */
export function imageDataBytes(length: number): number {
  return Math.floor((length * 3) / 4);
}
