import { extractHeadings } from "./toc-utils";

/**
 * The outline of a note: its headings, and which of them the reader is under
 * (issue 118).
 */

export interface OutlineHeading {
  level: number;
  text: string;
  /** The heading's line in the note, counted from 1. */
  line: number;
}

export function outlineHeadings(content: string): OutlineHeading[] {
  return extractHeadings(content).map(({ level, text, line }) => ({
    level,
    // A heading may be closed with #s of its own: "## Title ##".
    text: text.replace(/\s+#+\s*$/, ""),
    line,
  }));
}

/** The index of the heading that `line` is under: the last one at or above it. -1 above the first heading. */
export function headingAt(headings: readonly OutlineHeading[], line: number | null): number {
  if (line === null) return -1;
  let found = -1;
  for (let i = 0; i < headings.length && headings[i].line <= line; i++) found = i;
  return found;
}
