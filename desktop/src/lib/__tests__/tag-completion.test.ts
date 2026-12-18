import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { countTags, openNoteTags, rankTags, tagBeforeCursor } from "../tag-completion";

describe("tagBeforeCursor", () => {
  const at = (line: string) => tagBeforeCursor(line, line.length);

  it("finds a tag being typed after a space", () => {
    expect(at("see #pro")).toEqual({ start: 5, typed: "pro" });
  });

  it("offers tags for a bare # in a sentence", () => {
    expect(at("see #")).toEqual({ start: 5, typed: "" });
  });

  it("finds a tag at the start of a line once a letter is typed", () => {
    expect(at("#p")).toEqual({ start: 1, typed: "p" });
    expect(at("  #p")).toEqual({ start: 3, typed: "p" });
  });

  it("leaves a # at the start of a line alone: it may be a heading", () => {
    expect(at("#")).toBeNull();
    expect(at("  #")).toBeNull();
    expect(at("##")).toBeNull();
  });

  it("leaves a heading alone", () => {
    expect(at("# Title #pro")).toBeNull();
    expect(at("## Title")).toBeNull();
  });

  it("follows nested tags", () => {
    expect(at("x #project/al")).toEqual({ start: 3, typed: "project/al" });
  });

  it("needs a space or the line start before the #", () => {
    expect(at("C#")).toBeNull();
    expect(at("page.html#top")).toBeNull();
    expect(at("[[Note#Head")).toBeNull();
  });

  it("needs a letter first, as a tag does", () => {
    expect(at("issue #12")).toBeNull();
  });
});

describe("rankTags", () => {
  const tags = [
    { tag: "ia", count: 2 },
    { tag: "IA", count: 9 },
    { tag: "idea", count: 5 },
    { tag: "project/ia", count: 3 },
    { tag: "work", count: 7 },
  ];

  it("puts tags that start with the text first, most used first, then the rest that contain it", () => {
    expect(rankTags(tags, "i").map((t) => t.tag)).toEqual(["IA", "idea", "ia", "project/ia"]);
  });

  it("matches without regard to case and keeps each tag as written", () => {
    expect(rankTags(tags, "Ia").map((t) => t.tag)).toEqual(["IA", "ia", "project/ia"]);
  });

  it("lists every tag by use for a bare #", () => {
    expect(rankTags(tags, "").map((t) => t.tag)).toEqual(["IA", "work", "idea", "project/ia", "ia"]);
  });

  it("does not offer back exactly what was typed", () => {
    expect(rankTags(tags, "work")).toEqual([]);
  });
});

describe("countTags", () => {
  it("counts notes, uses the open note as it is now, and not as it was saved", () => {
    const saved = [
      { filePath: "/v/a.md", allTags: ["work", "idea"] },
      { filePath: "/v/b.md", allTags: ["work"] },
      // Saved by auto-save half way through typing #idea.
      { filePath: "/v/open.md", allTags: ["id"] },
    ];
    const counts = countTags(saved, "/v/open.md", ["work"]);
    expect(Object.fromEntries(counts.map((c) => [c.tag, c.count]))).toEqual({ work: 3, idea: 1 });
  });
});

describe("openNoteTags", () => {
  it("takes the body and the tags property, without the tag being typed", () => {
    const doc = "---\ntags: [alpha, beta]\n---\nText #gamma and #del";
    const state = EditorState.create({ doc });
    const from = doc.length - 3; // just after the last #
    expect(openNoteTags(state, from, doc.length).sort()).toEqual(["alpha", "beta", "gamma"]);
  });
});
