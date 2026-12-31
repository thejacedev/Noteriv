import { describe, expect, it } from "vitest";
import { ChangeSet, Text } from "@codemirror/state";
import { blocksTouched, dropSpots, isSamePlace, moveBlocks, placeBelow, readBlocks, withFolded, type NoteBlock, type NoteBlocks } from "../note-blocks";

const all = (blocks: readonly NoteBlock[]): NoteBlock[] => blocks.flatMap((block) => [block, ...all(block.children)]);
const shape = (note: NoteBlocks) => note.roots.map((b) => `${b.kind} ${b.first}-${b.last}`);
const lineOf = (note: NoteBlocks, text: string) => {
  const at = note.lines.findIndex((line) => line.includes(text));
  if (at < 0) throw new Error(`no line with ${text}`);
  return at;
};
const apply = (text: string, changes: { from: number; to: number; insert: string }[]) =>
  ChangeSet.of(changes, text.length).apply(Text.of(text.split("\n"))).toString();

interface To {
  /** Behind the line with this text; the top of the note when left out. */
  below?: string;
  level?: number;
  /** Between two lists, the one it goes to. */
  joins?: "before" | "after";
  /** The last block to move, when it is more than one. */
  through?: string;
  folded?: [string, string][];
  unit?: string;
}

/** Moves the block with `what` in it, and gives the note as it is then. */
function move(text: string, what: string, { below, level, joins, through, folded = [], unit }: To = {}): string {
  const note = readBlocks(text);
  const hidden = folded.map(([head, last]) => ({ first: lineOf(note, head) + 1, last: lineOf(note, last) }));
  const run = withFolded(note, blocksTouched(note, lineOf(note, what), lineOf(note, through ?? what)), hidden);
  const above = below === undefined ? note.body - 1 : lineOf(note, below);
  const spots = dropSpots(note, run, hidden).filter((spot) => spot.above === above && (!spot.joins || spot.joins === (joins ?? "before")));
  const spot = spots.find((s) => s.level === (level ?? run[0].level)) ?? (level === undefined ? spots[spots.length - 1] : undefined);
  if (!spot) throw new Error(`no such place: ${JSON.stringify(spots.map((s) => s.level))}`);
  const moved = moveBlocks(note, run, spot, unit);
  if (!moved) return text;
  const after = apply(text, moved.changes);
  expect(after.slice(moved.from, moved.to)).toBe(moved.lines.join("\n"));
  return after;
}

describe("readBlocks", () => {
  it("finds the blocks of a note", () => {
    const note = readBlocks(
      ["---", "a: 1", "---", "", "# Head", "text", "more", "", "> quote", "> [!x]", "", "| a | b |", "|---|---|", "| 1 | 2 |", "", "```js", "", "x", "```", "---", "$$", "x", "", "y", "$$", "%%", "", "%%"].join("\n")
    );
    expect(note.body).toBe(3);
    expect(shape(note)).toEqual(["heading 4-4", "text 5-6", "quote 8-9", "table 11-13", "code 15-18", "rule 19-19", "math 20-24", "comment 25-27"]);
  });

  it("nests items by their indent, as the editor draws them", () => {
    const note = readBlocks("1. a\n  - b\n\n    text of b\n  - c\n2. d\n\ttab\nend");
    expect(shape(note)).toEqual(["item 0-4", "item 5-6", "text 7-7"]);
    expect(note.roots[0].children.map((b) => [b.first, b.last, b.level])).toEqual([[1, 3, 1], [4, 4, 1]]);
  });

  it("keeps code in an item with the item, even when it looks like a list", () => {
    const note = readBlocks("- a\n  ```\n- not an item\n  ```\n- b");
    expect(shape(note)).toEqual(["item 0-3", "item 4-4"]);
  });

  it("does not take a rule for an item, or an underlined heading apart", () => {
    expect(shape(readBlocks("* * *\nTitle\n---\n- a"))).toEqual(["rule 0-0", "text 1-2", "item 3-3"]);
  });

  it("keeps an HTML element whole, and the paragraphs of a footnote", () => {
    expect(shape(readBlocks("<details>\n\ntext\n\n</details>\n\n[^1]: one\n\n  two\n\nend"))).toEqual(["html 0-4", "text 6-8", "text 10-10"]);
    expect(shape(readBlocks("<div>\n\ntext"))).toEqual(["text 0-0", "text 2-2"]);
  });

  it("keeps an element whole with others of the same name in it, and a comment over several lines", () => {
    expect(shape(readBlocks("<div>\n<div>\na\n</div>\n\nb\n</div>\n\nend"))).toEqual(["html 0-6", "text 8-8"]);
    expect(shape(readBlocks("<!-- one\n\n- two\n-->\n\nend"))).toEqual(["html 0-3", "text 5-5"]);
    // Closed once too few: up to the first that closes.
    expect(shape(readBlocks("<div>\n<div>\n\na\n</div>\n\nend"))).toEqual(["html 0-4", "text 6-6"]);
  });

  it("leaves the blank lines behind code that is never closed", () => {
    expect(shape(readBlocks("```\nx\n\n"))).toEqual(["code 0-1"]);
  });

  it("ends an element that is never closed where the next one ends, or takes it for text", () => {
    expect(shape(readBlocks("<li>a\n<li>b</li>\n\nend"))).toEqual(["html 0-1", "text 3-3"]);
    expect(shape(readBlocks("<p>a\n<P>b\n\nend"))).toEqual(["text 0-1", "text 3-3"]);
  });

  it("reads old HTML with thousands of tags that are never closed at once", () => {
    const notes = [
      "<p>text\n".repeat(20_000),
      "<li>a\n<li>b</li>\n\n".repeat(7_000),
      "<!-- never closed\n\n".repeat(10_000),
    ];
    for (const text of notes) {
      const start = performance.now();
      readBlocks(text);
      // It took minutes before each note was read once per name.
      expect(performance.now() - start).toBeLessThan(2_000);
    }
  });
});

describe("blocksTouched", () => {
  const note = readBlocks("para\n\n- a\n  - b\n  - c\n- d\n\nend");
  const touched = (first: number, last: number) => blocksTouched(note, first, last).map((b) => note.lines[b.first].trim());
  it("gives the item a line is in", () => {
    expect(touched(3, 3)).toEqual(["- b"]);
    expect(touched(2, 2)).toEqual(["- a"]);
    expect(touched(1, 1)).toEqual([]);
  });
  it("gives neighbours at one level for several lines", () => {
    expect(touched(3, 4)).toEqual(["- b", "- c"]);
    expect(touched(4, 5)).toEqual(["- a", "- d"]);
    expect(touched(0, 3)).toEqual(["para", "- a"]);
  });
});

describe("moveBlocks", () => {
  it("moves a paragraph down and up", () => {
    expect(move("a\n\nb\n\nc\n", "a", { below: "b" })).toBe("b\n\na\n\nc\n");
    expect(move("a\n\nb\n\nc\n", "c")).toBe("c\n\na\n\nb\n");
    expect(move("a\n\nb\n\nc", "a", { below: "c" })).toBe("b\n\nc\n\na");
  });

  it("puts a blank line where text would run together", () => {
    expect(move("one\n# H\ntwo\n\nend", "# H", { below: "end" })).toBe("one\n\ntwo\n\nend\n\n# H");
    expect(move("one\n- a\ntwo\n\n- z", "- a", { below: "- z" })).toBe("one\n\ntwo\n\n- z\n- a");
  });

  it("keeps the properties at the top, and what is under them below", () => {
    expect(move("---\na: 1\n---\none\n\ntwo\n", "two")).toBe("---\na: 1\n---\ntwo\n\none\n");
  });

  it("does not make properties of a rule at the top", () => {
    expect(move("a\n\n---\n\nb\n\n---\n", "---")).toBe("\n---\n\na\n\nb\n\n---\n");
    expect(move("a\n\n---\n\nb\n\n---\n", "a", { below: "b" })).toBe("\n---\n\nb\n\na\n\n---\n");
  });

  it("moves an item with everything under it", () => {
    expect(move("- a\n  - b\n\n    text\n- c\n- d", "- a", { below: "- c" })).toBe("- c\n- a\n  - b\n\n    text\n- d");
  });

  it("changes the level of an item with its place", () => {
    expect(move("- a\n  - b\n- c\n  - d", "- c", { below: "- b", level: 1 })).toBe("- a\n  - b\n  - c\n    - d");
    expect(move("- a\n  - b\n    - c", "- c", { below: "- b", level: 0 })).toBe("- a\n  - b\n- c");
    expect(move("- a\n- b\n- c", "- c", { below: "- a", level: 1, unit: "  " })).toBe("- a\n  - c\n- b");
    expect(move("- a\n- b", "- b", { below: "- a", level: 1 })).toBe("- a\n    - b");
    expect(move("- a\n- b\n- x\n\t- y", "- b", { below: "- a", level: 1 })).toBe("- a\n\t- b\n- x\n\t- y");
  });

  it("puts the first item under another right below it", () => {
    expect(move("- a\n    - b\n- c\n\n1. x", "- b", { below: "- c", level: 1 })).toBe("- a\n- c\n    - b\n\n1. x");
    expect(move("- a\n\n- b\n\n- c", "- b", { below: "- a", level: 1 })).toBe("- a\n    - b\n\n- c");
    expect(move("- a\n\n- b\n", "- b", { below: "- a", level: 1 })).toBe("- a\n    - b\n");
  });

  it("indents by what the marker needs when the setting is too little", () => {
    expect(move("1. a\n2. b", "2. b", { below: "1. a", level: 1, unit: "  " })).toBe("1. a\n   1. b");
  });

  it("numbers lists again", () => {
    expect(move("1. a\n2. b\n3. c\n4. d", "c")).toBe("1. c\n2. a\n3. b\n4. d");
    expect(move("5. a\n6. b\n7. c", "a", { below: "c" })).toBe("5. b\n6. c\n7. a");
    expect(move("1. a\n1. b\n1. c", "c")).toBe("1. c\n1. a\n1. b");
    expect(move("1. a\n2. b\n3. c\n\nend", "a", { below: "end" })).toBe("1. b\n2. c\n\nend\n\n1. a");
  });

  it("leaves a list alone that counts in its own way", () => {
    expect(move("1. a\n3. b\n7. c", "c")).toBe("7. c\n1. a\n3. b");
  });

  it("makes room for a longer number", () => {
    const list = Array.from({ length: 9 }, (_, i) => `${i + 1}. n${i + 1}`).join("\n") + "\n   - under nine";
    expect(move(`${list}\n\n- new`, "- new")).toContain("\n10. n9\n    - under nine");
  });

  it("takes the marker of the list it comes into, but keeps a box", () => {
    expect(move("1. a\n2. b\n\ntext\n\n- c", "- c", { below: "1. a" })).toBe("1. a\n2. c\n3. b\n\ntext");
    expect(move("* a\n* b\n\ntext\n\n1. c", "1. c", { below: "* a" })).toBe("* a\n* c\n* b\n\ntext");
    expect(move("1. a\n2. b\n\ntext\n\n- [x] c", "[x] c", { below: "1. a" })).toBe("1. a\n- [x] c\n2. b\n\ntext");
  });

  it("goes to the end of one list or the start of the next where two meet", () => {
    const two = "- a\n- b\n\n1. x\n2. y\n\nend";
    expect(move(two, "2. y", { below: "- b", joins: "after" })).toBe("- a\n- b\n\n1. y\n2. x\n\nend");
    expect(move(two, "2. y", { below: "- b", joins: "before" })).toBe("- a\n- b\n- y\n\n1. x\n\nend");
    expect(move(two, "- a", { below: "- b", joins: "before" })).toBe("- b\n- a\n\n1. x\n2. y\n\nend");
    expect(move(two, "- a", { below: "- b", joins: "after" })).toBe("- b\n\n1. a\n2. x\n3. y\n\nend");
    expect(move(two, "- b", { below: "- a", joins: "after" })).toBe("- a\n\n1. b\n2. x\n3. y\n\nend");
    expect(move(two, "- b", { below: "- a", joins: "before" })).toBe(two);
  });

  it("keeps two lists apart when what was between them goes", () => {
    expect(move("- a\n- b\n\n1. x\n2. y\n\nend", "- b", { through: "1. x", below: "end" })).toBe("- a\n\n1. y\n\nend\n\n- b\n\n1. x");
    expect(move("para\n- a\nafter\n\nend", "- a", { below: "end" })).toBe("para\n\nafter\n\nend\n\n- a");
  });

  it("counts two numbered lists each for itself, and one with a blank line in it as one", () => {
    expect(move("1. a\n2. b\n\n1. x\n2. y", "2. y", { below: "2. b", joins: "after" })).toBe("1. a\n2. b\n\n1. y\n2. x");
    expect(move("1. a\n2. b\n\n3. x\n4. y", "3. x")).toBe("1. x\n2. a\n3. b\n\n4. y");
    expect(move("5. a\n6. b\n\ntext\n\nend", "5. a", { through: "6. b", below: "end" })).toBe("text\n\nend\n\n5. a\n6. b");
  });

  it("offers a list between two others no place but its own there", () => {
    const note = readBlocks("- a\n- b\n\n* x\n\n1. n\n2. m");
    const run = blocksTouched(note, 3, 3);
    const there = dropSpots(note, run).filter((spot) => spot.above === 1 && spot.level === 0);
    expect(there).toHaveLength(1);
    expect(isSamePlace(note, run, there[0])).toBe(true);
  });

  it("splits a list when text is dropped in it", () => {
    expect(move("- a\n- b\n\ntext", "text", { below: "- a" })).toBe("- a\n\ntext\n\n- b");
  });

  it("keeps a list without blank lines without them, and one with them with them", () => {
    expect(move("Intro:\n- a\n- b\nafter", "- b", { below: "Intro" })).toBe("Intro:\n- b\n- a\nafter");
    expect(move("- a\n\n- b\n\n- c\n\nend", "- a", { below: "- c" })).toBe("- b\n\n- c\n\n- a\n\nend");
  });

  it("moves several blocks together", () => {
    expect(move("# H\n\na\n\n- b\n- c\n\nend\n", "a", { through: "- b", below: "end" })).toBe("# H\n\n- c\n\nend\n\na\n\n- b\n");
    expect(move("- a\n  - b\n  - c\n- d", "- b", { through: "- c", below: "- d", level: 0 })).toBe("- a\n- d\n- b\n- c");
  });

  it("takes along what is folded under a heading, and drops nothing into a fold", () => {
    const text = "# One\n\na\n\n- b\n\n# Two\n\nc\n";
    expect(move(text, "# One", { below: "c", folded: [["# One", "- b"]] })).toBe("# Two\n\nc\n\n# One\n\na\n\n- b\n");
    const note = readBlocks(text);
    const spots = dropSpots(note, blocksTouched(note, 8, 8), [{ first: 1, last: 4 }]);
    expect(spots.map((s) => s.above)).toEqual([-1, 4, 6]);
  });

  it("keeps code whole, whatever is in it", () => {
    expect(move("```\n- a\n\n# b\n```\n\nend\n", "# b", { below: "end" })).toBe("end\n\n```\n- a\n\n# b\n```\n");
  });

  it("keeps the tabs of code in an item that goes to another indent", () => {
    const make = "```make\n  all:\n  \tcc x.c\n\n  \t\techo\n  ```";
    expect(move(`1. one\n2. two\n\n- a\n  ${make}\n\nend`, "- a", { below: "2. two", level: 1 })).toBe(
      "1. one\n2. two\n    - a\n      ```make\n      all:\n      \tcc x.c\n\n      \t\techo\n      ```\n\nend"
    );
    expect(move(`- p\n  - a\n    \`\`\`\n    \tx\n    \`\`\`\n- q`, "- a", { below: "q", level: 0 })).toBe("- p\n- q\n- a\n  ```\n  \tx\n  ```");
  });

  it("puts nothing below code that is never closed, and leaves that code where it is", () => {
    const note = readBlocks("one\n\ntwo\n\n```\ncode\n");
    expect(note.open).toBe(4);
    expect(dropSpots(note, [note.roots[0]]).map((spot) => spot.above)).toEqual([-1, 2]);
    expect(dropSpots(note, [note.roots[2]])).toEqual([]);
    expect(readBlocks("```\ncode\n```\n").open).toBeNull();
  });

  it("does nothing when the blocks stay where they are", () => {
    const note = readBlocks("- a\n- b\n\nend");
    const run = blocksTouched(note, 1, 1);
    const same = dropSpots(note, run).filter((spot) => isSamePlace(note, run, spot));
    expect(same).toHaveLength(1);
    expect(moveBlocks(note, run, same[0])).toBeNull();
  });
});

describe("any note, any move", () => {
  // The same notes every time.
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return Math.floor((seed / 0x80000000) * n);
  };
  let words = 0;
  const word = () => `w${words++}`;
  const list = (indent: string, depth: number): string[] => {
    const kind = random(4);
    const width = [2, 4, 3][random(3)];
    const rows: string[] = [];
    const loose = random(4) === 0;
    for (let i = 0, n = 1 + random(4); i < n; i++) {
      if (loose && i > 0) rows.push("");
      const marker = kind === 0 ? `${i + 1}.` : kind === 1 ? "*" : "-";
      rows.push(`${indent}${marker} ${kind === 2 ? "[ ] " : ""}${word()}`);
      const inner = indent + (random(5) === 0 ? "\t" : " ".repeat(kind === 0 ? Math.max(3, width) : width));
      if (random(5) === 0) rows.push("", `${inner}${word()}`);
      if (random(6) === 0) rows.push(`${inner}\`\`\``, `${inner}- ${word()}`, "", `${inner}\`\`\``);
      if (depth < 3 && random(3) === 0) rows.push(...list(inner, depth + 1));
    }
    return rows;
  };
  const block = (): string[] => {
    switch (random(16)) {
      case 0: return [`${"#".repeat(1 + random(3))} ${word()}`];
      case 1: return ["---"];
      case 2: return [`> ${word()}`, `> ${word()}`];
      case 3: return ["| a | b |", "|---|---|", `| ${word()} | 2 |`];
      case 4: return ["```", word(), "", "# no", "```"];
      case 5: return ["$$", word(), "$$"];
      case 6: case 7: case 8: case 9: return list("", 0);
      case 10: return ["$$", word(), "", word(), "$$"];
      case 11: return ["~~~~", "```", "", "- no", "~~~", "~~~~"];
      case 12: return ["<details>", "", `- ${word()}`, "", "<details>", word(), "</details>", "", "</details>"];
      case 13: return random(2) ? ["%%", word(), "", "# no", "%%"] : ["<!--", word(), "", "- no", "-->"];
      case 14: return [word(), "==="];
      default: return [word(), word()].slice(random(2));
    }
  };
  const makeNote = () => {
    const rows = random(4) === 0 ? ["---", "a: 1", "---"] : [];
    for (let i = 0, n = 2 + random(5); i < n; i++) {
      const next = block();
      const tight = rows.length > 0 && /^#{1,6} /.test(rows[rows.length - 1]);
      if (rows.length > 0 && !(tight && random(2))) rows.push(...Array(1 + (random(6) === 0 ? 1 : 0)).fill(""));
      rows.push(...next);
    }
    if (random(2)) rows.push("");
    // A rule on the first line would be the start of properties.
    return (rows[0] === "---" && rows[1] !== "a: 1" ? "\n" : "") + rows.join("\n");
  };
  /** The text of a line without what a move may change: its indent, bullet and number. */
  const words_ = (line: string) => line.trim().replace(/^(?:[-*+]|\d+[.)])\s+/, "");

  it("keeps every line and every block", () => {
    let moves = 0;
    for (let n = 0; n < 500; n++) {
      const text = makeNote();
      const note = readBlocks(text);
      const blocks = all(note.roots);
      const first = blocks[random(blocks.length)];
      const last = random(3) === 0 ? blocks[random(blocks.length)] : first;
      const run = blocksTouched(note, Math.min(first.first, last.first), Math.max(first.first, last.first));
      for (const spot of dropSpots(note, run)) {
        const moved = moveBlocks(note, run, spot);
        if (!moved) {
          // Or a task that comes into a numbered list right where it is, and keeps its box.
          expect(isSamePlace(note, run, spot) || spot.joins !== undefined, JSON.stringify([text, note.lines[run[0].first], spot.above, spot.level])).toBe(true);
          continue;
        }
        moves++;
        const after = apply(text, moved.changes);
        const why = JSON.stringify({ text, run: note.lines[run[0].first], above: note.lines[spot.above], level: spot.level, after });
        expect(after.slice(moved.from, moved.to), why).toBe(moved.lines.join("\n"));
        const again = readBlocks(after);
        // Every line is still there, and none is new.
        expect(again.lines.filter((l) => l.trim()).map(words_).sort(), why).toEqual(note.lines.filter((l) => l.trim()).map(words_).sort());
        // Nothing ran together or fell apart.
        expect(all(again.roots).map((b) => b.kind).sort(), why).toEqual(blocks.map((b) => b.kind).sort());
        expect(again.body, why).toBe(note.body);
        // It is where it was put, with the same things under it.
        const start = after.slice(0, moved.from).split("\n").length - 1;
        const there = blocksTouched(again, start, start)[0];
        expect(there?.first, why).toBe(start);
        expect(there.level, why).toBe(spot.level);
        const under = (b: NoteBlock, lines: readonly string[]): unknown => [words_(lines[b.first]), b.children.map((c) => under(c, lines))];
        const siblings = there.parent?.children ?? again.roots;
        const arrived = siblings.slice(siblings.indexOf(there), siblings.indexOf(there) + run.length);
        expect(arrived.map((b) => under(b, again.lines)), why).toEqual(run.map((b) => under(b, note.lines)));
        // Items are part of the list they were put in, unless they kept their box.
        const joined = spot.joins ? spot[spot.joins] : [spot.before, spot.after].find((b) => b?.kind === "item");
        if (joined && run.every((b) => b.kind === "item" && !/\[ \]/.test(note.lines[b.first]))) {
          const beside = siblings.find((b) => words_(again.lines[b.first]) === words_(note.lines[joined.first]))!;
          expect(arrived.map((b) => b.list), why).toEqual(run.map(() => beside.list));
        }
        // The end of the file is as it was.
        expect(/\n*$/.exec(after)![0], why).toBe(/\n*$/.exec(text)![0]);
      }
    }
    expect(moves).toBeGreaterThan(3000);
  });
});

describe("placeBelow", () => {
  const text = [
    "---", "title: A", "---", // 0-2
    "# Head", "", "One line", "and its second", "", // 3-7
    "- Fruit", "    - Apple", "    - Pear", "- Bread", "", // 8-12
    "| a | b |", "| - | - |", "| 1 | 2 |", "", // 13-16
    "> quoted", "", "```js", "code", "```", // 17-21
  ].join("\n");
  const note = readBlocks(text);

  it("is behind the block the line is in, with what is nested in it", () => {
    expect(placeBelow(note, 3)).toEqual({ after: 3, gap: false });
    expect(placeBelow(note, 5)).toEqual({ after: 6, gap: false });
    expect(placeBelow(note, 8)).toEqual({ after: 10, gap: false });
    expect(placeBelow(note, 9)).toEqual({ after: 9, gap: false });
    expect(placeBelow(note, 11)).toEqual({ after: 11, gap: false });
    expect(placeBelow(note, 20)).toEqual({ after: 21, gap: false });
  });

  it("is behind an empty line, and nowhere in the properties", () => {
    expect(placeBelow(note, 4)).toEqual({ after: 4, gap: false });
    expect(placeBelow(note, 1)).toBeNull();
  });

  it("leaves a blank line behind what would go on without one", () => {
    expect(placeBelow(note, 14)).toEqual({ after: 15, gap: true });
    expect(placeBelow(note, 17)).toEqual({ after: 17, gap: true });
  });

  it("is behind what is folded away under the line", () => {
    expect(placeBelow(note, 3, [{ first: 4, last: 21 }])).toEqual({ after: 21, gap: false });
    expect(placeBelow(note, 8, [{ first: 9, last: 10 }])).toEqual({ after: 10, gap: false });
    expect(placeBelow(note, 5, [{ first: 9, last: 10 }])).toEqual({ after: 6, gap: false });
  });
});
