/**
 * Shows a note in an editor in its text direction (issue 145): the one in its
 * YAML, read as it is typed, or the setting. See `text-direction.ts`.
 *
 * CodeMirror takes the direction from the page. In a note that runs right to
 * left some lines and pieces do not: they are marked here, and it is told
 * about them, so that the cursor moves through them the way they are shown.
 */
import { EditorSelection, RangeSetBuilder, StateEffect, StateField, type EditorState, type Extension, type Line, type SelectionRange, type Text } from "@codemirror/state";
import { BlockType, Decoration, Direction, EditorView, ViewPlugin, keymap, type Command, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { propertiesEndLine } from "./hidden-properties";
import {
  defaultDirection,
  directionInYaml,
  leftToRightLines,
  leftToRightPieces,
  onDefaultDirectionChange,
  type TextDirection,
} from "./text-direction";

const defaultChanged = StateEffect.define<TextDirection>();

function ownDirectionOf(doc: Text): TextDirection | null {
  const end = propertiesEndLine(doc);
  return end === null ? null : directionInYaml(doc.sliceString(doc.line(1).to + 1, doc.line(end).from));
}

const direction = StateField.define<{ own: TextDirection | null; fallback: TextDirection }>({
  create: (state) => ({ own: ownDirectionOf(state.doc), fallback: defaultDirection() }),
  update(value, tr) {
    const own = tr.docChanged ? ownDirectionOf(tr.state.doc) : value.own;
    let fallback = value.fallback;
    for (const effect of tr.effects) if (effect.is(defaultChanged)) fallback = effect.value;
    return own === value.own && fallback === value.fallback ? value : { own, fallback };
  },
  provide: (field) => {
    const isRtl = ({ own, fallback }: { own: TextDirection | null; fallback: TextDirection }) => (own ?? fallback) === "rtl";
    return [
      EditorView.contentAttributes.from(field, (value): Record<string, string> => (isRtl(value) ? { dir: "rtl" } : {})),
      EditorView.editorAttributes.from(field, (value): Record<string, string> => (isRtl(value) ? { class: "cm-rtl" } : {})),
      EditorView.perLineTextDirection.from(field, isRtl),
    ];
  },
});

/** Whether the note in this editor runs right to left. */
export function runsRightToLeft(state: EditorState): boolean {
  const value = state.field(direction, false);
  return value ? (value.own ?? value.fallback) === "rtl" : false;
}

const ltrLine = Decoration.line({ class: "cm-ltr-line" });
const ltrPiece = Decoration.mark({ class: "cm-ltr-piece", bidiIsolate: Direction.LTR });

const leftToRightParts = ViewPlugin.fromClass(
  class {
    lines: DecorationSet = Decoration.none;
    pieces: DecorationSet = Decoration.none;
    private blocks: [number, number][] = [];

    constructor(view: EditorView) {
      this.build(view, true);
    }

    update(update: ViewUpdate) {
      const turned = runsRightToLeft(update.startState) !== runsRightToLeft(update.state);
      if (turned || update.docChanged || (update.viewportChanged && runsRightToLeft(update.state))) {
        this.build(update.view, turned || update.docChanged);
      }
    }

    private build(view: EditorView, changed: boolean) {
      if (!runsRightToLeft(view.state)) {
        this.lines = this.pieces = Decoration.none;
        return;
      }
      const { doc } = view.state;
      if (changed) this.blocks = leftToRightLines(doc.iterLines());
      const lines = new RangeSetBuilder<Decoration>();
      const pieces = new RangeSetBuilder<Decoration>();
      let next = 0;
      let last = 0;
      for (const { from, to } of view.visibleRanges) {
        for (let n = Math.max(last + 1, doc.lineAt(from).number); n <= doc.lines; n++) {
          const line = doc.line(n);
          if (line.from > to) break;
          last = n;
          while (next < this.blocks.length && this.blocks[next][1] < n) next++;
          if (this.blocks[next]?.[0] <= n) {
            lines.add(line.from, line.from, ltrLine);
          } else {
            for (const [start, end] of leftToRightPieces(line.text)) pieces.add(line.from + start, line.from + end, ltrPiece);
          }
        }
      }
      this.lines = lines.finish();
      this.pieces = pieces.finish();
    }
  },
  {
    provide: (plugin) => [
      EditorView.decorations.of((view) => view.plugin(plugin)?.lines ?? Decoration.none),
      EditorView.decorations.of((view) => view.plugin(plugin)?.pieces ?? Decoration.none),
      EditorView.bidiIsolatedRanges.of((view) => view.plugin(plugin)?.pieces ?? Decoration.none),
    ],
  }
);

/**
 * Where the row of the screen that `range` is in ends in the line's text, or
 * begins. A line is broken into rows in the order it is read, so a row is one
 * piece of it, whatever way the words in it run. Null when a place in the
 * line is not on the screen.
 */
function rowEdge(view: EditorView, line: Line, range: SelectionRange, forward: boolean): number | null {
  const here = view.coordsAtPos(range.head, range.assoc < 0 ? -1 : 1);
  if (!here) return null;
  const side = forward ? -1 : 1;
  let inRow = range.head;
  let beyond = forward ? line.to + 1 : line.from - 1;
  while (Math.abs(beyond - inRow) > 1) {
    const middle = Math.trunc((inRow + beyond) / 2);
    const there = view.coordsAtPos(middle, side);
    if (!there) return null;
    if (forward ? there.top < here.bottom : there.bottom > here.top) inRow = middle;
    else beyond = middle;
  }
  return inRow;
}

/**
 * Where Home and End go in a line with text that runs against the line's
 * direction, or null for any other line. CodeMirror goes to the edge of the
 * row on the screen. In such a line that can be the middle of its text:
 * English words at the end of a Persian line begin at that edge.
 */
function lineEdge(view: EditorView, range: SelectionRange, forward: boolean): number | null {
  const block = view.lineBlockAt(range.head);
  if (block.type !== BlockType.Text) return null;
  const line = view.state.doc.lineAt(range.head);
  if (block.from !== line.from || block.to !== line.to) return null;
  const along = view.textDirectionAt(line.from);
  if (view.bidiSpans(line).every((span) => span.dir === along)) return null;
  const edge = rowEdge(view, line, range, forward);
  if (edge === null || forward || edge !== line.from) return edge;
  const text = line.from + (/^\s*/.exec(line.text)?.[0].length ?? 0);
  return range.head === text || text === line.to ? edge : text;
}

function toLineEdge(forward: (view: EditorView) => boolean, extend: boolean): Command {
  return (view) => {
    const towards = forward(view);
    const edges = view.state.selection.ranges.map((range) => lineEdge(view, range, towards));
    if (edges.every((edge) => edge === null)) return false;
    const ranges = view.state.selection.ranges.map((range, i) => {
      const head = edges[i] ?? view.moveToLineBoundary(range, towards).head;
      return extend ? EditorSelection.range(range.anchor, head) : EditorSelection.cursor(head, towards ? -1 : 1);
    });
    const selection = EditorSelection.create(ranges, view.state.selection.mainIndex);
    view.dispatch({ selection, scrollIntoView: true, userEvent: "select" });
    return true;
  };
}

const forwardIs = (side: Direction) => (view: EditorView) => view.textDirectionAt(view.state.selection.main.head) === side;

const lineEdgeKeys = keymap.of([
  { key: "Home", run: toLineEdge(() => false, false), shift: toLineEdge(() => false, true) },
  { key: "End", run: toLineEdge(() => true, false), shift: toLineEdge(() => true, true) },
  { mac: "Cmd-ArrowLeft", run: toLineEdge(forwardIs(Direction.RTL), false), shift: toLineEdge(forwardIs(Direction.RTL), true) },
  { mac: "Cmd-ArrowRight", run: toLineEdge(forwardIs(Direction.LTR), false), shift: toLineEdge(forwardIs(Direction.LTR), true) },
]);

/**
 * CodeMirror draws the selection itself, and in a row whose text ends in the
 * other direction it leaves part of it out: English words at the end of a
 * Persian line stay unmarked. The page marks them all, as it does in View. It
 * knows one selection only, so with several CodeMirror goes on drawing.
 */
const pageDrawsSelection = EditorView.editorAttributes.compute([direction, "selection"], (state): Record<string, string> =>
  runsRightToLeft(state) && state.selection.ranges.length === 1 ? { class: "cm-page-selection" } : {}
);

const SELECTED = { background: "color-mix(in srgb, var(--accent) 30%, transparent) !important" };

const LTR = { direction: "ltr", textAlign: "left" };
const LTR_PIECE = { direction: "ltr", unicodeBidi: "isolate" };

const theme = EditorView.baseTheme({
  "&.cm-rtl .cm-ltr-line": LTR,
  "&.cm-rtl .cm-ltr-piece": LTR_PIECE,
  "&.cm-rtl .md-codeblock, &.cm-rtl .md-codeblock-plugin": LTR,
  "&.cm-rtl .md-inline-code code, &.cm-rtl .md-inline-html kbd, &.cm-rtl .md-math-inline, &.cm-rtl .math-inline-widget": LTR_PIECE,
  "&.cm-rtl.cm-page-selection .cm-selectionBackground": { display: "none" },
  "&.cm-rtl.cm-page-selection .cm-line::selection": SELECTED,
  "&.cm-rtl.cm-page-selection .cm-line ::selection": SELECTED,
  // The room CodeMirror leaves beside a line's text is at the side it starts on.
  "&.cm-rtl .cm-line:not([class*='md-']):not(.cm-ltr-line):not(.cm-callout-line)": { paddingLeft: "2px", paddingRight: "6px" },
});

/** Goes into an editor's setup. The editor then shows each note in its direction. */
export function textDirection(): Extension {
  const follow = ViewPlugin.define((view) => {
    const stop = onDefaultDirectionChange(() => {
      view.dispatch({ effects: defaultChanged.of(defaultDirection()) });
    });
    return { destroy: stop };
  });
  return [direction, pageDrawsSelection, leftToRightParts, lineEdgeKeys, theme, follow];
}
