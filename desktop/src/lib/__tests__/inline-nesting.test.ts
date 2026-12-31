import { beforeAll, describe, expect, it } from "vitest";
import { registerInlineRenderer } from "../../components/markdown/registry";
import { cellHtml, inlineHtml, inlineReplacements } from "../../components/markdown/line-decorations";
import { inlineHtmlRenderer } from "../../components/markdown/renderers/html";
import { findHighlights, highlightAt } from "../highlight-colors";
import { markdownToHTML } from "../markdown-to-html";
import { registerTestRenderers } from "./markdown-test-renderers";

beforeAll(() => {
  registerTestRenderers();
  registerInlineRenderer(inlineHtmlRenderer);
});

/** What a line is drawn as, without the wrappers the widgets add. */
const drawn = (text: string) => {
  const pieces = inlineReplacements(text, 0, { notePath: "" });
  let out = "";
  let at = 0;
  for (const p of pieces) {
    out += text.slice(at, p.from) + p.html;
    at = p.to;
  }
  return (out + text.slice(at)).replace(/<span class="[\w-]*(?:wrapper|widget|md-bold|md-italic|md-bold-italic|md-inline-code|md-footnote|md-inline-html|md-strikethrough)">(.*?)<\/span>(?=<\/|$|[^<]*<\/)/g, "$1");
};
const wiki = (target: string, label = target) => `<span class="md-wikilink" data-target="${target}">${label}</span>`;

describe("a link in a highlight (issue 135)", () => {
  it("is a link, in the highlight's color", () => {
    const line = "> Previous: ==🟠[[2026-12-20]]== · Next: [[2026-12-22]]";
    expect(drawn(line)).toContain(`<mark class="md-highlight md-highlight-orange">`);
    expect(drawn(line)).toContain(wiki("2026-12-20"));
    expect(drawn(line)).not.toContain("[[");
  });

  it("works for every kind of link", () => {
    expect(drawn("==[[Note|the name]]==")).toContain(wiki("Note", "the name"));
    expect(drawn("==[site](https://a.b/)==")).toContain(`<a href="https://a.b/" class="md-link">site</a>`);
    expect(drawn("==[note](Plan.md)==")).toContain(`data-vault-link="Plan.md">note</a>`);
    expect(drawn("==https://a.b/c==")).toContain(`<a href="https://a.b/c" class="md-link">https://a.b/c</a>`);
  });

  it("works for an address with = in it, which used to end the highlight", () => {
    expect(drawn("==[site](https://a.b/?q=1&r=2)==")).toMatch(/^<mark class="md-highlight">.*>site<\/a>.*<\/mark>$/);
    expect(drawn("==https://a.b/?q=1==")).toMatch(/^<mark class="md-highlight">.*href="https:\/\/a\.b\/\?q=1".*<\/mark>$/);
    expect(findHighlights("==[a](x?q=1)==")).toMatchObject([{ from: 0, to: 14 }]);
    expect(highlightAt("==[a](x?q=1)==", 9)).not.toBeNull();
  });

  it("keeps the text around the link highlighted", () => {
    expect(drawn("==see [[A]] and [[B]]==").match(/<mark/g)).toHaveLength(1);
    expect(drawn("==see [[A]] and [[B]]==")).toContain(" and ");
  });

  it("is a link in a page that leaves the app too", () => {
    expect(markdownToHTML("==[a](https://a.b/?q=1)==")).toBe(`<p><mark class="md-highlight"><a href="https://a.b/?q=1">a</a></mark></p>`);
    expect(markdownToHTML("==https://a.b/?q=1==")).toBe(
      `<p><mark class="md-highlight"><a href="https://a.b/?q=1">https://a.b/?q=1</a></mark></p>`
    );
    // An address in a link that was written as HTML is linked already.
    expect(markdownToHTML('<A HREF="https://a.b/">https://a.b/</A>').match(/<a /gi)).toHaveLength(1);
    expect(markdownToHTML("**https://a.b/**")).toBe(`<p><strong><a href="https://a.b/">https://a.b/</a></strong></p>`);
  });
});

describe("where a highlight ends", () => {
  it("is as before without a link in it", () => {
    expect(findHighlights("==a=b==")).toEqual([]);
    expect(findHighlights("=====")).toEqual([]);
    expect(findHighlights("====")).toEqual([]);
    expect(findHighlights("===a==")).toMatchObject([{ from: 1, to: 6 }]);
    expect(findHighlights("==a== b ==c==")).toHaveLength(2);
    expect(findHighlights("==a\nb==")).toEqual([]);
    expect(findHighlights("==open")).toEqual([]);
  });

  it("is found at once in a long line that never closes one", () => {
    const line = "==" + "https://a.b/c?d=e [[Note]] [x](y) ".repeat(3000);
    const start = performance.now();
    expect(findHighlights(line)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("formatting inside formatting", () => {
  it("draws links in bold, italic and struck text", () => {
    for (const line of ["**[[x]]**", "*[[x]]*", "~~[[x]]~~", "***[[x]]***", "__[[x]]__", "_[[x]]_"]) {
      expect(drawn(line)).toContain(wiki("x"));
      expect(drawn(line)).not.toContain("[[");
    }
  });

  it("draws italic text and code in bold text, and leaves code as written", () => {
    expect(drawn("**a *b* c**")).toContain("<em>b</em>");
    expect(drawn("**a `*b*` c**")).toContain("<code>*b*</code>");
    expect(drawn("`**x** [[y]]`")).toContain("<code>**x** [[y]]</code>");
  });

  it("shows a tag in code instead of obeying it", () => {
    expect(drawn("`<br>` and `&amp;`")).toContain("<code>&lt;br&gt;</code>");
    expect(drawn("`<br>` and `&amp;`")).toContain("<code>&amp;amp;</code>");
  });

  it("formats a link's text, without a link in the link", () => {
    expect(drawn("[==x==](https://a.b)")).toContain("<mark");
    expect(drawn("[https://a.b](https://a.b)").match(/<a /g)).toHaveLength(1);
    expect(drawn("[about #tag](https://a.b)")).not.toContain("md-tag");
  });

  it("keeps the HTML tags that always worked there, whole", () => {
    expect(drawn("**a<br>b**")).toContain("a<br>b");
    expect(drawn("==x<sup>2</sup>==")).toContain("x<sup>2</sup>");
    expect(drawn('**<a href="https://a.b/">t</a>**')).toContain('<strong><a href="https://a.b/">t</a></strong>');
    expect(drawn("**Tom &amp; Jerry, 1 < 2**")).toContain("Tom &amp; Jerry, 1 &lt; 2");
  });

  it("draws a piece once where a footnote is shown in its popover", () => {
    const html = inlineHtml("See **[[Source]]**, 1 < 2.", { notePath: "" });
    expect(html.match(/data-target/g)).toHaveLength(1);
    expect(html).toContain("1 &lt; 2.");
  });
});

describe("the text of a table's cell", () => {
  it("gets the formatting a line gets, and keeps its tags", () => {
    const cell = (text: string) => cellHtml(text, { notePath: "" });
    expect(cell("Cell 2[^1]")).toContain('<sup class="md-footnote-ref">1</sup>');
    expect(cell("**bold** [[A]] ==h==")).toMatch(/<strong>.*data-target="A".*<mark/);
    expect(cell("a<br>b")).toBe("a<br>b");
    expect(cell('<img src="https://a.b/c.png">')).toBe('<img src="https://a.b/c.png">');
    expect(cell("")).toBe("");
  });
});
