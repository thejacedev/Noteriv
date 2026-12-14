import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { getIndentUnit, indentUnit } from "@codemirror/language";
import { indentMore } from "@codemirror/commands";
import { indentExtension } from "../indent-setting";
import { currentTabSize, onTabSizeChange, setTabSize, tabSizeOf } from "../tab-size";
import { DEFAULT_SETTINGS } from "../settings";

describe("the tab size setting", () => {
  it("accepts the sizes the settings offer and falls back to the default for anything else", () => {
    expect(tabSizeOf(2)).toBe(2);
    expect(tabSizeOf(4)).toBe(4);
    expect(tabSizeOf(8)).toBe(8);
    expect(tabSizeOf(0)).toBe(4);
    expect(tabSizeOf(3.5)).toBe(4);
    expect(tabSizeOf("4")).toBe(4);
    expect(tabSizeOf(undefined)).toBe(4);
    expect(tabSizeOf(64)).toBe(4);
  });

  it("starts at the default the settings show", () => {
    expect(currentTabSize()).toBe(DEFAULT_SETTINGS.tabSize);
  });

  it("tells its listeners when it changes, and only then", () => {
    let calls = 0;
    const stop = onTabSizeChange(() => calls++);
    setTabSize(2);
    setTabSize(2);
    expect(calls).toBe(1);
    expect(currentTabSize()).toBe(2);
    setTabSize("nonsense");
    expect(calls).toBe(2);
    expect(currentTabSize()).toBe(4);
    stop();
    setTabSize(8);
    expect(calls).toBe(2);
    setTabSize(4);
  });

  it("is how far Tab indents a line", () => {
    for (const size of [2, 4, 8]) {
      let state = EditorState.create({ doc: "- item", extensions: [indentExtension(size)] });
      expect(state.tabSize).toBe(size);
      expect(getIndentUnit(state)).toBe(size);
      indentMore({ state, dispatch: (tr) => (state = tr.state) });
      expect(state.doc.toString()).toBe(" ".repeat(size) + "- item");
    }
  });

  it("was two spaces before the setting was connected", () => {
    const state = EditorState.create({ doc: "- item" });
    expect(state.facet(indentUnit)).toBe("  ");
  });
});
