import { EditorState } from "@codemirror/state";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { inlineReplacements } from "../../components/markdown/line-decorations";
import { registerInlineRenderer } from "../../components/markdown/registry";
import { RenderedMarkdownWidget } from "../../components/markdown/widget";
import { requestMessages, isSentInPart, MAX_NOTE_CHARS } from "../ai-chat";
import { imageDataAside, imageDataIn, withImageDataAside, withoutEmbeddedImages, withoutImageData } from "../embedded-images";
import { setExtraMarks } from "../extra-marks";
import { foldedImageData } from "../image-data-fold";
import { linkPattern } from "../link-text";
import { markdownFileLinks, protectedSpans } from "../mentions";
import { markdownToHTML } from "../markdown-to-html";
import { slideToHTML } from "../slide-utils";
import { countWords } from "../text-stats";
import { registerTestRenderers } from "./markdown-test-renderers";
import { EditorView } from "@codemirror/view";

// The sanitizer needs a page. Which addresses it lets through is still asked.
vi.mock("../sanitize-html", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sanitize-html")>()),
  sanitizeHtml: (html: string) => html,
}));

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

/** Data with everything in it that means something elsewhere, and `==` at its end. */
const DATA = `${"iVBORw0KGgo/abc+12".repeat(6)}++Zm9v++==`;
const ADDRESS = `data:image/png;base64,${DATA}`;
const image = (alt: string, address = ADDRESS) => `![${alt}](${address})`;
/** More than either engine takes in a pattern that goes one character at a time. */
const LONG = `data:image/jpeg;base64,${"iVBORw0KGgo+/AbC".repeat(600_000)}`;

describe("the data of a picture in a note", () => {
  it("is found where it stands", () => {
    const text = `a ${image("x")} b ${image("y", "data:image/svg+xml;charset=utf-8;base64," + DATA)}`;
    expect(imageDataIn(text).map(({ from, to }) => text.slice(from, to))).toEqual([DATA, DATA]);
  });

  it("is only a picture's, and only when there is much of it", () => {
    for (const text of ["![a](data:image/png;base64,iVBORw0KGgo=)", `[a](data:text/plain;base64,${DATA})`, `![a](https://a.b/${DATA})`, "plain"]) {
      expect(imageDataIn(text)).toEqual([]);
      expect(withoutImageData(text, "…")).toBe(text);
      expect(withoutEmbeddedImages(text)).toBe(text);
      expect(imageDataAside(text)).toBeNull();
    }
  });

  it("is put aside and comes back as it was", () => {
    const text = `${image("one")} and ${image("two")}`;
    const seen: string[] = [];
    expect(withImageDataAside(text, (short) => { seen.push(short); return `<${short}>`; })).toBe(`<${text}>`);
    expect(seen[0]).not.toContain(DATA);
    expect(seen[0].length).toBeLessThan(120);
  });

  it("leaves every other place where it can be found again", () => {
    const text = `one ${image("x")} two ${image("y")} three`;
    const { short, position } = imageDataAside(text)!;
    for (const word of ["one", "![x]", ") two", "two", "![y]", ") three", "three"]) {
      expect(position(short.indexOf(word))).toBe(text.indexOf(word));
    }
    expect(position(short.length)).toBe(text.length);
    expect(position(0)).toBe(0);
  });

  it("is not counted as words", () => {
    expect(countWords(`One ${image("red square")} two`)).toBe(4);
  });

  it("is not sent to the AI chat, and does not make a note too long for it", () => {
    const note = { name: "Plan", text: `Before ${image("red", LONG)} after` };
    const [system] = requestMessages([{ role: "user", text: "?" }], note);
    expect(system.content).toContain("Before ![red](data:image/jpeg;base64,…) after");
    expect(system.content).not.toContain("Only its beginning");
    expect(isSentInPart(note)).toBe(false);
    expect(isSentInPart({ name: "Long", text: "a".repeat(MAX_NOTE_CHARS + 1) })).toBe(true);
  });
});

describe("a page, a PDF and a slide", () => {
  for (const [name, html] of [["page", markdownToHTML], ["slide", slideToHTML]] as const) {
    it(`show two pictures in one paragraph (${name})`, () => {
      setExtraMarks({ underline: true, spoilers: true });
      try {
        const out = html(`${image("a")} **bold** ${image("b")} ==marked==`);
        expect(out.match(/<img /g)).toHaveLength(2);
        expect(out.split(`src="${ADDRESS}"`)).toHaveLength(3);
        expect(out).toContain("<strong>bold</strong>");
        expect(out.match(/<mark/g)).toHaveLength(1);
        expect(out).not.toContain("<u>");
      } finally {
        setExtraMarks({ underline: false, spoilers: false });
      }
    });

    it(`show a picture of several megabytes, and one that is a link (${name})`, () => {
      const out = html(`![big](${LONG})\n\n[![big](${LONG})](https://a.b/)`);
      expect(out.split(`src="${LONG}"`)).toHaveLength(3);
      expect(out).toContain('href="https://a.b/"');
    });
  }

  it("leaves the data in code as it is written", () => {
    expect(markdownToHTML("```\n" + image("a") + "\n```")).toContain(image("a"));
  });
});

describe("the links of a note", () => {
  it("are found on a line with a large picture", () => {
    const line = `![big](${LONG}) [a](Plan.md)`;
    expect(markdownFileLinks(line).map((link) => link.path)).toEqual(["Plan.md"]);
    expect(protectedSpans(line).length).toBeGreaterThan(1);
  });
});

describe("the editor", () => {
  it("draws the picture and nothing in its data", () => {
    setExtraMarks({ underline: true, spoilers: true });
    try {
      const text = `${image("a")} ==x== ${image("b")} **y**`;
      const drawn = inlineReplacements(text, 0, { notePath: "" });
      expect(drawn.map((r) => text.slice(r.from, r.to))).toEqual([image("a"), "==x==", image("b"), "**y**"]);
      expect(drawn[0].html).toContain(`src="${ADDRESS}"`);
    } finally {
      setExtraMarks({ underline: false, spoilers: false });
    }
  });

  it("draws what is around a picture where it is, and keeps the data in code and in a link", () => {
    const text = `==a ${image("x")} **b**== \`${image("c")}\` [d](${ADDRESS}) ^e^`;
    const drawn = inlineReplacements(text, 0, { notePath: "" });
    expect(drawn.map((r) => text.slice(r.from, r.to))).toEqual([`==a ${image("x")} **b**==`, `\`${image("c")}\``, `[d](${ADDRESS})`, "^e^"]);
    expect(drawn[0].html).toMatch(/^<mark[^>]*>a <span.*<img .*<strong>b<\/strong><\/span><\/mark>$/);
    expect(drawn[1].html).toContain(image("c"));
    expect(drawn[2].html).toContain(ADDRESS);
    for (const piece of drawn) expect(piece.html).not.toMatch(/[\uE16A\uE16B]/);
  });

  it("draws a large picture, also when it is a link", () => {
    expect(inlineReplacements(`![big](${LONG})`, 0, { notePath: "" })[0].html).toContain(LONG);
    const [link] = inlineReplacements(`[![big](${LONG})](https://a.b/)`, 0, { notePath: "" });
    expect(link.html).toContain('href="https://a.b/"');
    expect(link.html).toContain(LONG);
    expect([...`[![big](${LONG})](https://a.b/)`.matchAll(linkPattern())]).toHaveLength(1);
  });

  it("keeps a drawn picture that only moved, and tells it where it is now", () => {
    const widget = (text: string, at: number) => {
      const [drawn] = inlineReplacements(text, at, { notePath: "" });
      return new RenderedMarkdownWidget(drawn.html, drawn.className, drawn.media ?? null);
    };
    const set: Record<string, string> = {};
    const dom = { querySelectorAll: () => [{ setAttribute: (name: string, value: string) => { set[name] = value; } }] } as unknown as HTMLElement;
    const view = {} as EditorView;
    const before = widget(image("a"), 10);
    expect(before.eq(widget(image("a"), 10))).toBe(true);
    const moved = widget(image("a"), 11);
    expect(moved.eq(before)).toBe(false);
    expect(moved.updateDOM(dom, view, before)).toBe(true);
    expect(set).toEqual({ "data-from": "11", "data-to": String(11 + image("a").length) });
    // Another picture, another size, and a picture that is a file not loaded yet are drawn anew.
    expect(widget(image("b"), 11).updateDOM(dom, view, before)).toBe(false);
    expect(widget(image("a|300"), 11).updateDOM(dom, view, before)).toBe(false);
    expect(widget("![a](https://a.b/c.png)", 11).updateDOM(dom, view, widget("![a](https://a.b/c.png)", 10))).toBe(false);
  });

  it("shows the size in place of the data, and keeps the text", () => {
    const text = `x\n${image("a")} and ${image("b")}\n`;
    const state = EditorState.create({ doc: text, extensions: foldedImageData() });
    const ranges: string[] = [];
    for (const set of state.facet(EditorView.decorations)) {
      if (typeof set === "function") continue;
      set.between(0, state.doc.length, (from, to) => { ranges.push(state.sliceDoc(from, to)); });
    }
    expect(ranges).toEqual([DATA, DATA]);
    expect(state.doc.toString()).toBe(text);
    // It follows the text.
    const typed = state.update({ changes: { from: 0, insert: "more\n" } }).state;
    const [set] = typed.facet(EditorView.decorations).filter((s) => typeof s !== "function");
    const first = (set as { iter: () => { from: number; to: number } }).iter();
    expect(typed.sliceDoc(first.from, first.to)).toBe(DATA);
  });
});
