/**
 * Writing and reading `[text](address)`, for the link dialog (issue 133).
 *
 * What is written here is read back by the pattern the notes are drawn with,
 * so whatever is typed in the dialog comes out as one link.
 */
import { parseDestination } from "./link-resolve";

// The addresses below take each stretch without parentheses in one step. A
// picture stored in the note (issue 169) is an address of a million
// characters, and WebKit gives up on a pattern that takes one at a time.

/** A picture, `![text](address)`, whose brackets are its own. */
const PICTURE = String.raw`!\[[^\]\n]*\]\((?=[^)])[^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)`;

/**
 * A link's text, as a pattern: up to its `]`. A bracket behind a backslash is
 * part of the text, and is shown without the backslash. A picture can be the
 * text, or a part of it: a click on it then opens the link (issue 144).
 */
export const LINK_TEXT = String.raw`(?:${PICTURE}|\\[[\]]|\\(?![[\]])|[^\]\\])+`;

/** The text between `](` and `)`: an address can hold one level of parentheses, such as `/article-(mcp)`. */
const DESTINATION = String.raw`(?=[^)])[^()]*(?:\([^()]*\)[^()]*)*`;

/** A markdown link, and not a picture. A function, since a pattern with the `g` flag remembers where it stopped. */
export const linkPattern = () => new RegExp(String.raw`(?<!!)\[(${LINK_TEXT})\]\((${DESTINATION})\)`, "g");

/** A link's text as it is shown. */
export function shownLinkText(text: string): string {
  return text.replace(/\\([[\]])/g, "$1");
}

/** A name on the web written without `https://`. `Plan.md` is a note, so only endings no file has are taken. */
const WEB_NAME = /^(?:www\.[^\s/]+|(?:[a-z0-9-]+\.)+(?:com|org|net|edu|gov|io|dev|info))(?=[/?#:]|$)/i;
const MAIL_ADDRESS = /^[^\s@/:]+@[^\s@/:]+\.[a-z]{2,}$/i;

/** What was typed as an address, as a link holds it. */
export function linkAddress(typed: string): string {
  const address = typed.trim().replace(/^<(.*)>$/, "$1").replace(/[\r\n]+/g, "");
  const whole = WEB_NAME.test(address) ? `https://${address}` : MAIL_ADDRESS.test(address) ? `mailto:${address}` : address;
  // What would end the address too early is written in its encoded form.
  const encoded = whole.replace(/[\s<>"|]/g, (ch) => encodeURIComponent(ch));
  return new RegExp(`^${DESTINATION}$`).test(encoded)
    ? encoded
    : encoded.replace(/[()]/g, (ch) => (ch === "(" ? "%28" : "%29"));
}

/** A link's text as it is written: its own brackets get a backslash, those of a picture in it do not. */
function escapedLinkText(shown: string): string {
  return shown
    .split(new RegExp(`(${PICTURE})`))
    .map((part, i) => (i % 2 === 1 ? part : part.replace(/[[\]]/g, "\\$&")))
    .join("");
}

/** The link for what was typed, or null when there is no address. With no text, the address is the text. */
export function markdownLink(text: string, address: string): string | null {
  const to = linkAddress(address);
  if (!to) return null;
  const shown = (text.trim() || address.trim()).replace(/\s*[\r\n]+\s*/g, " ");
  return `[${escapedLinkText(shown)}](${to})`;
}

export interface LinkDraft {
  /** The part of the line the link takes the place of. */
  from: number;
  to: number;
  text: string;
  address: string;
  /** A title behind the address, as written: it is kept. */
  title: string;
  /** The cursor is in a link that is there already. */
  existing: boolean;
}

/**
 * What the dialog starts with, for a selection in a text: the link the
 * selection is in, or else the selected words, or the selected address.
 */
export function linkDraft(line: string, lineFrom: number, selFrom: number, selTo: number, selected: string): LinkDraft {
  for (const match of line.matchAll(linkPattern())) {
    const from = lineFrom + match.index;
    const to = from + match[0].length;
    if (selFrom < from || selTo > to) continue;
    // At either end with nothing selected, the cursor is beside the link, not in it.
    if (selFrom === selTo && (selFrom === from || selFrom === to)) continue;
    const parts = parseDestination(match[2]);
    const address = parts.path + parts.fragment;
    const end = parts.from + address.length;
    return {
      from,
      to,
      text: shownLinkText(match[1]),
      address,
      // From the blank before a title; what closes a `<address>` goes with it.
      title: match[2].slice(end).replace(/^>/, "").trimEnd(),
      existing: true,
    };
  }
  // The blanks around the words stay where they are, and so does the line break
  // that three clicks select along with a line.
  const words = selected.trim();
  const from = selFrom + selected.length - selected.trimStart().length;
  const isAddress = /^(?:https?:\/\/|mailto:|www\.)\S+$/i.test(words);
  return {
    from,
    to: from + words.length,
    text: isAddress ? "" : words.replace(/\s*[\r\n]+\s*/g, " "),
    address: isAddress ? words : "",
    title: "",
    existing: false,
  };
}

/** The link to write for a draft, or null when there is no address. `line` is the line it goes in. */
export function linkFor(draft: LinkDraft, text: string, address: string, line: string): string | null {
  // An address that was left alone stays as it is written.
  const written = draft.existing && address === draft.address && /^[^\s<>()]*$/.test(address);
  const link = markdownLink(text, address);
  if (link === null) return null;
  const shown = link.slice(0, link.lastIndexOf("](") + 2);
  const to = written ? address : linkAddress(address);
  const whole = `${shown}${to}${draft.title})`;
  // In a table a bar in the text would start another cell.
  return /^\s*\|/.test(line) ? whole.replace(/(?<!\\)\|/g, "\\|") : whole;
}
