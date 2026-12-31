import { EditorSelection, EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toolbarPosition } from "@/components/markdown/selection-toolbar";
import { toggleUnderline, wrapSelection } from "../editor-commands";
import { setExtraMarks } from "../extra-marks";
import { mergeSettings } from "../settings";
import { onToolbarPlaceChange, setToolbarPlace, toolbarAtSelection, toolbarOnTop, toolbarPlaceOf } from "../toolbar-place";

describe("the setting", () => {
  afterEach(() => setToolbarPlace("top"));

  it("is above the note, as it was, until something else is picked", () => {
    expect(mergeSettings({}).formattingToolbar).toBe("top");
    expect(mergeSettings({ formattingToolbar: "nonsense" as never }).formattingToolbar).toBe("top");
    expect(["top", "selection", "both", "off"].map(toolbarPlaceOf)).toEqual(["top", "selection", "both", "off"]);
    expect((["top", "selection", "both", "off"] as const).map(toolbarOnTop)).toEqual([true, false, true, false]);
  });

  it("tells open editors when the toolbar beside the text comes or goes", () => {
    const heard = vi.fn();
    const stop = onToolbarPlaceChange(heard);
    setToolbarPlace("selection");
    setToolbarPlace("both");
    expect([toolbarAtSelection(), heard.mock.calls.length]).toEqual([true, 1]);
    setToolbarPlace("off");
    stop();
    setToolbarPlace("both");
    expect([toolbarAtSelection(), heard.mock.calls.length]).toEqual([true, 2]);
  });
});

describe("toolbarPosition", () => {
  const area = { left: 100, right: 700, top: 50, bottom: 450 };
  const size = { width: 200, height: 30 };
  const at = (left: number, top: number) => ({ left, right: left, top, bottom: top + 20 });

  it("is above the middle of a selection on one line", () => {
    expect(toolbarPosition(at(300, 200), at(400, 200), area, size)).toEqual({ left: 250, top: 164 });
  });

  it("is above the start of a selection over several lines", () => {
    expect(toolbarPosition(at(300, 200), at(150, 240), area, size)).toEqual({ left: 300, top: 164 });
  });

  it("stays where it is when its own button moved the text", () => {
    expect(toolbarPosition(at(330, 200), at(430, 200), area, size, 250)?.left).toBe(250);
    expect(toolbarPosition(at(330, 200), at(430, 200), area, size, 690)?.left).toBe(494);
  });

  it("stays inside the editor", () => {
    expect(toolbarPosition(at(102, 200), at(130, 200), area, size)?.left).toBe(106);
    expect(toolbarPosition(at(680, 200), at(690, 200), area, size)?.left).toBe(494);
  });

  it("is below the text without room above it, and over it without room there either", () => {
    expect(toolbarPosition(at(300, 60), at(400, 80), area, size)?.top).toBe(106);
    expect(toolbarPosition(at(300, 10), at(400, 440), area, size)?.top).toBe(56);
  });

  it("is nowhere when the selected text is scrolled away", () => {
    expect(toolbarPosition(at(300, 0), at(400, 20), area, size)).toBeNull();
    expect(toolbarPosition(at(300, 460), at(400, 480), area, size)).toBeNull();
  });
});

describe("wrapping the selected text", () => {
  function press(text: string, from: number, to: number, run: (view: EditorView) => void) {
    let state = EditorState.create({ doc: text, selection: EditorSelection.single(from, to) });
    const view = {
      get state() { return state; },
      dispatch: (spec: Parameters<EditorState["update"]>[0]) => { state = state.update(spec).state; },
      focus: () => {},
    } as unknown as EditorView;
    const once = () => {
      run(view);
      const { from: a, to: b } = state.selection.main;
      return `${state.sliceDoc(0, a)}[${state.sliceDoc(a, b)}]${state.sliceDoc(b)}`;
    };
    return { once };
  }

  it("keeps the words selected, and takes the marks away again", () => {
    const bold = press("one two three", 4, 7, (view) => wrapSelection(view, "**", "**"));
    expect(bold.once()).toBe("one **[two]** three");
    expect(bold.once()).toBe("one [two] three");
  });

  it("leaves spaces at the ends outside: bold does not start or end with one", () => {
    expect(press("one two three", 3, 8, (view) => wrapSelection(view, "**", "**")).once()).toBe("one **[two]** three");
    expect(press("one  two", 3, 5, (view) => wrapSelection(view, "**", "**")).once()).toBe("one**[  ]**two");
    expect(press("one", 1, 1, (view) => wrapSelection(view, "**", "**")).once()).toBe("o**[]**ne");
  });

  it("underlines with the marks that are on", () => {
    const shown = press("one", 0, 3, toggleUnderline);
    expect(shown.once()).toBe("<u>[one]</u>");
    setExtraMarks({ spoilers: false, underline: true });
    expect(press("one", 0, 3, toggleUnderline).once()).toBe("++[one]++");
    setExtraMarks({ spoilers: false, underline: false });
  });
});
