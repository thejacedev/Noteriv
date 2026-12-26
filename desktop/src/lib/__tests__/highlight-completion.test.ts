import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { CompletionContext } from "@codemirror/autocomplete";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";

import { highlightColorCompletions } from "../highlight-completion";

/** The suggestions with the cursor at the end of the note. */
function suggest(doc: string) {
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return highlightColorCompletions(new CompletionContext(state, doc.length, false));
}

describe("highlightColorCompletions", () => {
  it("offers the colors after a == that opens a highlight, each putting in its emoji", () => {
    const result = suggest("Read this ==");
    expect(result?.from).toBe("Read this ==".length);
    expect(result?.options.map((o) => o.label)).toEqual(["Red", "Orange", "Yellow", "Green", "Blue", "Purple", "Brown", "Black", "White"]);
    expect(result?.options.map((o) => o.apply)).toEqual(["🔴", "🟠", "🟡", "🟢", "🔵", "🟣", "🟤", "⚫", "⚪"]);
    expect(result?.options[0].type).toBe("hl-red");
  });

  it("offers nothing after the == that closes a highlight", () => {
    expect(suggest("Read ==this==")).toBeNull();
  });

  it("offers nothing in a code block, in inline code or in the properties", () => {
    expect(suggest("```\nif a ==")).toBeNull();
    expect(suggest("Say `a ==")).toBeNull();
    expect(suggest("---\ntitle: a ==")).toBeNull();
  });

  it("offers nothing for a heading's underline", () => {
    expect(suggest("A heading\n==")).toBeNull();
    expect(suggest("\n==")).not.toBeNull();
  });
});
