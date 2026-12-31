import { hasTableBar } from "./extra-marks";

/**
 * The cells of a row of a markdown table, trimmed. `row` is what stands
 * between the row's outer bars. A bar written `\|` is part of its cell, as
 * in `[[Note\|the name shown]]`, and stands for a plain `|` there.
 */
export function splitCells(row: string): string[] {
  return row.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, "|").trim());
}

/**
 * Whether a line is the head of a table, by the line under it. A line whose
 * only bars are spoilers', `||hidden||`, with a plain rule under it is not.
 */
export function opensTable(line: string, next: string | undefined): boolean {
  if (next === undefined || !line.includes("|") || !/^\|?\s*[-:]+[-|:\s]*$/.test(next)) return false;
  return next.includes("|") || hasTableBar(line);
}
