import { describe, expect, it } from "vitest";
import { heightAt, lineAt, showing, type NoteBlock } from "../scroll-link";

/** Blocks one under the other: [how many lines, how high]. */
function blocks(...sizes: [number, number][]): NoteBlock[] {
  let first = 1;
  let top = 0;
  return sizes.map(([lines, height]) => {
    const block = { first, last: first + lines - 1, top, height };
    first += lines;
    top += height;
    return block;
  });
}
const byHeight = (list: NoteBlock[], height: number) => list.findLast((b) => b.top <= height) ?? list[0];
const byLine = (list: NoteBlock[], line: number) => list.find((b) => line >= b.first && line < b.last + 1) ?? list[list.length - 1];
const across = (from: NoteBlock[], to: NoteBlock[], height: number) => {
  const line = lineAt(byHeight(from, height), height);
  return heightAt(byLine(to, line), line);
};

describe("the same place in the two halves of the Split view", () => {
  // A heading, a table of four lines, a long paragraph.
  const text = blocks([1, 20], [1, 20], [1, 20], [1, 20], [1, 20], [1, 60]);
  const note = blocks([1, 50], [4, 200], [1, 90]);

  it("goes by the line, and by how far into it", () => {
    expect(across(text, note, 0)).toBe(0);
    expect(across(text, note, 10)).toBe(25);
    expect(across(text, note, 100)).toBe(250);
    expect(across(text, note, 130)).toBe(295);
  });

  it("goes through a table drawn as one block line by line, both ways", () => {
    expect(across(text, note, 60)).toBe(150);
    expect(across(note, text, 150)).toBe(60);
    for (let height = 0; height < 160; height += 7) expect(across(note, text, across(text, note, height))).toBeCloseTo(height);
  });

  it("moves no further than it takes to show the line being written", () => {
    // A screen of 500, and a line of 30.
    expect(showing(100, 500, 300, 330)).toBe(100);
    expect(showing(100, 500, 600, 630)).toBe(154);
    expect(showing(100, 500, 50, 80)).toBe(26);
    // Taller than the screen: its end, where the writing goes on.
    expect(showing(0, 500, 100, 900)).toBe(424);
  });

  it("stays inside a block that takes up no room, such as hidden properties", () => {
    const hidden = blocks([3, 0], [1, 30]);
    expect(lineAt(hidden[0], 0)).toBe(1);
    expect(heightAt(hidden[0], 2.5)).toBe(0);
    expect(heightAt({ first: 2, last: 2, top: 40, height: 10 }, 9)).toBe(50);
  });
});
