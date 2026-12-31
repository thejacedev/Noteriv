import { frontmatterLineCount } from "./frontmatter-block";
import { outlineHeadings } from "./outline";
import { shownHeading } from "./toc-utils";

/**
 * The Mindmap view (issue 164): a note's headings as a tree. The note is only
 * read. The tree is made from the text each time it changes, so there is
 * nothing to keep in step with it.
 */

export interface MindmapNode {
  /** Made of the headings above it and its own text, so it stays the same when lines are added elsewhere. */
  id: string;
  /** 1 to 6. The note itself is 0. */
  level: number;
  /** The heading as a page shows it, without its markup. */
  text: string;
  /** The heading's line in the note, counted from 1. The note itself has 0. */
  line: number;
  /** The first line of the text under the heading, and the line after its last one. Headings under it are not part of it. */
  from: number;
  to: number;
  /** Which of the main branches it is on, counted from 0. The note itself is on none: -1. */
  branch: number;
  children: MindmapNode[];
}

/** A heading's text without the marks of bold, italics, code and the like. */
export function plainHeading(text: string): string {
  const plain = shownHeading(text)
    .replace(/%%.*?%%/g, "")
    // Code first, so that marks inside it are left alone.
    .split(/(`+[^`]+`+)/)
    .map((part, i) => {
      if (i % 2 === 1) return part.replace(/^`+ ?| ?`+$/g, "");
      return part
        .replace(/(?<![\\*])(\*{1,3})(?=[^\s*])(.*?[^\s\\])\1(?!\*)/g, "$2")
        .replace(/~~(?=\S)(.*?\S)~~/g, "$1")
        .replace(/==(?=\S)(.*?\S)==/g, "$1")
        .replace(/\\([!-/:-@[-`{-~])/g, "$1");
    })
    .join("");
  return plain.replace(/\s+/g, " ").trim();
}

/** The tree of a note. A heading goes under the nearest one above it of a lower level, so a level left out is no gap. */
export function buildMindmap(content: string, title: string): MindmapNode {
  const lineCount = content.split("\n").length;
  const headings = outlineHeadings(content);
  const root: MindmapNode = {
    id: "",
    level: 0,
    text: title,
    line: 0,
    from: frontmatterLineCount(content) + 1,
    to: headings[0]?.line ?? lineCount + 1,
    branch: -1,
    children: [],
  };
  const above: MindmapNode[] = [root];
  // How often each text has come up under the same heading.
  const seen = new Map<string, number>();
  headings.forEach((heading, i) => {
    while (above.length > 1 && above[above.length - 1].level >= heading.level) above.pop();
    const parent = above[above.length - 1];
    const text = plainHeading(heading.text) || heading.text;
    const path = `${parent.id}/${text.replace(/[\\/#]/g, "\\$&")}`;
    const count = (seen.get(path) ?? 0) + 1;
    seen.set(path, count);
    const node: MindmapNode = {
      id: count === 1 ? path : `${path}#${count}`,
      level: heading.level,
      text,
      line: heading.line,
      from: heading.line + 1,
      to: headings[i + 1]?.line ?? lineCount + 1,
      branch: parent === root ? root.children.length : parent.branch,
      children: [],
    };
    parent.children.push(node);
    above.push(node);
  });
  return root;
}

/** The text under a heading, up to the next heading, without the empty lines around it. */
export function sectionText(content: string, node: Pick<MindmapNode, "from" | "to">): string {
  return content
    .split("\n")
    .slice(node.from - 1, node.to - 1)
    .join("\n")
    .replace(/^(?:[ \t]*\r?\n)+/, "")
    .trimEnd();
}

/** The headings from the note down to the one that `line` is under, itself included. */
export function pathToLine(root: MindmapNode, line: number): MindmapNode[] {
  const path = [root];
  for (;;) {
    const children = path[path.length - 1].children;
    let next: MindmapNode | null = null;
    for (const child of children) {
      if (child.line > line) break;
      next = child;
    }
    if (!next) return path;
    path.push(next);
  }
}

/** Every heading that has others under it, without the note itself. */
export function foldableIds(root: MindmapNode): string[] {
  const ids: string[] = [];
  const walk = (node: MindmapNode) => {
    for (const child of node.children) {
      if (child.children.length > 0) ids.push(child.id);
      walk(child);
    }
  };
  walk(root);
  return ids;
}

/** How many headings are under this one, at any depth. */
export function countUnder(node: MindmapNode): number {
  return node.children.reduce((sum, child) => sum + 1 + countUnder(child), 0);
}

/** The headings that are not inside a folded one, each with the one it hangs from. Top to bottom, as in the note. */
export function shownNodes(root: MindmapNode, folded: ReadonlySet<string>): { node: MindmapNode; parent: MindmapNode | null }[] {
  const shown: { node: MindmapNode; parent: MindmapNode | null }[] = [];
  const walk = (node: MindmapNode, parent: MindmapNode | null) => {
    shown.push({ node, parent });
    if (folded.has(node.id)) return;
    for (const child of node.children) walk(child, node);
  };
  walk(root, null);
  return shown;
}

export interface Size {
  width: number;
  height: number;
}

export interface Box extends Size {
  x: number;
  y: number;
}

export interface MindmapLayout {
  boxes: Map<string, Box>;
  width: number;
  height: number;
}

/** Between a heading and those that hang from it, and between two that are one above the other. */
export const GAP_X = 56;
export const GAP_Y = 12;

/**
 * Where each heading goes: the note at the left, its headings to the right of
 * it, each branch in a strip of its own that no other branch reaches into.
 * A heading stands in the middle of those that hang from it.
 */
export function layoutMindmap(root: MindmapNode, folded: ReadonlySet<string>, sizeOf: (node: MindmapNode) => Size): MindmapLayout {
  const boxes = new Map<string, Box>();
  // How high a heading is together with everything shown under it.
  const spans = new Map<string, number>();
  const childrenOf = (node: MindmapNode) => (folded.has(node.id) ? [] : node.children);

  const measure = (node: MindmapNode): number => {
    const children = childrenOf(node);
    const under = children.reduce((sum, child) => sum + measure(child), 0) + GAP_Y * Math.max(0, children.length - 1);
    const span = Math.max(sizeOf(node).height, under);
    spans.set(node.id, span);
    return span;
  };

  let width = 0;
  const place = (node: MindmapNode, x: number, top: number) => {
    const size = sizeOf(node);
    const span = spans.get(node.id) ?? size.height;
    boxes.set(node.id, { x, y: top + (span - size.height) / 2, ...size });
    width = Math.max(width, x + size.width);
    const children = childrenOf(node);
    const under = children.reduce((sum, child) => sum + (spans.get(child.id) ?? 0), 0) + GAP_Y * Math.max(0, children.length - 1);
    let y = top + (span - under) / 2;
    for (const child of children) {
      place(child, x + size.width + GAP_X, y);
      y += (spans.get(child.id) ?? 0) + GAP_Y;
    }
  };

  const height = measure(root);
  place(root, 0, 0);
  return { boxes, width, height };
}

export const MIN_SCALE = 0.1;
export const MAX_SCALE = 3;

export interface Viewpoint {
  x: number;
  y: number;
  scale: number;
}

export const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** The whole map in the middle of the view, never larger than its real size. */
export function fitMap(map: Size, view: Size, margin = 40): Viewpoint {
  const scale = clampScale(Math.min(1, (view.width - 2 * margin) / Math.max(1, map.width), (view.height - 2 * margin) / Math.max(1, map.height)));
  return { scale, x: (view.width - map.width * scale) / 2, y: (view.height - map.height * scale) / 2 };
}

/** Too small to read below this. */
const READABLE = 0.6;

/**
 * How a map is first shown: all of it when it can be read that way, and
 * otherwise from the note's own box on, at a size that can be read.
 */
export function firstLook(map: Size, rootBox: Box, view: Size, margin = 40): Viewpoint {
  const whole = fitMap(map, view, margin);
  if (whole.scale >= READABLE) return whole;
  const middle = (rootBox.y + rootBox.height / 2) * READABLE;
  return { scale: READABLE, x: margin, y: view.height / 2 - middle };
}

/** The same place, or the nearest one that leaves part of the map to be seen: a map moved out of sight looks lost. */
export function keepInReach(look: Viewpoint, map: Size, view: Size, margin = 80): Viewpoint {
  const within = (at: number, length: number, room: number) => {
    const least = Math.min(margin, length, room);
    return Math.min(room - least, Math.max(least - length, at));
  };
  const x = within(look.x, map.width * look.scale, view.width);
  const y = within(look.y, map.height * look.scale, view.height);
  return x === look.x && y === look.y ? look : { ...look, x, y };
}

/** Zoom around a point of the view, which stays where it is. */
export function zoomAt(from: Viewpoint, scale: number, x: number, y: number): Viewpoint {
  const next = clampScale(scale);
  const ratio = next / from.scale;
  return { scale: next, x: x - (x - from.x) * ratio, y: y - (y - from.y) * ratio };
}
