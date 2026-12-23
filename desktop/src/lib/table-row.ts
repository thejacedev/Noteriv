/**
 * The cells of a row of a markdown table, trimmed. `row` is what stands
 * between the row's outer bars. A bar written `\|` is part of its cell, as
 * in `[[Note\|the name shown]]`, and stands for a plain `|` there.
 */
export function splitCells(row: string): string[] {
  return row.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, "|").trim());
}
