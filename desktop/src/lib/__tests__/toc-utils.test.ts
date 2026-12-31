import { describe, expect, it } from "vitest";
import { extractHeadings, generateTocBlock, slugify, updateTocBlocks } from "../toc-utils";
import { findAnchorLine } from "../wiki-link-utils";

const slugs = (...headings: string[]) => extractHeadings(headings.map((text) => `## ${text}`).join("\n\n")).map((h) => h.slug);

describe("slugify", () => {
  // The cases github-slugger publishes for the way GitHub does it (test/fixtures.json).
  it.each([
    ["bravoCharlieDelta", "bravocharliedelta"],
    ["heading with a - dash", "heading-with-a---dash"],
    ["heading with an _ underscore", "heading-with-an-_-underscore"],
    ["heading with a period.txt", "heading-with-a-periodtxt"],
    ["exchange.bind_headers(exchange, routing [, bindCallback])", "exchangebind_headersexchange-routing--bindcallback"],
    ["apostrophe’s should be trimmed", "apostrophes-should-be-trimmed"],
    ["I ♥ unicode", "i--unicode"],
    ["en–dash", "endash"],
    ["😄 unicode emoji", "-unicode-emoji"],
    ["😄_😄 unicode emoji", "_-unicode-emoji"],
    ["😄 - an emoji", "---an-emoji"],
    ["Профили пользователей", "профили-пользователей"],
    ["Привет non-latin 你好", "привет-non-latin-你好"],
  ])("makes the slug GitHub makes: %s", (text, slug) => {
    expect(slugify(text)).toBe(slug);
  });

  it("reads the heading as it is shown, without its markup", () => {
    expect(slugify("**Goals** for `2026` ##")).toBe("goals-for-2026");
    expect(slugify("The _far_ part of snake_case")).toBe("the-far-part-of-snake_case");
    expect(slugify("Set `_private_` first")).toBe("set-_private_-first");
    expect(slugify("See [the docs](https://example.com/a_(b)) now")).toBe("see-the-docs-now");
    expect(slugify("See [[Plan#Scope|the scope]]")).toBe("see-the-scope");
    expect(slugify('[![build](a.png)](https://example.com)Status<a name="s"></a>')).toBe("status");
  });
});

describe("the slugs of a note's headings", () => {
  it("get a number when they are taken", () => {
    expect(slugs("Setup", "Setup", "Setup")).toEqual(["setup", "setup-1", "setup-2"]);
    expect(slugs("echo", "echo", "echo 1", "echo-1", "echo")).toEqual(["echo", "echo-1", "echo-1-1", "echo-1-2", "echo-2"]);
    expect(slugs("foxtrot-1", "foxtrot", "foxtrot")).toEqual(["foxtrot-1", "foxtrot", "foxtrot-2"]);
  });

  it("are all different when the headings end in numbers", () => {
    expect(slugs("Phase 2", "Phase 2", "Phase")).toEqual(["phase-2", "phase-2-1", "phase"]);
  });

  it("do not depend on which levels are asked for", () => {
    expect(extractHeadings("# Plan\n\n## Plan", 2).map((h) => h.slug)).toEqual(["plan-1"]);
  });
});

describe("a table of contents written into a note", () => {
  const note = "<!-- toc -->\n<!-- /toc -->\n\n# Pros & cons\n\n## Über uns\n\n## Phase 2\n\n## Phase 2\n";

  it("has links that lead to their headings", () => {
    const toc = generateTocBlock(note);
    const links = [...toc.matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1]);
    expect(links).toEqual(["pros--cons", "über-uns", "phase-2", "phase-2-1"]);
    expect(links.map((text) => findAnchorLine(note, { type: "heading", text }))).toEqual([4, 6, 8, 10]);
  });

  it("is written the same the second time", () => {
    const once = updateTocBlocks(note.replace("<!-- toc -->\n", "<!-- toc -->\nold\n"));
    expect(once).toContain("(#pros--cons)");
    expect(updateTocBlocks(once)).toBe(once);
  });
});
