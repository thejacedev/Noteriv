/**
 * Moving the blocks of a note with the mouse, in Live mode (issue 156).
 *
 * A handle shows in the margin beside the block under the pointer. Dragged, it
 * takes the block with it, or every block the selection touches; a line shows
 * where they will go. What the note becomes is worked out in `note-blocks.ts`.
 *
 * Beside the handle is a + that adds an empty line below the block (issue
 * 187). An empty line has the + alone.
 *
 * This follows the pointer itself. The page's own drag and drop does not reach
 * a WebView2 window that takes files from outside, and carries text that other
 * places would take for a drop of theirs.
 */

import { EditorSelection, type EditorState, type Extension, type Text } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { foldEffect, foldedRanges, indentUnit } from "@codemirror/language";
import { isolateHistory } from "@codemirror/commands";
import { blockHandlesShown, onBlockHandlesChange } from "./block-handles";
import { runsRightToLeft } from "./direction-setting";
import {
  blocksTouched,
  dropSpots,
  isSamePlace,
  moveBlocks,
  placeBelow,
  readBlocks,
  withFolded,
  type DropSpot,
  type HiddenLines,
  type NoteBlock,
  type NoteBlocks,
} from "./note-blocks";

/** How far the pointer goes before a press on the handle is a drag. */
const DRAG_STARTS_AT = 4;
/** How far to the side the pointer goes for one level of a list. */
const LEVEL_WIDTH = 28;
/** How close to the top or bottom the pointer scrolls the note, and how fast at most, in pixels a second. */
const SCROLL_ZONE = 48;
const SCROLL_SPEED = 1400;
// Between the edge of the note and the fold arrow.
const HANDLE = { width: 12, height: 22, fromText: 32 };
const ADD = { width: 16, fromText: 49 };
/** How far outside the note the pointer can be: an item that goes a level out is dragged towards the edge. */
const OUTSIDE = 120;

const read = new WeakMap<Text, NoteBlocks>();

function blocksOf(doc: Text): NoteBlocks {
  let note = read.get(doc);
  if (!note) {
    note = readBlocks(doc.toString());
    read.set(doc, note);
  }
  return note;
}

/** The lines hidden by folds, counted from 0. The properties are no block, so their fold is of no interest. */
function hiddenLines(state: EditorState, body: number): HiddenLines[] {
  const hidden: HiddenLines[] = [];
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    const first = state.doc.lineAt(from).number;
    const last = state.doc.lineAt(to).number - 1;
    if (first > body && last >= first) hidden.push({ first, last });
  });
  return hidden;
}

/** The lines the selection touches, counted from 0. One that ends at the start of a line leaves that line out. */
function selectedLines(state: EditorState): { first: number; last: number } | null {
  const { from, to, empty } = state.selection.main;
  if (empty) return null;
  const end = state.doc.lineAt(to);
  const first = state.doc.lineAt(from).number - 1;
  return { first, last: Math.max(first, end.number - (to === end.from ? 2 : 1)) };
}

interface Drag {
  note: NoteBlocks;
  run: NoteBlock[];
  /** The places to drop at, those with the same line above together, from the top down. */
  places: DropSpot[][];
  spot: DropSpot | null;
  x: number;
  y: number;
}

class BlockDrag {
  private readonly handle = document.createElement("div");
  private readonly add = document.createElement("div");
  /** The line the + is beside. */
  private addAt: number | null = null;
  private readonly line = document.createElement("div");
  private readonly shade = document.createElement("div");
  private readonly label = document.createElement("div");
  private block: NoteBlock | null = null;
  private pressed: { x: number; y: number; block: NoteBlock; pointer: number; extend: boolean } | null = null;
  private drag: Drag | null = null;
  private pointer: { x: number; y: number } | null = null;
  private frame = 0;
  private scrolledAt = 0;
  private readonly stopFollowing: () => void;

  constructor(private readonly view: EditorView) {
    this.handle.className = "cm-block-handle";
    this.handle.title = "Drag to move\nClick to select";
    // Two columns of dots.
    this.handle.innerHTML =
      '<svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true"><circle cx="2.5" cy="3" r="1.3"/><circle cx="7.5" cy="3" r="1.3"/><circle cx="2.5" cy="8" r="1.3"/><circle cx="7.5" cy="8" r="1.3"/><circle cx="2.5" cy="13" r="1.3"/><circle cx="7.5" cy="13" r="1.3"/></svg>';
    this.add.className = "cm-block-add";
    this.add.title = "Add a line below";
    this.add.innerHTML =
      '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9"/></svg>';
    this.line.className = "cm-block-drop";
    this.shade.className = "cm-block-shade";
    this.label.className = "cm-block-label";
    for (const part of [this.handle, this.add, this.line, this.shade, this.label]) {
      part.setAttribute("aria-hidden", "true");
      part.style.display = "none";
    }
    // In the part that scrolls, so that they stay beside their text.
    view.scrollDOM.append(this.shade, this.line, this.handle, this.add);
    view.dom.append(this.label);
    view.scrollDOM.addEventListener("mousemove", this.onMove);
    view.scrollDOM.addEventListener("mouseleave", this.onLeave);
    this.handle.addEventListener("pointerdown", this.onPress);
    // The editor keeps the focus, and the selection until the line is there.
    this.add.addEventListener("mousedown", (event) => event.preventDefault());
    this.add.addEventListener("click", this.onAdd);
    this.stopFollowing = onBlockHandlesChange(() => {
      if (!blockHandlesShown()) this.reset();
    });
  }

  update(update: ViewUpdate) {
    // Text that changes under a drag, by a sync say, leaves nothing to go by.
    if (update.docChanged) this.reset();
    else if (this.addAt !== null && !this.drag && update.geometryChanged) this.schedule();
  }

  destroy() {
    this.reset();
    this.stopFollowing();
    this.view.scrollDOM.removeEventListener("mousemove", this.onMove);
    this.view.scrollDOM.removeEventListener("mouseleave", this.onLeave);
    for (const part of [this.handle, this.add, this.line, this.shade, this.label]) part.remove();
  }

  private reset() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.block = null;
    this.addAt = null;
    this.pointer = null;
    this.handle.style.display = "none";
    this.add.style.display = "none";
    this.release();
  }

  // The handle

  private readonly onMove = (event: MouseEvent) => {
    if (this.pressed) return;
    // While text is being selected the handle would only be in the way.
    this.pointer = event.buttons === 0 ? { x: event.clientX, y: event.clientY } : null;
    this.schedule();
  };

  private readonly onLeave = () => {
    if (this.pressed) return;
    this.pointer = null;
    this.schedule();
  };

  private schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.drag) this.follow();
      else if (!this.pressed) this.place();
    });
  }

  /** Puts the handle beside the block the pointer is at, and the + beside it or beside an empty line. */
  private place() {
    const { view } = this;
    this.block = null;
    this.addAt = null;
    if (this.pointer && blockHandlesShown() && !view.state.readOnly) {
      const height = this.pointer.y - view.documentTop;
      if (height >= 0 && height <= view.contentHeight) {
        const line = view.state.doc.lineAt(view.lineBlockAtHeight(height).from).number - 1;
        const note = blocksOf(view.state.doc);
        this.block = blocksTouched(note, line, line)[0] ?? null;
        this.addAt = this.block ? this.block.first : line >= note.body ? line : null;
      }
    }
    this.handle.style.display = this.block ? "" : "none";
    this.add.style.display = this.addAt !== null ? "" : "none";
    if (this.addAt === null) return;
    const row = this.rowOf(this.addAt);
    const middle = (row.top + row.bottom) / 2 - HANDLE.height / 2;
    for (const [part, place] of [[this.handle, HANDLE], [this.add, ADD]] as const) {
      const { left, top } = this.inScroller(this.margin(place), middle);
      part.style.left = `${left}px`;
      part.style.top = `${top}px`;
    }
  }

  private readonly onAdd = (event: MouseEvent) => {
    const { view } = this;
    const { doc } = view.state;
    if (this.addAt === null || view.state.readOnly) return;
    const note = blocksOf(doc);
    const place = placeBelow(note, this.addAt, hiddenLines(view.state, note.body));
    if (!place) return;
    const { to } = doc.line(place.after + 1);
    const insert = place.gap ? "\n\n" : "\n";
    view.dispatch({
      changes: { from: to, insert },
      selection: EditorSelection.cursor(to + insert.length),
      annotations: isolateHistory.of("full"),
      userEvent: "input",
      scrollIntoView: true,
    });
    view.focus();
    // It stays under the pointer, for one more.
    this.pointer = { x: event.clientX, y: event.clientY };
    this.schedule();
  };

  /** The first row of a line on the screen. */
  private rowOf(line: number): { top: number; bottom: number } {
    const { view } = this;
    const at = view.state.doc.line(line + 1);
    const block = view.lineBlockAt(at.from);
    const top = block.top + view.documentTop;
    // Something drawn in place of the text, such as a table, has no rows to go by.
    const tallest = Math.min(block.height, view.defaultLineHeight * 2.5);
    const row = view.coordsAtPos(at.from + (/^\s*/.exec(at.text)?.[0].length ?? 0), 1);
    if (row && row.top >= top - 1 && row.bottom <= top + tallest + 1) return row;
    const { node } = view.domAtPos(at.from);
    const drawn = (node instanceof Element ? node : node.parentElement)?.closest(".cm-line")?.querySelector("[contenteditable=false]:not(.cm-fold-arrow)")?.getBoundingClientRect();
    if (drawn && drawn.height > 0) return { top: drawn.top, bottom: drawn.top + Math.min(drawn.height, view.defaultLineHeight * 1.5) };
    return { top, bottom: top + Math.min(block.height, view.defaultLineHeight * 1.4) };
  }

  private get toLeft(): boolean {
    return runsRightToLeft(this.view.state);
  }

  private margin({ width, fromText }: { width: number; fromText: number }): number {
    const text = this.view.contentDOM.getBoundingClientRect();
    return this.toLeft ? text.right + fromText - width : text.left - fromText;
  }

  private inScroller(x: number, y: number): { left: number; top: number } {
    const { scrollDOM } = this.view;
    const box = scrollDOM.getBoundingClientRect();
    return { left: x - box.left + scrollDOM.scrollLeft, top: y - box.top + scrollDOM.scrollTop };
  }

  // Dragging

  private readonly onPress = (event: PointerEvent) => {
    if (event.button !== 0 || !this.block || this.pressed) return;
    // The selection and the cursor stay as they are.
    event.preventDefault();
    event.stopPropagation();
    this.pressed = { x: event.clientX, y: event.clientY, block: this.block, pointer: event.pointerId, extend: event.shiftKey };
    window.addEventListener("pointermove", this.onDrag);
    window.addEventListener("pointerup", this.onRelease);
    window.addEventListener("pointercancel", this.onCancel);
    window.addEventListener("blur", this.onCancel);
    window.addEventListener("keydown", this.onKey, true);
  };

  private release() {
    this.pressed = null;
    this.drag = null;
    window.removeEventListener("pointermove", this.onDrag);
    window.removeEventListener("pointerup", this.onRelease);
    window.removeEventListener("pointercancel", this.onCancel);
    window.removeEventListener("blur", this.onCancel);
    window.removeEventListener("keydown", this.onKey, true);
    for (const part of [this.line, this.shade, this.label]) part.style.display = "none";
    document.documentElement.classList.remove("dragging-block");
  }

  private readonly onCancel = () => this.reset();

  private readonly onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    this.reset();
  };

  private readonly onDrag = (event: PointerEvent) => {
    if (!this.pressed || event.pointerId !== this.pressed.pointer) return;
    this.pointer = { x: event.clientX, y: event.clientY };
    if (!this.drag) {
      if (Math.hypot(event.clientX - this.pressed.x, event.clientY - this.pressed.y) < DRAG_STARTS_AT) return;
      this.start(this.pressed.block);
    }
    this.schedule();
  };

  private start(block: NoteBlock) {
    const { state } = this.view;
    const note = blocksOf(state.doc);
    const hidden = hiddenLines(state, note.body);
    const selected = selectedLines(state);
    let run = [block];
    if (selected) {
      const touched = blocksTouched(note, selected.first, selected.last);
      const holds = touched.length > 0 && block.first >= touched[0].first && block.last <= touched[touched.length - 1].last;
      if (holds) run = touched;
    }
    run = withFolded(note, run, hidden);
    const places: DropSpot[][] = [];
    for (const spot of dropSpots(note, run, hidden)) {
      const group = places[places.length - 1];
      if (group?.[0].above === spot.above) group.push(spot);
      else places.push([spot]);
    }
    this.drag = { note, run, places, spot: null, x: this.pressed!.x, y: this.pressed!.y };

    const text = note.lines[run[0].first].trim().replace(/^(?:#{1,6}|>|[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "");
    this.label.textContent = run.length > 1 ? `${run.length} blocks` : text.length > 60 ? `${text.slice(0, 60)}…` : text || "Block";
    this.label.style.display = "";
    document.documentElement.classList.add("dragging-block");

    const { view } = this;
    const from = view.lineBlockAt(state.doc.line(run[0].first + 1).from).top;
    const to = view.lineBlockAt(state.doc.line(run[run.length - 1].last + 1).from).bottom;
    const box = view.contentDOM.getBoundingClientRect();
    const { left, top } = this.inScroller(box.left, from + view.documentTop);
    Object.assign(this.shade.style, { display: "", left: `${left}px`, top: `${top}px`, width: `${box.width}px`, height: `${to - from}px` });
  }

  /** The heights between which a place lies: from the bottom of the line above to the top of the one below. */
  private heights(place: readonly DropSpot[]): [number, number] {
    const { view } = this;
    const { above, below } = place[0];
    const { doc } = view.state;
    const top = above >= 0 ? view.lineBlockAt(doc.line(above + 1).from).bottom : 0;
    const bottom = below < doc.lines ? view.lineBlockAt(doc.line(below + 1).from).top : Math.max(top, view.contentHeight);
    return [top, Math.max(top, bottom)];
  }

  /** Shows where the blocks would go if they were let go now. */
  private follow() {
    const { view, drag, pointer } = this;
    if (!drag || !pointer) return;
    const box = view.scrollDOM.getBoundingClientRect();
    Object.assign(this.label.style, { left: `${pointer.x + 14}px`, top: `${pointer.y + 10}px` });

    const inside = pointer.x >= box.left - OUTSIDE && pointer.x <= box.right + OUTSIDE && pointer.y >= box.top - OUTSIDE && pointer.y <= box.bottom + OUTSIDE;
    drag.spot = inside ? this.spotAt(drag, pointer) : null;
    this.line.style.display = drag.spot ? "" : "none";
    if (drag.spot) this.showSpot(drag, drag.spot);
    if (!inside) return;

    const above = box.top + SCROLL_ZONE - pointer.y;
    const below = pointer.y - (box.bottom - SCROLL_ZONE);
    const past = above > 0 ? -above : below > 0 ? below : 0;
    if (past === 0) return;
    // By the clock, not by the frame: the same speed on every screen, and on a busy computer.
    const now = performance.now();
    const since = now - this.scrolledAt;
    const seconds = (since > 250 ? 16 : since) / 1000;
    this.scrolledAt = now;
    const was = view.scrollDOM.scrollTop;
    view.scrollDOM.scrollTop = was + Math.sign(past) * Math.ceil(Math.min(SCROLL_SPEED, Math.abs(past) * 30) * seconds);
    if (view.scrollDOM.scrollTop !== was) this.schedule();
  }

  private spotAt(drag: Drag, pointer: { x: number; y: number }): DropSpot | null {
    const { places } = drag;
    if (places.length === 0) return null;
    const height = pointer.y - this.view.documentTop;
    const distance = (i: number) => {
      const [top, bottom] = this.heights(places[i]);
      return height < top ? top - height : height > bottom ? height - bottom : 0;
    };
    // The last place that starts above the pointer, or the next one if that is nearer.
    let low = 0;
    let high = places.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.heights(places[middle])[0] <= height) low = middle;
      else high = middle - 1;
    }
    if (low + 1 < places.length && distance(low + 1) < distance(low)) low += 1;
    const across = (pointer.x - drag.x) * (this.toLeft ? -1 : 1);
    const level = drag.run[0].level + Math.round(across / LEVEL_WIDTH);
    // Between two lists, the nearer one.
    const [top, bottom] = this.heights(places[low]);
    const joins = height < (top + bottom) / 2 ? "before" : "after";
    return places[low].filter((spot) => !spot.joins || spot.joins === joins).reduce((best, spot) => (Math.abs(spot.level - level) < Math.abs(best.level - level) ? spot : best));
  }

  private showSpot(drag: Drag, spot: DropSpot) {
    const { view } = this;
    const [top, bottom] = this.heights([spot]);
    const stays = isSamePlace(drag.note, drag.run, spot);
    const last = drag.run[drag.run.length - 1].last;
    // Where the blocks are now, the line goes above them.
    let height = (top + Math.min(bottom, top + 24)) / 2;
    if (spot.above < drag.run[0].first && spot.below > last) height = top;
    else if (spot.joins === "after") height = (bottom + Math.max(top, bottom - 24)) / 2;
    const box = view.contentDOM.getBoundingClientRect();
    const start = this.textStart(drag, spot) ?? (this.toLeft ? box.right : box.left);
    const { left, top: y } = this.inScroller(this.toLeft ? box.left : start, height + view.documentTop);
    Object.assign(this.line.style, { left: `${left}px`, top: `${y - 1}px`, width: `${Math.max(24, this.toLeft ? start - box.left : box.right - start)}px` });
    this.line.classList.toggle("cm-block-drop-stays", stays);
  }

  /** Where the text beside a spot starts: at its own level, or a step behind that of the item it goes under. */
  private textStart(drag: Drag, spot: DropSpot): number | null {
    const beside = spot.before ?? spot.after;
    const line = (beside ?? spot.parent)?.first;
    if (line === undefined || spot.level === 0) return null;
    const text = drag.note.lines[line];
    const at = this.view.state.doc.line(line + 1).from + (/^\s*/.exec(text)?.[0].length ?? 0);
    const row = this.view.coordsAtPos(at, 1);
    if (!row) return null;
    const under = beside ? 0 : LEVEL_WIDTH;
    return this.toLeft ? row.right - under : row.left + under;
  }

  private readonly onRelease = (event: PointerEvent) => {
    if (!this.pressed || event.pointerId !== this.pressed.pointer) return;
    const { drag, pressed } = this;
    if (drag) {
      this.pointer = { x: event.clientX, y: event.clientY };
      this.follow();
    }
    const spot = drag?.spot ?? null;
    this.reset();
    if (!drag) this.select(pressed.block, pressed.extend);
    else if (spot) this.drop(drag, spot);
  };

  /** Selects a block, or with Shift everything from the selection to it. */
  private select(block: NoteBlock, extend: boolean) {
    const { view } = this;
    const { doc, selection } = view.state;
    let from = doc.line(block.first + 1).from;
    let to = doc.line(block.last + 1).to;
    if (extend) {
      from = Math.min(from, selection.main.from);
      to = Math.max(to, selection.main.to);
    }
    view.dispatch({ selection: EditorSelection.range(from, to), userEvent: "select.pointer" });
    view.focus();
  }

  private drop(drag: Drag, spot: DropSpot) {
    const { view } = this;
    const { state } = view;
    const moved = moveBlocks(drag.note, drag.run, spot, state.facet(indentUnit));
    if (!moved) return;
    const { doc, selection } = state;
    const first = drag.run[0].first;
    const last = drag.run[drag.run.length - 1].last;
    const starts = [moved.from];
    for (const line of moved.lines) starts.push(starts[starts.length - 1] + line.length + 1);
    const endOf = (line: number) => starts[line - first] + moved.lines[line - first].length;

    // What was folded in the moved text is folded there again.
    const effects: ReturnType<typeof foldEffect.of>[] = [];
    foldedRanges(state).between(doc.line(first + 1).from, doc.line(last + 1).to, (from, to) => {
      const head = doc.lineAt(from).number - 1;
      const tail = doc.lineAt(to).number - 1;
      if (head >= first && tail <= last && tail > head) effects.push(foldEffect.of({ from: endOf(head), to: endOf(tail) }));
    });

    const { main } = selection;
    const cursor = doc.lineAt(main.head).number - 1;
    let next: EditorSelection | undefined;
    if (!main.empty && drag.run.length > 1) {
      // Several stay selected, so that they can be moved on.
      next = EditorSelection.single(moved.from, moved.to);
    } else if (cursor >= first && cursor <= last) {
      // The cursor goes with its line, as far from the end of it as it was.
      const fromEnd = doc.lineAt(main.head).to - main.head;
      next = EditorSelection.single(Math.max(starts[cursor - first], endOf(cursor) - fromEnd));
    }
    view.dispatch({
      changes: moved.changes,
      selection: next,
      effects,
      annotations: isolateHistory.of("full"),
      userEvent: "move.block",
    });
    view.focus();
  }
}

const theme = EditorView.baseTheme({
  ".cm-block-handle, .cm-block-add": {
    position: "absolute",
    zIndex: "5",
    height: `${HANDLE.height}px`,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "4px",
    color: "var(--text-muted)",
    opacity: "0.55",
    userSelect: "none",
    touchAction: "none",
    "&:not([style*='display: none'])": { display: "flex" },
  },
  ".cm-block-handle": { width: `${HANDLE.width}px`, cursor: "grab" },
  ".cm-block-add": { width: `${ADD.width}px`, cursor: "pointer" },
  ".cm-block-handle:hover, .cm-block-add:hover": { opacity: "1", background: "var(--bg-hover)", color: "var(--text-primary)" },
  ".cm-block-shade": {
    position: "absolute",
    borderRadius: "4px",
    background: "color-mix(in srgb, var(--accent) 12%, transparent)",
    pointerEvents: "none",
  },
  ".cm-block-drop": {
    position: "absolute",
    zIndex: "6",
    height: "3px",
    borderRadius: "2px",
    background: "var(--accent)",
    pointerEvents: "none",
  },
  ".cm-block-drop-stays": { opacity: "0.35" },
  ".cm-block-label": {
    position: "fixed",
    zIndex: "1000",
    maxWidth: "280px",
    padding: "3px 9px",
    borderRadius: "6px",
    border: "1px solid var(--border)",
    background: "var(--bg-secondary)",
    color: "var(--text-primary)",
    boxShadow: "0 4px 14px rgba(0, 0, 0, 0.25)",
    font: "12px var(--text-font, 'Inter', system-ui, sans-serif)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    pointerEvents: "none",
  },
});

class HandleRoom {
  private readonly stopFollowing: () => void;

  constructor(private readonly view: EditorView) {
    this.stopFollowing = onBlockHandlesChange(() => this.apply());
    this.apply();
  }

  private apply() {
    this.view.scrollDOM.classList.toggle("cm-with-handles", blockHandlesShown());
    this.view.requestMeasure();
  }

  destroy() {
    this.stopFollowing();
    this.view.scrollDOM.classList.remove("cm-with-handles");
  }
}

/**
 * In a narrow window the text goes to the edge but for a margin: this makes it
 * wide enough for the +, a handle and a fold arrow, while the setting is on. View
 * takes it as well, so that a note's text stays where it is between the two.
 */
export function handleRoom(): Extension {
  return [ViewPlugin.fromClass(HandleRoom), EditorView.baseTheme({ ".cm-scroller.cm-with-handles": { paddingInline: "3.1rem" } })];
}

/** Goes into an editor's setup: its blocks can be dragged, while the setting is on. */
export function blockDragging(): Extension {
  return [ViewPlugin.fromClass(BlockDrag), handleRoom(), theme];
}
