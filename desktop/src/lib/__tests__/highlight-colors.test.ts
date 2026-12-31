import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import {
  HIGHLIGHT_COLORS,
  findHighlights,
  highlightAt,
  highlightsToHtml,
  HIGHLIGHT_PALETTE,
  HIGHLIGHT_STRENGTH,
  leadingColor,
  opensHighlight,
  pickColor,
  removeHighlight,
  type HighlightEdit,
} from "../highlight-colors";
import { markdownToHTML } from "../markdown-to-html";

const RED = HIGHLIGHT_COLORS.find((c) => c.id === "red")!;
const BLUE = HIGHLIGHT_COLORS.find((c) => c.id === "blue")!;

/** Applies an edit to a one-line document that starts at 0. */
function applied(text: string, edit: HighlightEdit) {
  let out = text;
  for (const c of [...edit.changes].sort((a, b) => b.from - a.from)) out = out.slice(0, c.from) + c.insert + out.slice(c.to);
  return { text: out, anchor: edit.anchor, head: edit.head };
}

describe("leadingColor", () => {
  it("knows Obsidian's six colors, and brown, black and white", () => {
    expect(HIGHLIGHT_COLORS.map((c) => `${c.emoji}${c.label}`).join(" ")).toBe(
      "🔴Red 🟠Orange 🟡Yellow 🟢Green 🔵Blue 🟣Purple 🟤Brown ⚫Black ⚪White",
    );
    for (const color of HIGHLIGHT_COLORS) {
      expect(leadingColor(`${color.emoji}text`)).toEqual({ color, length: color.emoji.length });
      expect(leadingColor(`${color.emoji}\uFE0Ftext`)).toEqual({ color, length: color.emoji.length + 1 });
    }
  });

  it("has a style for every color in the app, on a published page and in a PDF", () => {
    const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
    const publish = readFileSync(new URL("../publish.ts", import.meta.url), "utf8");
    const pdf = readFileSync(new URL("../pdf-export.ts", import.meta.url), "utf8");
    for (const { id } of HIGHLIGHT_COLORS) {
      expect(css).toContain(`.md-highlight-${id}, .hl-${id} { --hl:`);
      expect(css).toContain(`.cm-completionIcon-hl-${id} { --hl:`);
      // What there is before a theme is set.
      expect(css).toContain(`--hl-${id}: ${HIGHLIGHT_PALETTE.dark[id]};`);
      // Yellow is a plain highlight's color there.
      if (id === "yellow") continue;
      expect(publish).toContain(`mark.md-highlight-${id} {`);
      expect(pdf).toContain(`mark.md-highlight-${id} {`);
    }
  });

  it("prints them as the app shows them on white", () => {
    const pdf = readFileSync(new URL("../pdf-export.ts", import.meta.url), "utf8");
    const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
    const onWhite = (hex: string) =>
      `#${[1, 3, 5].map((i) => Math.round(255 + (parseInt(hex.slice(i, i + 2), 16) - 255) * HIGHLIGHT_STRENGTH).toString(16).padStart(2, "0")).join("")}`;
    for (const id of ["red", "orange", "green", "blue", "purple", "brown"] as const) {
      expect(pdf).toContain(`mark.md-highlight-${id} { background: ${onWhite(HIGHLIGHT_PALETTE.light[id])}; }`);
    }
    expect(pdf).toContain(`background: ${onWhite(HIGHLIGHT_PALETTE.light.yellow)};`);
    expect(css).toContain(`color-mix(in srgb, var(--hl) ${HIGHLIGHT_STRENGTH * 100}%, transparent)`);
  });

  it("takes a variation selector typed after the emoji with it", () => {
    expect(leadingColor("🔴\uFE0Ftext")).toEqual({ color: RED, length: 3 });
  });

  it("gives no color to a highlight that is only the emoji, or to other emoji", () => {
    expect(leadingColor("🔴")).toBeNull();
    expect(leadingColor("🔴\uFE0F")).toBeNull();
    expect(leadingColor("⭐text")).toBeNull();
    expect(leadingColor("text 🔴")).toBeNull();
  });
});

describe("findHighlights", () => {
  it("finds plain and colored highlights with where their text is", () => {
    const text = "a ==🔴b== c ==d==";
    expect(findHighlights(text)).toEqual([
      { from: 2, to: 9, color: RED, textFrom: 6, textTo: 7 },
      { from: 12, to: 17, color: null, textFrom: 14, textTo: 15 },
    ]);
    expect(text.slice(6, 7)).toBe("b");
    expect(text.slice(14, 15)).toBe("d");
  });

  it("keeps a space written after the emoji as part of the text", () => {
    const [h] = findHighlights("==🔴 b==");
    expect(h.color).toBe(RED);
    expect("==🔴 b==".slice(h.textFrom, h.textTo)).toBe(" b");
  });

  it("knows which highlight a position is in or touches", () => {
    const text = "x ==🔴b== y";
    expect(highlightAt(text, 1)).toBeNull();
    expect(highlightAt(text, 2)?.from).toBe(2);
    expect(highlightAt(text, 6)?.from).toBe(2);
    expect(highlightAt(text, 9)?.from).toBe(2);
    expect(highlightAt(text, 10)).toBeNull();
  });
});

describe("highlightsToHtml", () => {
  it("draws plain and colored highlights without the emoji", () => {
    expect(highlightsToHtml("a ==b== c ==🔵d==")).toBe(
      'a <mark class="md-highlight">b</mark> c <mark class="md-highlight md-highlight-blue">d</mark>',
    );
  });

  it("leaves a highlight that is only an emoji drawn as that emoji", () => {
    expect(highlightsToHtml("==🔴==")).toBe('<mark class="md-highlight">🔴</mark>');
  });

  it("does not look inside inline code or inside a tag", () => {
    expect(highlightsToHtml("<code>==a==</code> ==b==")).toBe('<code>==a==</code> <mark class="md-highlight">b</mark>');
    expect(highlightsToHtml('<a href="http://x/?q==1">x</a> ==real==')).toBe(
      '<a href="http://x/?q==1">x</a> <mark class="md-highlight">real</mark>',
    );
  });

  it("keeps tags inside a highlight", () => {
    expect(highlightsToHtml('==see <a href="u">this</a>==')).toBe('<mark class="md-highlight">see <a href="u">this</a></mark>');
  });
});

describe("markdownToHTML", () => {
  it("draw highlights, in color, for publish, PDF, embedded notes and canvas cards", () => {
    expect(markdownToHTML("Read ==🟢this== and ==that==.")).toBe(
      '<p>Read <mark class="md-highlight md-highlight-green">this</mark> and <mark class="md-highlight">that</mark>.</p>',
    );
  });

  it("leave a highlight in inline code alone", () => {
    expect(markdownToHTML("`==🔴x==`")).toBe("<p><code>==🔴x==</code></p>");
  });

  it("keep a link whose address has == in it", () => {
    expect(markdownToHTML("[x](http://h/?a==b) ==y==")).toBe(
      '<p><a href="http://h/?a==b">x</a> <mark class="md-highlight">y</mark></p>',
    );
  });
});

describe("pickColor", () => {
  it("highlights the selection in a color, keeping it selected", () => {
    const line = "make this red";
    const edit = pickColor(line, 0, 5, 9, RED);
    const after = applied(line, edit);
    expect(after.text).toBe("make ==🔴this== red");
    expect(after.text.slice(after.anchor, after.head)).toBe("this");
  });

  it("puts in an empty highlight at the cursor when nothing is selected", () => {
    const after = applied("ab", pickColor("ab", 0, 1, 1, BLUE));
    expect(after.text).toBe("a==🔵==b");
    expect(after.anchor).toBe(5);
    expect(after.head).toBe(5);
  });

  it("highlights in the theme's color when no color is picked", () => {
    expect(applied("x", pickColor("x", 0, 0, 1, null)).text).toBe("==x==");
  });

  it("changes the color of the highlight the cursor is in, never nesting one", () => {
    const line = "a ==🔴word== b";
    const after = applied(line, pickColor(line, 0, 8, 8, BLUE));
    expect(after.text).toBe("a ==🔵word== b");
    expect(after.anchor).toBe(8);
  });

  it("gives a plain highlight a color, and takes a color away", () => {
    const plain = "==word==";
    const colored = applied(plain, pickColor(plain, 0, 4, 4, RED));
    expect(colored.text).toBe("==🔴word==");
    expect(colored.anchor).toBe(6);
    const back = applied(colored.text, pickColor(colored.text, 0, 6, 6, null));
    expect(back.text).toBe("==word==");
    expect(back.anchor).toBe(4);
  });

  it("in code, looks at no highlight: `a == b and c == d` gets a new one, not a recolor", () => {
    const line = "if a == b and c == d";
    const after = applied(line, pickColor(line, 0, 10, 10, RED, true));
    expect(after.text).toBe("if a == b ==🔴==and c == d");
  });

  it("works on a line that is not the first", () => {
    const doc = "first\nsay ==🔴hi==";
    const lineFrom = 6;
    const edit = pickColor(doc.slice(lineFrom), lineFrom, 14, 14, BLUE);
    expect(applied(doc, edit).text).toBe("first\nsay ==🔵hi==");
  });

  it("highlights a selection over more than one line up to the end of the first", () => {
    const doc = "one two\nthree";
    const after = applied(doc, pickColor("one two", 0, 4, 11, RED));
    expect(after.text).toBe("one ==🔴two==\nthree");
  });
});

describe("removeHighlight", () => {
  it("takes away the marks and the color, keeping the cursor in the text", () => {
    const line = "a ==🔴word== b";
    const after = applied(line, removeHighlight(line, 0, 8, 8)!);
    expect(after.text).toBe("a word b");
    expect(after.anchor).toBe(4);
  });

  it("keeps a selection of the text selected", () => {
    const line = "==🔵word==";
    const after = applied(line, removeHighlight(line, 0, 4, 8)!);
    expect(after.text).toBe("word");
    expect(after.text.slice(after.anchor, after.head)).toBe("word");
  });

  it("does nothing outside a highlight", () => {
    expect(removeHighlight("a ==b== c", 0, 0, 0)).toBeNull();
  });
});

describe("opensHighlight", () => {
  it("offers colors after a == that opens a highlight", () => {
    expect(opensHighlight("a ==", 4, false)).toBe(true);
    expect(opensHighlight("==", 2, false)).toBe(true);
    expect(opensHighlight("==b== c ==", 10, false)).toBe(true);
  });

  it("not after the == that closes one", () => {
    expect(opensHighlight("a ==b==", 7, false)).toBe(false);
    expect(opensHighlight("==b== c ==d==", 13, false)).toBe(false);
  });

  it("not in ===, nor before another =", () => {
    expect(opensHighlight("a ===", 5, false)).toBe(false);
    expect(opensHighlight("a ===", 4, false)).toBe(false);
  });

  it("not in inline code whose closing backtick is not typed yet", () => {
    expect(opensHighlight("say `a ==", 9, false)).toBe(false);
    expect(opensHighlight("say `a` ==", 10, false)).toBe(true);
  });

  it("not for a heading's underline under a line of text", () => {
    expect(opensHighlight("==", 2, true)).toBe(false);
    expect(opensHighlight("  ==", 4, true)).toBe(false);
  });
});
