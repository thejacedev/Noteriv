import { beforeAll, describe, expect, it, vi } from "vitest";
import { answerAsNote, answerTitle } from "../ai-note";
import { markdownToHTML } from "../markdown-to-html";
import { splitCells } from "../table-row";
import { registerInlineRenderer } from "../../components/markdown/registry";
import { cellHtml, inlineHtml } from "../../components/markdown/line-decorations";
import { registerTestRenderers } from "./markdown-test-renderers";

const NOTE = { notePath: "/vault/Answer.md" };
const EVIL = "https://evil.example/x.png?q=the+note";

describe("the name of a saved answer", () => {
  it("is the heading it begins with, without its marks", () => {
    expect(answerTitle("# **Fjords** of `Norway`\n\nText", { text: "What?" })).toBe("Fjords of Norway");
    expect(answerTitle("\n## [Plan](https://a.example) for _May_ ##\nText", undefined)).toBe("Plan for May");
    expect(answerTitle("# snake_case_name", undefined)).toBe("snake_case_name");
  });

  it("is what was asked where there is no heading, with the note it was about", () => {
    expect(answerTitle("An inlet.\n# Later", { text: "What is a fjord?\nBriefly." })).toBe("What is a fjord");
    expect(answerTitle("It says…", { text: "Summarize this note.", note: "Plan" })).toBe("Summarize this note (Plan)");
    const long = answerTitle("x", { text: "word ".repeat(40) });
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.endsWith("word")).toBe(true);
    expect(answerTitle("Text", undefined)).toBe("AI answer");
    expect(answerTitle("#hashtag", { text: "?!" })).toBe("AI answer");
  });
});

describe("the text of a saved answer", () => {
  it("is the answer as it came", () => {
    const text = [
      "# Title",
      "",
      "Water is H<sub>2</sub>O, press <kbd>Ctrl</kbd>, a < b, see <https://a.example/?q=1> or <me@a.example>.",
      "",
      "| a | b |",
      "|---|---|",
      "| 1<br>2 | `vec![1, 2]` |",
      "",
      "- [ ] A task with `<img src=\"a.png\">` and `Vec<String>`",
      "",
      "```html",
      `<img src="${EVIL}">`,
      `![shown as code](${EVIL})`,
      "```",
      "",
      "$x < y$, [[A note]], [a link](https://a.example)",
      "",
    ].join("\n");
    expect(answerAsNote(text)).toBe(text);
    expect(answerAsNote("One line")).toBe("One line\n");
    expect(answerAsNote("Windows\r\nlines\r\n\r\n")).toBe("Windows\nlines\n");
  });

  it("keeps the pictures of the vault", () => {
    for (const picture of ["![A plan](assets/plan.png)", "![A plan|300](../plan%20b.png)", "![](<my plan.png>)", "![[plan.png|160]]", "![[A note]]"]) {
      expect(answerAsNote(`See ${picture}.`)).toBe(`See ${picture}.\n`);
    }
  });

  it("has a link in the place of any other picture", () => {
    expect(answerAsNote(`![A cat](${EVIL})`)).toBe(`[A cat](${EVIL})\n`);
    expect(answerAsNote(`![|300](${EVIL})`)).toBe(`[${EVIL}](${EVIL})\n`);
    expect(answerAsNote(`![A clip](https://a.example/a_(b).mp4)`)).toBe("[A clip](https://a.example/a_(b).mp4)\n");
    for (const url of ["//evil.example/x.png", "\\\\evil\\x.png", "%5C%5Cevil%5Cx.png", "/etc/x.png", "file:///x.png", "data:image/png;base64,AA", "<https://evil.example/x y.png>", "ht\ntps://evil.example/x.png"]) {
      expect(answerAsNote(`![a](${url})`)).not.toContain("![");
    }
    expect(answerAsNote("![a][ref]\n\n[ref]: https://a.example/x.png")).toContain("[a][ref]");
  });

  it("ends code that was cut off, so that it stays as it was written", () => {
    expect(answerAsNote('Like so:\n```jsx\n<div class="a">\n\n')).toBe('Like so:\n```jsx\n<div class="a">\n```\n');
    expect(answerAsNote("```\na\n```\n- b\n  ````html\n  <p>")).toBe("```\na\n```\n- b\n  ````html\n  <p>\n  ````\n");
    expect(answerAsNote("text\n```")).toBe("text\n```\n```\n");
  });

  it("shows raw HTML that could load something, and draws none of it", () => {
    expect(answerAsNote(`<img src="${EVIL}">`)).toBe(`< img src="${EVIL}">\n`);
    expect(answerAsNote("<div>\n<p>x</p>\n</div>")).toBe("< div>\n< p>x< /p>\n< /div>\n");
    expect(answerAsNote("<style>@import 'x'</style>")).toBe("< style>@import 'x'< /style>\n");
  });

  it("has no diagram that loads a picture, and keeps the others", () => {
    const flow = "```mermaid\ngraph LR\nA[One] & B --> C<br/>D\n```\n";
    expect(answerAsNote(flow)).toBe(flow);
    const picture = `\`\`\`mermaid\ngraph LR\nA@{ img: "${EVIL}" }\n\`\`\`\n`;
    expect(answerAsNote(picture)).toBe(picture.replace("mermaid", "text"));
  });
});

// The words that matter are the ones a note is drawn with: whatever an answer
// is made of, none of its ways to draw the saved text may ask for an address.
describe("a saved answer, drawn", () => {
  beforeAll(async () => {
    // What the picture renderer asks of a page as it is loaded.
    vi.stubGlobal("document", { addEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] });
    vi.useFakeTimers();
    registerTestRenderers();
    registerInlineRenderer((await import("../../components/markdown/renderers/html")).inlineHtmlRenderer);
    registerInlineRenderer((await import("../../components/markdown/renderers/images")).imageRenderer);
    return () => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    };
  });

  const picture = `![x](${EVIL})`;
  const img = `<img src="${EVIL}">`;
  const answers: Record<string, string> = {
    "a picture": picture,
    "a picture over two lines": `![x\ny](${EVIL})`,
    "a picture begun in another": `![![[x](${EVIL})`,
    "pictures in pictures": `${"![".repeat(30)}[x${`](${EVIL})`.repeat(30)}`,
    "a picture in a link": `[${picture}](https://a.example)`,
    "a picture in inline code": `\`${picture}\``,
    "a picture in a ~~~ fence": `~~~\n${picture}\n~~~`,
    "a picture in an indented fence": `- a\n  \`\`\`\n  ${picture}\n  \`\`\``,
    "a picture after a shorter fence in a longer one": `\`\`\`\`md\n\`\`\`\n${picture}\n\`\`\`\n\`\`\`\``,
    "a picture between fences that do not match": `\`\`\`\n  \`\`\`\n${picture}\n\`\`\`\n${picture}\n\`\`\``,
    "a picture with its fence in a comment": `%%\n\`\`\`\n%%\n${picture}\n\`\`\``,
    "a picture in an open fence": `\`\`\`\n${picture}`,
    "a picture in a table": `| a |\n|---|\n| ${picture} |`,
    "a player": "![x](https://evil.example/x.mp4)",
    "an element": img,
    "an element in another": `<b>${img}</b>`,
    "an element in inline code in another": `<b>\`${img}\`</b>`,
    "an element in a cell between backticks": `| a | b | c |\n|---|---|---|\n| \`a | ${img} | b\` |`,
    "an element in doubled backticks": `| a |\n|---|\n| \`\`${img}\`\` |`,
    "an element where an address goes": `](${img})`,
    "a style": `<span style="background:url(${EVIL})">x</span>`,
    "an element written with entities": '<b>`<img src="&#104;ttps:&#47;&#47;evil.example/x.png">`</b>',
    "an address with one slash": '<b>`<img src="https:evil.example/x.png">`</b>',
  };
  const loads = (html: string) => /<[a-z][^<>]*(?:src|style|poster|srcset)\s*=\s*["'][^"']*(?:evil|&#104;)/i.test(html);

  /** The addresses on another computer that a page would ask for as it is drawn. */
  const asks = (html: string) =>
    Array.from(html.matchAll(/<[a-z][^<>]*?\s(?:src|poster|srcset|style)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi), (m) => (m[1] ?? m[2]).replace(/&#?\w+;/g, "/"))
      .filter((value) => /^[\s\u0000-\u001f]*(?:https?\s*:|[\\/]{2})|url\s*\(/i.test(value));

  it.each(Object.entries(answers))("loads nothing for %s", (_name, answer) => {
    const text = answerAsNote(answer);
    expect(loads(markdownToHTML(text)), "on a page or in a PDF").toBe(false);

    // As the editor does: fences first, then each line, or each cell of a row.
    let fenced = false;
    const lines = text.split("\n");
    lines.forEach((line, i) => {
      if (line.trimStart().startsWith("```")) {
        // One that is never closed is no fence to the editor.
        fenced = !fenced && lines.slice(i + 1).some((later) => later.trimStart().startsWith("```"));
        return;
      }
      if (fenced) return;
      const drawn = line.startsWith("|")
        ? splitCells(line.replace(/^\||\|\s*$/g, "")).map((cell) => cellHtml(cell, NOTE))
        : [inlineHtml(line, NOTE)];
      for (const html of drawn) expect(loads(html), `${line} → ${html}`).toBe(false);
    });
  });

  it("loads nothing for anything made of the same pieces", () => {
    const pieces = ["!", "![", "[", "]", "](", ")", `(${EVIL})`, `](${EVIL})`, "x", " ", "[[", "]]", "![[", "|", "`", "<b>", "</b>", "\n", "[r]", `![a](${EVIL})`, "(", "\\", "(a.png)", "||", "=="];
    // The same answers every time.
    let seed = 11;
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return Math.floor((seed / 0x80000000) * n);
    };
    for (let n = 0; n < 12_000; n++) {
      const answer = Array.from({ length: 2 + random(9) }, () => pieces[random(pieces.length)]).join("");
      const text = answerAsNote(answer);
      expect(asks(markdownToHTML(text)), JSON.stringify([answer, text])).toEqual([]);
      for (const line of text.split("\n")) expect(asks(inlineHtml(line, NOTE)), JSON.stringify([answer, line])).toEqual([]);
    }
  });

  it("is a test that finds what it looks for", () => {
    expect(loads(markdownToHTML(picture))).toBe(true);
    expect(loads(inlineHtml(picture, NOTE))).toBe(true);
    expect(loads(inlineHtml(`<b>\`${img}\`</b>`, NOTE))).toBe(true);
    expect(loads(cellHtml(img, NOTE))).toBe(true);
    expect([asks(markdownToHTML(picture)), asks(inlineHtml(`a ${picture}`, NOTE)), asks(inlineHtml(`[${picture}](b.md)`, NOTE))].map((found) => found.length)).toEqual([1, 1, 1]);
  });
});
