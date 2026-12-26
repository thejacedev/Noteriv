import { beforeAll, describe, expect, it, vi } from "vitest";
import { cellHtml, inlineReplacements } from "../../components/markdown/line-decorations";
import { registerInlineRenderer } from "../../components/markdown/registry";
import { answerAsNote } from "../ai-note";
import { linkDraft, linkFor, linkPattern, markdownLink } from "../link-text";
import { markdownToHTML } from "../markdown-to-html";
import { registerTestRenderers } from "./markdown-test-renderers";

beforeAll(async () => {
  // What the picture renderer asks of a page as it is loaded.
  vi.stubGlobal("document", { addEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] });
  vi.useFakeTimers({ toFake: ["setInterval"] });
  registerTestRenderers();
  registerInlineRenderer((await import("../../components/markdown/renderers/images")).imageRenderer);
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

describe("a picture that is a link (issue 144)", () => {
  const video = "[![December PR Unboxing](https://img.youtube.com/vi/0vf4fFBXFcE/maxresdefault.jpg)](https://www.youtube.com/watch?v=0vf4fFBXFcE)";
  const drawnAs = (text: string) => inlineReplacements(text, 0, { notePath: "" });

  it("is one link with the picture in it", () => {
    const pieces = drawnAs(video);
    expect(pieces).toHaveLength(1);
    expect(pieces[0]).toMatchObject({ from: 0, to: video.length });
    expect(pieces[0].html).toMatch(/^<a href="https:\/\/www\.youtube\.com\/watch\?v=0vf4fFBXFcE" class="md-link">.*<img src="https:\/\/img\.youtube\.com[^>]*>.*<\/a>$/);
    // A click opens the link: there is nothing to resize the picture by.
    expect(pieces[0].html).not.toContain("md-img-resize-handle");
  });

  it("can have a size, words beside it, a file of the vault as its address, and brackets in the addresses", () => {
    expect(drawnAs("[![a|300](https://a.b/c.png)](https://a.b)")[0].html).toContain('style="width:300px"');
    expect(drawnAs("[see ![a](https://a.b/c.png) here](https://a.b)")[0].html).toMatch(/>see <span.*<img.*<\/span> here<\/a>$/);
    expect(drawnAs("[![a](https://a.b/c.png)](Plan.md)")[0].html).toContain('data-vault-link="Plan.md"');
    expect(drawnAs("[![a](https://a.b/c_(d).png)](https://a.b/e_(f))")).toHaveLength(1);
    expect(drawnAs(`before ${video} after ${video}`)).toHaveLength(2);
  });

  it("leaves every other picture and link as it was", () => {
    expect(drawnAs("![a](https://a.b/c.png)")[0].html).toContain("md-img-resize-handle");
    expect(drawnAs("[a](https://a.b) ![b](https://a.b/c.png)")).toHaveLength(2);
    // No address behind it: a picture between two brackets.
    expect(drawnAs("[![a](https://a.b/c.png)] text")).toMatchObject([{ from: 1, className: "md-image" }]);
  });

  it("is one in a table, a highlight, a page, and a PDF too", () => {
    expect(cellHtml(video, { notePath: "" })).toMatch(/<a href="https:\/\/www\.youtube.*<img .*<\/a>/);
    expect(drawnAs(`==${video}==`)[0].html).toMatch(/^<mark.*<a href="https:\/\/www.*<img .*<\/a>.*<\/mark>$/);
    expect(markdownToHTML(video)).toBe(
      '<p><a href="https://www.youtube.com/watch?v=0vf4fFBXFcE"><img src="https://img.youtube.com/vi/0vf4fFBXFcE/maxresdefault.jpg" alt="December PR Unboxing"></a></p>'
    );
  });

  it("is kept whole by the link dialog", () => {
    const draft = linkDraft(video, 0, 5, 5, "");
    expect(draft).toMatchObject({ from: 0, to: video.length, address: "https://www.youtube.com/watch?v=0vf4fFBXFcE", existing: true });
    expect(linkFor(draft, draft.text, draft.address, video)).toBe(video);
    expect(linkFor(draft, draft.text, "Plan.md", video)).toBe(video.replace(/\]\([^()]*\)$/, "](Plan.md)"));
    // A picture that was selected gets a link around it.
    expect(markdownLink("![a](b.png)", "https://a.b/")).toBe("[![a](b.png)](https://a.b/)");
  });

  it("leaves its link when an AI answer with one is saved, and loads nothing", () => {
    expect(answerAsNote(video)).toBe("[December PR Unboxing](https://www.youtube.com/watch?v=0vf4fFBXFcE)\n");
    expect(answerAsNote("[![|200](https://a.b/c.png)](https://a.b)")).toBe("[https://a.b](https://a.b)\n");
    expect(answerAsNote("[![own](img/c.png)](https://a.b)")).toBe("[![own](img/c.png)](https://a.b)\n");
  });

  it("is looked for without running away on a long text", () => {
    const start = performance.now();
    expect([..."[![a](b)".repeat(3000).matchAll(linkPattern())].length).toBeGreaterThan(0);
    expect([..."[".concat("![a](b".repeat(3000)).matchAll(linkPattern())]).toHaveLength(0);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
