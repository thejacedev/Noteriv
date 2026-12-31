/**
 * A note as the blocks a reader sees, and what the text becomes when some of
 * them are moved (issue 156).
 *
 * Lines are read the way the editor draws them, not the way a markdown parser
 * does: a list item owns what is indented under it, and a line back at the
 * margin ends the list. Everything here works on plain text, so it can be
 * tested without an editor. Lines are counted from 0.
 */

import { splitFrontmatter } from "./frontmatter-block";
import { isCommentFence } from "./comments";

export type BlockKind = "text" | "heading" | "rule" | "quote" | "table" | "code" | "math" | "comment" | "html" | "item";

export interface NoteBlock {
  kind: BlockKind;
  first: number;
  /** The last line, that of everything nested in it included. */
  last: number;
  /** For a list item, how many items it is nested in. 0 for everything else. */
  level: number;
  /** For a list item, which list it is in: its neighbours in the same one have the same number. 0 for everything else. */
  list: number;
  parent: NoteBlock | null;
  /** The items nested directly in a list item. */
  children: NoteBlock[];
}

export interface NoteBlocks {
  lines: readonly string[];
  /** The first line after the properties. */
  body: number;
  /** The outermost blocks, each item of a list being one of them. */
  roots: NoteBlock[];
  /** The line where code, math or a comment starts that is never closed, so that it runs to the end of the note. */
  open: number | null;
}

/** A note while it is read. */
interface Reading {
  lines: readonly string[];
  open: number | null;
  /** For an element's name, the line that each one of them ends on, by the line it starts. Read when first asked for. */
  elements: Map<string, Map<number, number>>;
  /** The last line with the end of a comment on it, or -1. */
  commentEnd: number | null;
}

interface Marker {
  indent: string;
  /** The columns the indent spans. */
  columns: number;
  /** `-`, `*`, `+`, or a number with what follows it. */
  text: string;
  number: number | null;
  /** What follows the number, or the bullet itself. */
  style: string;
  /** How far behind the start of the marker the item's text starts. */
  content: number;
  task: boolean;
}

const MARKER = /^([ \t]*)(?:([-*+])|(\d{1,9})([.)]))([ \t]+)(.*)$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const HEADING = /^#{1,6}\s/;
const FENCE = /^\s*(`{3,}|~{3,})/;
const QUOTE = /^ {0,3}>/;
const UNDERLINE = /^ {0,3}(?:-{2,}|=+)[ \t]*$/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const FOOTNOTE = /^\[\^[^\]\s]+\]:/;
const HTML_OPEN =
  /^\s*<(div|section|article|aside|nav|header|footer|main|figure|figcaption|details|summary|table|thead|tbody|tfoot|tr|th|td|ul|ol|li|dl|dt|dd|blockquote|pre|p|form|fieldset|iframe|video|audio|canvas|svg)[\s>]/i;

const isBlank = (line: string) => line.trim() === "";
const indentOf = (line: string) => line.slice(0, line.length - line.trimStart().length);
/** What closes code that starts with these marks. */
const fenceEnd = (fence: string) => new RegExp(`^\\s*${fence[0]}{${fence.length},}\\s*$`);

/** How many columns a line's indent spans, a tab reaching the next multiple of four. */
function columnsOf(line: string): number {
  let columns = 0;
  for (const ch of line) {
    if (ch === " ") columns += 1;
    else if (ch === "\t") columns += 4 - (columns % 4);
    else break;
  }
  return columns;
}

function markerOf(line: string): Marker | null {
  const match = MARKER.exec(line);
  if (!match || RULE.test(line)) return null;
  const [, indent, bullet, digits, delimiter, space, rest] = match;
  const text = bullet ?? digits + delimiter;
  return {
    indent,
    columns: columnsOf(line),
    text,
    number: digits === undefined ? null : Number(digits),
    style: bullet ?? delimiter,
    // Five spaces or more start code inside the item, behind the first of them.
    content: text.length + (space.length > 4 || space.includes("\t") ? 1 : space.length),
    task: bullet !== undefined && /^\[[ xX]\]\s/.test(rest),
  };
}

/**
 * The line each element of this name is closed on, others of the same name in
 * it counted, by the line that starts with it. One that is never closed itself
 * ends where the next one is, and is left out when there is none.
 *
 * Read once for the whole note: old HTML can have thousands of `<p>` and
 * `<li>` without an end, and the note is read again after every edit.
 */
function elementEnds(lines: readonly string[], tag: string): Map<number, number> {
  const mark = new RegExp(`<(/?)${tag}(?=[\\s/>]|$)`, "gi");
  const ends = new Map<number, number>();
  const open: { line: number; leads: boolean }[] = [];
  const closes: number[] = [];
  const never: number[] = [];
  lines.forEach((line, i) => {
    let leads = true;
    for (const [, slash] of line.matchAll(mark)) {
      if (slash) {
        closes.push(i);
        const own = open.pop();
        if (own?.leads) ends.set(own.line, i);
      } else {
        open.push({ line: i, leads });
      }
      leads = false;
    }
  });
  for (const { line, leads } of open) if (leads) never.push(line);
  // Both go from the top down, and an end on the element's own line would have been its own.
  let next = 0;
  for (const line of never) {
    while (next < closes.length && closes[next] < line) next++;
    if (next < closes.length) ends.set(line, closes[next]);
  }
  return ends;
}

/**
 * The last line of a stretch that only ends at its own closing mark, when one
 * starts at line `at`: code, math, a comment or an HTML element.
 */
function fencedBlock(reading: Reading, at: number): { kind: BlockKind; last: number } | null {
  const { lines } = reading;
  const line = lines[at];
  const until = (closes: (line: string) => boolean): number => {
    for (let i = at + 1; i < lines.length; i++) if (closes(lines[i])) return i;
    reading.open = at;
    return lines.length - 1;
  };
  const fence = FENCE.exec(line)?.[1];
  if (fence) {
    const close = fenceEnd(fence);
    return { kind: "code", last: until((l) => close.test(l)) };
  }
  if (isCommentFence(line)) return { kind: "comment", last: until(isCommentFence) };
  const trimmed = line.trim();
  if (trimmed === "$$") return { kind: "math", last: until((l) => l.trim() === "$$") };
  if (/^\$\$.+\$\$$/.test(trimmed)) return { kind: "math", last: at };
  const tag = HTML_OPEN.exec(line)?.[1].toLowerCase();
  if (tag) {
    let ends = reading.elements.get(tag);
    if (!ends) reading.elements.set(tag, (ends = elementEnds(lines, tag)));
    // Never closed: then it is no more than the lines written together.
    const last = ends.get(at);
    return last === undefined ? null : { kind: "html", last };
  }
  if (trimmed.startsWith("<!--") && !trimmed.includes("-->")) {
    reading.commentEnd ??= lines.findLastIndex((l) => l.includes("-->"));
    return reading.commentEnd > at ? { kind: "html", last: until((l) => l.includes("-->")) } : null;
  }
  return null;
}

const startsTable = (lines: readonly string[], at: number) =>
  lines[at].includes("|") && at + 1 < lines.length && lines[at + 1].includes("-") && lines[at + 1].includes("|") && TABLE_RULE.test(lines[at + 1]);

/** Whether a line begins a block of its own, right under other text too. */
const startsBlock = (reading: Reading, at: number, { lines } = reading) =>
  HEADING.test(lines[at]) ||
  QUOTE.test(lines[at]) ||
  RULE.test(lines[at]) ||
  markerOf(lines[at]) !== null ||
  startsTable(lines, at) ||
  fencedBlock(reading, at) !== null;

/** The items of the list that starts at line `at`, and the line reading goes on at. */
function readList(reading: Reading, at: number): { items: NoteBlock[]; next: number } {
  const { lines } = reading;
  const items: NoteBlock[] = [];
  const open: { block: NoteBlock; columns: number }[] = [];
  let next = at;
  for (let i = at; i < lines.length; ) {
    const line = lines[i];
    if (isBlank(line)) {
      i++;
      continue;
    }
    const marker = markerOf(line);
    const columns = columnsOf(line);
    while (open.length > 0 && open[open.length - 1].columns >= columns) open.pop();
    let last = i;
    if (marker) {
      const parent = open[open.length - 1]?.block ?? null;
      const block: NoteBlock = { kind: "item", first: i, last: i, level: open.length, list: 0, parent, children: [] };
      (parent?.children ?? items).push(block);
      open.push({ block, columns });
    } else {
      if (open.length === 0) break;
      last = fencedBlock(reading, i)?.last ?? i;
    }
    for (const { block } of open) block.last = last;
    next = i = last + 1;
  }
  return { items, next };
}

/** Reads a note as blocks. */
export function readBlocks(text: string): NoteBlocks {
  const lines = text.split("\n");
  const reading: Reading = { lines, open: null, elements: new Map(), commentEnd: null };
  const front = splitFrontmatter(text);
  const body = front ? lines.length - front.body.split("\n").length : 0;
  const roots: NoteBlock[] = [];
  const add = (kind: BlockKind, first: number, last: number) => {
    // A stretch that was never closed runs to the end, but the blank lines there are nobody's.
    while (last > first && isBlank(lines[last])) last--;
    roots.push({ kind, first, last, level: 0, list: 0, parent: null, children: [] });
    return last + 1;
  };

  for (let i = body; i < lines.length; ) {
    const line = lines[i];
    if (isBlank(line)) {
      i++;
      continue;
    }
    const fenced = fencedBlock(reading, i);
    if (fenced) {
      i = add(fenced.kind, i, fenced.last);
    } else if (HEADING.test(line)) {
      i = add("heading", i, i);
    } else if (RULE.test(line)) {
      i = add("rule", i, i);
    } else if (markerOf(line)) {
      const { items, next } = readList(reading, i);
      roots.push(...items);
      i = next;
    } else if (QUOTE.test(line)) {
      let last = i;
      while (last + 1 < lines.length && QUOTE.test(lines[last + 1])) last++;
      i = add("quote", i, last);
    } else if (startsTable(lines, i)) {
      let last = i + 1;
      while (last + 1 < lines.length && lines[last + 1].includes("|")) last++;
      i = add("table", i, last);
    } else {
      let last = i;
      if (FOOTNOTE.test(line)) {
        // Its further paragraphs are indented under it.
        for (let n = i + 1; n < lines.length; n++) {
          if (isBlank(lines[n])) continue;
          if (columnsOf(lines[n]) < 2) break;
          last = n;
        }
      }
      while (last + 1 < lines.length && !isBlank(lines[last + 1])) {
        // `---` or `===` right under text makes a heading of it.
        if (UNDERLINE.test(lines[last + 1])) {
          last++;
          break;
        }
        if (FOOTNOTE.test(lines[last + 1]) || startsBlock(reading, last + 1)) break;
        last++;
      }
      i = add("text", i, last);
    }
  }
  numberLists(lines, roots);
  return { lines, body, roots, open: reading.open };
}

/**
 * Tells neighbouring lists apart, as a reader does: another bullet or way of
 * numbering starts a new list, and so does a blank line beside a list that has
 * none between its items, unless its numbers go on behind it.
 */
function numberLists(lines: readonly string[], roots: readonly NoteBlock[]) {
  let lists = 0;
  const levels: (readonly NoteBlock[])[] = [roots];
  for (let level = levels.pop(); level; level = levels.pop()) {
    const blocks = level;
    const markers = blocks.map((block) => (block.kind === "item" ? markerOf(lines[block.first]) : null));
    /** The blank lines between a block and the next, when they are items written alike. */
    const gap = (i: number): number | null =>
      markers[i] && markers[i + 1] && markers[i]!.style === markers[i + 1]!.style ? blocks[i + 1].first - blocks[i].last - 1 : null;
    blocks.forEach((block, i) => {
      const marker = markers[i];
      if (!marker) return;
      const before = gap(i - 1);
      const counts = before !== null && marker.number !== null && marker.number === markers[i - 1]!.number! + 1;
      const goesOn = before !== null && (before === 0 || counts || (gap(i - 2) !== 0 && gap(i) !== 0));
      if (!goesOn) lists++;
      block.list = lists;
      if (block.children.length > 0) levels.push(block.children);
    });
  }
}

/**
 * The blocks that lines `first` to `last` touch, as neighbours at one level:
 * a line in a list item gives that item, and lines of several items the items
 * they are in. Empty when only blank lines are touched.
 */
export function blocksTouched(note: NoteBlocks, first: number, last: number): NoteBlock[] {
  let level = note.roots;
  for (;;) {
    const touched = level.filter((block) => block.last >= first && block.first <= last);
    const only = touched.length === 1 ? touched[0] : null;
    if (!only || only.children.length === 0 || first < only.children[0].first) return touched;
    const inside = only.children.filter((block) => block.last >= first && block.first <= last);
    if (inside.length === 0) return touched;
    level = only.children;
  }
}

/** Lines that a fold hides: from the line behind the one it is folded into, to the last. */
export interface HiddenLines {
  first: number;
  last: number;
}

/** The same blocks, with the ones after them that are folded away into the last. */
export function withFolded(note: NoteBlocks, run: readonly NoteBlock[], hidden: readonly HiddenLines[]): NoteBlock[] {
  if (run.length === 0) return [];
  const level = run[0].parent?.children ?? note.roots;
  const from = level.indexOf(run[0]);
  let to = level.indexOf(run[run.length - 1]);
  for (;;) {
    const end = level[to].last;
    const fold = hidden.find((lines) => lines.first > level[from].first && lines.first - 1 <= end && lines.last > end);
    let next = to;
    while (fold && next + 1 < level.length && level[next + 1].first <= fold.last) next++;
    if (next === to) return level.slice(from, to + 1);
    to = next;
  }
}

/**
 * Where a line added below `line` goes (issue 187): behind the block the line
 * is in, with what is nested in it or folded into it, so that nothing is taken
 * apart. `gap` is for what goes on until a blank line: the text typed there
 * would otherwise be part of it. Null in the properties.
 */
export function placeBelow(note: NoteBlocks, line: number, hidden: readonly HiddenLines[] = []): { after: number; gap: boolean } | null {
  if (line < note.body) return null;
  const block = blocksTouched(note, line, line)[0];
  let after = block ? block.last : line;
  for (;;) {
    const fold = hidden.find((lines) => lines.first - 1 <= after && lines.last > after);
    if (!fold) break;
    after = fold.last;
  }
  const gap = block !== undefined && after === block.last && (block.kind === "table" || block.kind === "quote" || block.kind === "html");
  return { after, gap };
}

/** A place blocks can be moved to. */
export interface DropSpot {
  /** The line of text above, or the line before the note's own text. */
  above: number;
  /** The line of text below, or the number of lines when there is none. */
  below: number;
  level: number;
  /** The item it is nested in. */
  parent: NoteBlock | null;
  /** The blocks beside it at its own level. */
  before: NoteBlock | null;
  after: NoteBlock | null;
  /** Between two lists: the one that items become part of. */
  joins?: "before" | "after";
}

/**
 * Every place the blocks can go, from the top down. Where a list ends there
 * are several with the same line above, one for each level. Only list items
 * can go between nested ones; anything else goes between the outermost
 * blocks. Nothing goes inside what is folded away, and nothing goes below code
 * that is never closed, as it would become part of the code. That code stays
 * where it is for the same reason.
 */
export function dropSpots(note: NoteBlocks, run: readonly NoteBlock[], hidden: readonly HiddenLines[] = []): DropSpot[] {
  if (run.length === 0) return [];
  const { lines, body, open } = note;
  const first = run[0].first;
  const last = run[run.length - 1].last;
  if (open !== null && last >= open) return [];
  const stays = (line: number) => (line < first || line > last) && !isBlank(lines[line]);
  const textAbove = (line: number) => {
    while (line >= body && !stays(line)) line--;
    return Math.max(line, body - 1);
  };
  const textBelow = (line: number) => {
    while (line < lines.length && !stays(line)) line++;
    return line;
  };
  const nested = run.every((block) => block.kind === "item");
  const moved = new Set(run);
  const spots: DropSpot[] = [];
  const add = (above: number, level: number, parent: NoteBlock | null, before: NoteBlock | null, after: NoteBlock | null) => {
    if (open !== null && above >= open) return;
    for (const fold of hidden) {
      if (above >= fold.first - 1 && above < fold.last) return;
      if (above === fold.last && level > 0) {
        const into = blocksTouched(note, fold.first - 1, fold.first - 1)[0];
        if (level > (into?.level ?? 0)) return;
      }
    }
    const spot: DropSpot = { above, below: textBelow(above + 1), level, parent, before, after };
    // Where two lists meet, items can go to the end of one or the start of the other.
    const meet = nested && before?.kind === "item" && after?.kind === "item" && before.list !== after.list;
    const stay = meet && isSamePlace(note, run, spot) && !run.every((block) => block.list === before.list) && !run.every((block) => block.list === after.list);
    if (meet && !stay) spots.push({ ...spot, joins: "before" }, { ...spot, joins: "after" });
    else spots.push(spot);
  };
  const visit = (blocks: readonly NoteBlock[], level: number, parent: NoteBlock | null) => {
    const staying = blocks.filter((block) => !moved.has(block));
    if (staying.length === 0) {
      add(textAbove(parent ? parent.last : body - 1), level, parent, null, null);
      return;
    }
    add(textAbove(staying[0].first - 1), level, parent, null, staying[0]);
    staying.forEach((block, i) => {
      if (nested && block.kind === "item") visit(block.children, level + 1, block);
      add(textAbove(block.last), level, parent, block, staying[i + 1] ?? null);
    });
  };
  visit(note.roots, 0, null);
  return spots.sort((a, b) => a.above - b.above || a.level - b.level);
}

/** Whether a spot is where the blocks already are. */
export function isSamePlace(note: NoteBlocks, run: readonly NoteBlock[], spot: DropSpot): boolean {
  if (spot.level !== run[0].level || spot.parent !== run[0].parent) return false;
  const level = run[0].parent?.children ?? note.roots;
  if ((level[level.indexOf(run[0]) - 1] ?? null) !== spot.before) return false;
  const joined = joinedItem(spot);
  return !spot.joins || run.every((block) => block.list === joined?.list);
}

/** The item beside a spot whose list items dropped there become part of. */
function joinedItem(spot: DropSpot): NoteBlock | null {
  if (spot.joins) return spot[spot.joins];
  return spot.before?.kind === "item" ? spot.before : spot.after?.kind === "item" ? spot.after : null;
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

export interface BlockMove {
  /** The changes to the note, in order and apart from each other. */
  changes: TextChange[];
  /** Where the moved lines are afterwards: the start of the first and the end of the last. */
  from: number;
  to: number;
  /** The moved lines as they are afterwards. */
  lines: string[];
}

/** One item's lines at another indent, with another marker. What is under the item keeps its place under it. */
function relocateItem(lines: readonly string[], indent: string, markerText: string): string[] {
  const marker = markerOf(lines[0]);
  if (!marker) return [...lines];
  const width = columnsOf(indent);
  const content = marker.content - marker.text.length + markerText.length;
  const body = lines.slice(1).map((line) => (isBlank(line) ? null : columnsOf(line) - marker.columns));
  const inside = body.filter((columns): columns is number => columns !== null && columns >= marker.content);
  // A wider marker (`9.` that became `10.`) must not leave behind what is under it.
  const push = inside.length > 0 ? Math.max(0, content - Math.min(...inside)) : 0;
  const place = (line: string, columns: number | null): string => {
    if (columns === null || (push === 0 && indent === marker.indent)) return line;
    const text = line.trimStart();
    const relative = Math.max(0, columns) + (columns >= marker.content ? push : 0);
    const was = indentOf(line);
    // The indent as it was written, tabs included, where that still comes out right.
    if (push === 0 && was.startsWith(marker.indent)) {
      const kept = indent + was.slice(marker.indent.length);
      if (columnsOf(kept) === width + relative) return kept + text;
    }
    return indent + " ".repeat(relative) + text;
  };

  const moved = [indent + markerText + lines[0].slice(marker.indent.length + marker.text.length)];
  /** The code the line is in: how it closes, and the indent it had and has. */
  let code: { closes: RegExp; was: string; is: string } | null = null;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    // Code keeps its own indent as it is written: a tab may mean something there.
    const next: string = code && line.startsWith(code.was) ? code.is + line.slice(code.was.length) : place(line, body[i - 1]);
    if (code) {
      if (code.closes.test(line)) code = null;
    } else {
      const fence = FENCE.exec(line)?.[1];
      if (fence) code = { closes: fenceEnd(fence), was: indentOf(line), is: indentOf(next) };
    }
    moved.push(next);
  }
  return moved;
}

type Numbering = { kind: "counted" | "same"; start: number } | null;

interface ListItem {
  block: NoteBlock;
  marker: Marker | null;
  list: number;
}

/** The numbered items around `at` that are in one list with it. */
function numberedRun(items: readonly ListItem[], at: number): [number, number] | null {
  if (items[at]?.marker?.number == null) return null;
  const belongs = (i: number) => items[i]?.marker?.number != null && items[i].list === items[at].list;
  let from = at;
  let to = at;
  while (belongs(from - 1)) from--;
  while (belongs(to + 1)) to++;
  return [from, to];
}

/** How a list is numbered: 1, 2, 3, or all the same, or (null) in some way of its own, which is left alone. */
function numberingOf(numbers: readonly number[]): Numbering {
  if (numbers.length === 0) return null;
  if (numbers.every((n, i) => n === numbers[0] + i)) return { kind: "counted", start: numbers[0] };
  if (numbers.every((n) => n === numbers[0])) return { kind: "same", start: numbers[0] };
  return null;
}

/**
 * The changes that move blocks to a spot, or null when that leaves the note
 * as it is. The indent, the markers and the numbers of lists follow, and so
 * do the blank lines, so that nothing runs together. `unit` is what one more
 * level of a list is indented by when the note itself does not show it.
 */
export function moveBlocks(note: NoteBlocks, run: readonly NoteBlock[], spot: DropSpot, unit = "    "): BlockMove | null {
  if (run.length === 0 || isSamePlace(note, run, spot)) return null;
  const { lines, body, roots } = note;
  const count = lines.length;
  const starts: number[] = [];
  let length = 0;
  for (const line of lines) {
    starts.push(length);
    length += line.length + 1;
  }
  length -= 1;

  const first = run[0].first;
  const last = run[run.length - 1].last;
  const marked = (block: NoteBlock): ListItem => ({ block, marker: block.kind === "item" ? markerOf(lines[block.first]) : null, list: block.list });
  const from = (run[0].parent?.children ?? roots).map(marked);
  const into = (spot.parent?.children ?? roots).map(marked);
  const isMoved = (block: NoteBlock) => run.includes(block);
  const allItems = run.every((block) => block.kind === "item");

  // The list the blocks come into, when they do: that of the item above, or of the one below.
  const beside = allItems ? joinedItem(spot) : null;
  const besideMarker = beside ? markerOf(lines[beside.first]) : null;

  // Markers.
  const arrived = run.map((block) => {
    const own = marked(block);
    if (!own.marker) return own;
    const { marker } = own;
    const like = besideMarker;
    if (!like) return own;
    if (marker.style === like.style) return { ...own, list: beside!.list };
    // A task in a numbered list would lose its box, so it keeps its bullet.
    if (like.number !== null && marker.task) return own;
    const text = like.number !== null ? `${like.number}${like.style}` : like.style;
    return { block, marker: { ...marker, text, number: like.number, style: like.style }, list: beside!.list };
  });
  const staying = into.filter(({ block }) => !isMoved(block));
  const at = spot.before ? staying.findIndex(({ block }) => block === spot.before) + 1 : 0;
  const result = [...staying.slice(0, at), ...arrived, ...staying.slice(at)];

  // Numbers.
  const numbers = new Map<NoteBlock, number>();
  const renumber = (items: typeof result, index: number, numbering: Numbering) => {
    const span = numberedRun(items, index);
    if (!span || !numbering) return;
    for (let i = span[0]; i <= span[1]; i++) {
      numbers.set(items[i].block, numbering.kind === "same" ? numbering.start : numbering.start + i - span[0]);
    }
  };
  const numberingAround = (items: typeof result, block: NoteBlock) => {
    const span = numberedRun(items, items.findIndex((item) => item.block === block));
    return span && numberingOf(items.slice(span[0], span[1] + 1).map((item) => item.marker!.number!));
  };
  if (allItems) {
    // Where they were: the rest of that list closes up.
    const numberedAt = from.findIndex(({ block, marker }) => isMoved(block) && marker?.number != null);
    if (numberedAt >= 0) {
      const span = numberedRun(from, numberedAt)!;
      const numbering = numberingOf(from.slice(span[0], span[1] + 1).map((item) => item.marker!.number!));
      const left = from.filter(({ block }) => !isMoved(block));
      const start = left.findIndex(({ block }) => {
        const was = from.findIndex((item) => item.block === block);
        return was >= span[0] && was <= span[1];
      });
      if (start >= 0) renumber(left, start, numbering);
    }
    // Where they are now.
    result.slice(at, at + run.length).forEach(({ marker }, i) => {
      if (marker?.number == null) return;
      const span = numberedRun(result, at + i)!;
      const old = result.slice(span[0], span[1] + 1).find(({ block }) => !isMoved(block));
      if (!old) {
        // A list of its own now. One that moved whole counts as it did.
        const some = from.some((item) => item.list === run[i].list && !isMoved(item.block));
        if (some && numberingAround(from, run[i])?.kind === "counted") renumber(result, at + i, { kind: "counted", start: 1 });
        return;
      }
      const numbering = numberingAround(into, old.block);
      if (numbering) {
        renumber(result, at + i, numbering);
      } else {
        const above = result[at + i - 1];
        const next = numbers.get(above?.block) ?? above?.marker?.number;
        if (next != null) numbers.set(run[i], next + 1);
      }
    });
  }

  // Indent.
  let indent = "";
  if (besideMarker) {
    indent = besideMarker.indent;
  } else if (spot.parent) {
    const parent = markerOf(lines[spot.parent.first])!;
    indent = parent.indent + childIndent(note, parent, unit);
  }

  const blanks = (n: number) => new Array<string>(Math.max(0, n)).fill("");
  // As far apart as the items of the list they come into.
  const spaced = beside ? listGap(beside.parent?.children ?? roots, beside) : 0;
  const within = beside !== null && spot.before !== null && spot.after !== null && spot.before.list === spot.after.list;
  const movedLines = run.flatMap((block, i) => {
    const own = lines.slice(block.first, block.last + 1);
    const { marker } = arrived[i];
    const comesIn = beside !== null && run.some((other) => other.list !== beside.list);
    const between = i === 0 ? [] : comesIn ? blanks(spaced) : lines.slice(run[i - 1].last + 1, block.first);
    if (!allItems || !marker) return [...between, ...own];
    const number = numbers.get(block);
    return [...between, ...relocateItem(own, indent, number === undefined ? marker.text : `${number}${marker.style}`)];
  });

  // Changes.
  const changes: (TextChange & { movedAt?: number })[] = [];
  /** Puts lines in place of all that is between two lines of text. */
  const fill = (above: number, below: number, inside: readonly string[], movedAt?: number) => {
    if (below < count) {
      const start = above + 1 < count ? starts[above + 1] : 0;
      changes.push({ from: start, to: starts[below], insert: inside.map((line) => `${line}\n`).join(""), movedAt });
    } else if (above < 0) {
      changes.push({ from: 0, to: length, insert: inside.join("\n"), movedAt });
    } else {
      const end = starts[above] + lines[above].length;
      const insert = inside.map((line) => `\n${line}`).join("");
      changes.push({ from: end, to: length, insert, movedAt: movedAt === undefined ? undefined : movedAt + 1 });
    }
  };
  const isHeading = (line: number) => line >= body && line < count && HEADING.test(lines[line]);
  const listAt = (line: number) => roots.find((block) => line >= block.first && line <= block.last)?.list || null;
  /** A rule on the first line of a note would make properties of the text below it. */
  const atTop = (line: string) => (body === 0 && line === "---" ? 1 : 0);

  let above = first - 1;
  while (above >= body && isBlank(lines[above])) above--;
  above = Math.max(above, body - 1);
  let below = last + 1;
  while (below < count && isBlank(lines[below])) below++;
  const gapAbove = first - above - 1;
  const gapBelow = below - last - 1;

  if (spot.above === above) {
    // It stays between the same two lines, at another level of the list.
    // It is as close to the list it is in then as the items there are, and as far from the other side as before.
    const apart = below === count ? gapBelow : Math.max(gapAbove, gapBelow);
    const before = !beside || within || beside === spot.before ? spaced : apart;
    const after = beside && (within || beside === spot.after) ? spaced : apart;
    fill(above, below, [...blanks(before), ...movedLines, ...blanks(after)], before);
  } else {
    // What is left closes up, with a blank line where text would run together.
    let left = Math.max(gapAbove, gapBelow);
    if (below === count) left = gapBelow;
    else if (above < body) left = Math.max(gapAbove, atTop(lines[below]));
    else if (left === 0 && !isHeading(above) && !isHeading(below)) {
      // An item was as close to them as the items next to it are now.
      const [a, b] = [listAt(above), listAt(below)];
      const close = allItems && (a === null) !== (b === null);
      if (!close && (a === null || a !== b)) left = 1;
    }
    fill(above, below, blanks(left));

    const gap = spot.below - spot.above - 1;
    let gapBefore = isHeading(spot.above) && gap === 0 ? 0 : Math.max(gap, 1);
    let gapAfter = spot.below === count ? gap : Math.max(gap, 1);
    if (spot.above < body) gapBefore = body > 0 ? gap : atTop(movedLines[0]);
    if (allItems && (beside || spot.parent)) {
      // Part of a list: as far apart as its items are, and as far from what is around it as they were.
      // The first item under another is right below it.
      gapBefore = beside && (within || beside === spot.after) ? gap : spaced;
      gapAfter = !within && beside !== null && beside === spot.after ? spaced : gap;
    }
    fill(spot.above, spot.below, [...blanks(gapBefore), ...movedLines, ...blanks(gapAfter)], gapBefore);
  }

  // The items that stay but count differently now.
  for (const [block, number] of numbers) {
    if (isMoved(block)) continue;
    const own = lines.slice(block.first, block.last + 1);
    const marker = markerOf(own[0])!;
    if (marker.number === number) continue;
    const marks = starts[block.first] + marker.indent.length;
    changes.push({ from: marks, to: marks + marker.text.length, insert: `${number}${marker.style}` });
    relocateItem(own, marker.indent, `${number}${marker.style}`).forEach((line, i) => {
      const line0 = block.first + i;
      const grown = line.length - own[i].length;
      if (i === 0 || grown <= 0 || (line0 >= first && line0 <= last)) return;
      changes.push({ from: starts[line0], to: starts[line0], insert: " ".repeat(grown) });
    });
  }
  changes.sort((a, b) => a.from - b.from || a.to - b.to);

  // Text that ends up as it was is no move.
  const made = changes.map((change) => trimmed(note, starts, change)).filter((change) => change.to > change.from || change.insert !== "");
  if (made.length === 0) return null;
  let shift = 0;
  let movedFrom = 0;
  for (const change of changes) {
    if (change.movedAt !== undefined) movedFrom = change.from + shift + change.movedAt;
    shift += change.insert.length - (change.to - change.from);
  }
  return {
    changes: made,
    from: movedFrom,
    to: movedFrom + movedLines.join("\n").length,
    lines: movedLines,
  };
}

/** What an item nested in one with this marker is indented by, on top of the indent of the item itself. */
function childIndent(note: NoteBlocks, parent: Marker, unit: string): string {
  const fits = (extra: string) => columnsOf(parent.indent + extra + "x") - parent.columns >= parent.content;
  const search = (blocks: readonly NoteBlock[]): string | null => {
    for (const block of blocks) {
      for (const child of block.children) {
        const outer = markerOf(note.lines[block.first])!.indent;
        const inner = markerOf(note.lines[child.first])!.indent;
        if (inner.startsWith(outer) && fits(inner.slice(outer.length))) return inner.slice(outer.length);
      }
      const deeper = search(block.children);
      if (deeper !== null) return deeper;
    }
    return null;
  };
  return search(note.roots) ?? (fits(unit) ? unit : " ".repeat(parent.content));
}

/** The blank lines between the items of a list: those next to `item`, or none when it is alone. */
function listGap(items: readonly NoteBlock[], item: NoteBlock): number {
  const at = items.indexOf(item);
  const gapTo = (a: NoteBlock | undefined, b: NoteBlock | undefined) => (a && b && a.list === b.list ? b.first - a.last - 1 : null);
  const gap = gapTo(items[at - 1], item) ?? gapTo(item, items[at + 1]) ?? 0;
  return Math.min(gap, 1);
}

/** The change without what it takes away and puts back at its two ends. */
function trimmed(note: NoteBlocks, starts: readonly number[], change: TextChange): TextChange {
  const lineOf = (pos: number) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= pos) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const old = note.lines.slice(lineOf(change.from), lineOf(change.to) + 1).join("\n").slice(
    change.from - starts[lineOf(change.from)],
    change.to - starts[lineOf(change.from)]
  );
  // Only whole blank lines are worth keeping: a change that takes away text says so as one piece.
  if (old === change.insert) return { from: change.from, to: change.from, insert: "" };
  let head = 0;
  while (head < old.length && head < change.insert.length && old[head] === "\n" && change.insert[head] === "\n") head++;
  let tail = 0;
  while (
    tail < old.length - head &&
    tail < change.insert.length - head &&
    old[old.length - 1 - tail] === "\n" &&
    change.insert[change.insert.length - 1 - tail] === "\n"
  ) {
    tail++;
  }
  return { from: change.from + head, to: change.to - tail, insert: change.insert.slice(head, change.insert.length - tail) };
}
