import { describe, expect, it } from "vitest";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createReadingPlaces, type ReadingPlaces } from "../reading-place";

const LINE = 20;
const SCREEN = 100;

/** What a scroll effect holds: where it goes, and from which edge of the screen. */
interface Target {
  range: { head: number };
  y: string;
  yMargin: number;
}

/**
 * Just enough of an EditorView: every line is 20 high, the screen shows five,
 * and what it was told to scroll to happens when it is drawn, as in the app.
 */
function editor(text: string) {
  let target: Target | null = null;
  // How much higher the lines above the screen turn out to be, once drawn.
  let growth: number[] = [];
  let grown = 0;
  const view = {
    state: EditorState.create({ doc: text }),
    scrollDOM: { scrollTop: 0, clientHeight: SCREEN, get scrollHeight() { return Math.max(SCREEN, view.state.doc.lines * LINE); } },
    dispatch(spec: TransactionSpec) {
      const tr = view.state.update(spec);
      view.state = tr.state;
      for (const effect of tr.effects) target = effect.value as Target;
    },
    scrollSnapshot() {
      const { scrollTop } = view.scrollDOM;
      const line = view.state.doc.line(Math.floor(scrollTop / LINE) + 1);
      return EditorView.scrollIntoView(line.from, { y: "start", yMargin: (line.number - 1) * LINE - scrollTop });
    },
    lineBlockAtHeight: () => draw(),
  };
  const scroll = (top: number) => {
    const { scrollHeight, clientHeight } = view.scrollDOM;
    view.scrollDOM.scrollTop = Math.max(0, Math.min(top, scrollHeight - clientHeight));
  };
  function draw() {
    if (!target) return;
    const { range, y, yMargin } = target;
    const line = view.state.doc.lineAt(range.head).number;
    scroll(y === "end" ? line * LINE - SCREEN + yMargin : (line - 1) * LINE + grown - yMargin);
    grown += growth.shift() ?? 0;
    target = null;
  }
  return {
    view: view as unknown as EditorView,
    scroll,
    top: () => view.scrollDOM.scrollTop,
    cursor: () => view.state.doc.lineAt(view.state.selection.main.head).number,
    putCursor: (line: number) => view.dispatch({ selection: { anchor: view.state.doc.line(line).from } }),
    draw,
    /** Lines above the screen that get higher each time they are drawn. */
    grow: (...by: number[]) => { growth = by; },
    setText: (next: string) => { view.state = EditorState.create({ doc: next }); },
  };
}

type FakeEditor = ReturnType<typeof editor>;

/** Another tab comes to the front, the way the editors do it. */
function switchTab(places: ReadingPlaces, on: FakeEditor, from: string, to: string, text: string) {
  places.leave(on.view, from);
  on.setText(text);
  places.arrive(on.view, to);
}

const lines = (count: number, word = "line") => Array.from({ length: count }, (_, i) => `${word} ${i + 1}`).join("\n");
const A = lines(100);
const B = lines(80, "other");

describe("the place in each open tab", () => {
  it("is the top for a note that was not opened before", () => {
    const places = createReadingPlaces();
    const on = editor(A);
    on.putCursor(37);
    on.scroll(700);
    // With the same text, the editor has nothing to replace.
    places.leave(on.view, "a");
    places.arrive(on.view, "copy of a");
    expect(on.top()).toBe(0);
    expect(on.cursor()).toBe(1);
    on.scroll(700);
    switchTab(places, on, "copy of a", "b", B);
    expect(on.top()).toBe(0);
  });

  it("is where it was left, with the cursor, and part of the way into a line", () => {
    const places = createReadingPlaces();
    const on = editor(A);
    on.putCursor(37);
    on.scroll(707);
    switchTab(places, on, "a", "b", B);
    on.draw();
    on.scroll(300);
    switchTab(places, on, "b", "a", A);
    on.draw();
    expect(on.top()).toBe(707);
    expect(on.cursor()).toBe(37);
    switchTab(places, on, "a", "b", B);
    on.draw();
    expect(on.top()).toBe(300);
  });

  it("is found again by an editor made for the note, and one for a new note is left alone", () => {
    const places = createReadingPlaces();
    const live = editor(A);
    live.scroll(700);
    places.leave(live.view, "a");
    const source = editor(A);
    places.open(source.view, "a");
    source.draw();
    expect(source.top()).toBe(700);
    const other = editor(B);
    other.putCursor(3);
    places.open(other.view, "b");
    other.draw();
    expect(other.top()).toBe(0);
    expect(other.cursor()).toBe(3);
  });

  it("moves with its text when the note was changed in the meantime", () => {
    const places = createReadingPlaces();
    const on = editor(A);
    on.putCursor(37);
    on.scroll(700);
    switchTab(places, on, "a", "b", B);
    on.draw();
    switchTab(places, on, "b", "a", `new 1\nnew 2\nnew 3\n${A}`);
    on.draw();
    expect(on.top()).toBe(760);
    expect(on.cursor()).toBe(40);
  });

  it("stays inside a note that became shorter", () => {
    const places = createReadingPlaces();
    const on = editor(A);
    on.putCursor(90);
    on.scroll(1500);
    switchTab(places, on, "a", "b", B);
    on.draw();
    switchTab(places, on, "b", "a", lines(10));
    on.draw();
    expect(on.top()).toBeLessThanOrEqual(100);
    expect(on.cursor()).toBe(10);
  });

  it("stays the top and the end, also when lines were added there", () => {
    const places = createReadingPlaces();
    const on = editor(A);
    switchTab(places, on, "a", "b", B);
    on.draw();
    on.scroll(1e6);
    switchTab(places, on, "b", "a", `new\nnew\n${A}`);
    on.draw();
    expect(on.top()).toBe(0);
    switchTab(places, on, "a", "b", `${B}\nadded\nadded`);
    on.draw();
    expect(on.top()).toBe(82 * LINE - SCREEN);
  });

  it("gives way to a jump that was asked for", () => {
    const places = createReadingPlaces();
    const on = editor(A);
    on.scroll(700);
    switchTab(places, on, "a", "b", B);
    on.draw();
    switchTab(places, on, "b", "a", A);
    // The page goes to the heading of a link in the same moment.
    const at = on.view.state.doc.line(11).from;
    on.view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "start", yMargin: 0 }) });
    on.draw();
    expect(on.top()).toBe(200);
    expect(on.cursor()).toBe(11);
  });

  it("is found when what is above it turns out higher than guessed", () => {
    const places = createReadingPlaces();
    const on = editor(A);
    on.scroll(700);
    switchTab(places, on, "a", "b", B);
    on.grow(143, 20);
    switchTab(places, on, "b", "a", A);
    expect(on.top()).toBe(700 + 143 + 20);
  });

  it("is there at once, so that a tab can be passed faster than the screen is drawn", () => {
    const places = createReadingPlaces();
    const on = editor(A);
    on.scroll(700);
    switchTab(places, on, "a", "b", B);
    on.scroll(300);
    switchTab(places, on, "b", "a", A);
    switchTab(places, on, "a", "c", lines(60));
    expect(on.top()).toBe(0);
    switchTab(places, on, "c", "a", A);
    expect(on.top()).toBe(700);
  });

  it("is forgotten with the tab", () => {
    const places = createReadingPlaces();
    const on = editor(A);
    on.scroll(700);
    switchTab(places, on, "a", "b", B);
    on.draw();
    places.keepOnly(["b"]);
    switchTab(places, on, "b", "a", A);
    on.draw();
    expect(on.top()).toBe(0);
  });

  it("goes along when the file, or a folder it is in, is renamed", () => {
    const places = createReadingPlaces();
    const on = editor(A);
    on.scroll(700);
    switchTab(places, on, "/v/work/a.md", "/v/b.md", B);
    on.draw();
    places.rename("/v/work", "/v/job");
    places.rename("/v/job/a.md", "/v/job/plan.md");
    // The note in front is still the same one under its new name.
    expect(places.isRenamed("/v/work/a.md", "/v/job/plan.md")).toBe(true);
    expect(places.isRenamed("/v/b.md", "/v/job/plan.md")).toBe(false);
    expect(places.isRenamed("/v/b.md", "/v/b.md")).toBe(false);
    places.keepOnly(["/v/job/plan.md", "/v/b.md"]);
    // Done with: a new file can have the old name.
    expect(places.isRenamed("/v/work/a.md", "/v/job/plan.md")).toBe(false);
    switchTab(places, on, "/v/b.md", "/v/job/plan.md", A);
    on.draw();
    expect(on.top()).toBe(700);
  });
});
