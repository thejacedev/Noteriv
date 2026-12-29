/**
 * Keeps the two halves of the Split view at the same place in the note
 * (issue 171): its text on the left, the finished note on the right.
 *
 * The half the reader last touched leads, and the other one follows it. The
 * follower's own scrolling never moves the leader: it scrolls because it was
 * moved, or because its lines turned out taller than guessed.
 */
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import type { Extension } from "@codemirror/state";

/** One block on screen: a line, or the lines that are drawn as one thing, such as a table. */
export interface NoteBlock {
  /** Its lines, counted from 1. */
  first: number;
  last: number;
  top: number;
  height: number;
}

const part = (value: number) => Math.min(1, Math.max(0, value));

/** The line at a height of the block, with how far into it: 3.5 is the middle of line 3. */
export function lineAt(block: NoteBlock, height: number): number {
  const into = block.height > 0 ? part((height - block.top) / block.height) : 0;
  return block.first + into * (block.last - block.first + 1);
}

/** The height of a line that is in the block. The other way round from `lineAt`. */
export function heightAt(block: NoteBlock, line: number): number {
  return block.top + part((line - block.first) / (block.last - block.first + 1)) * block.height;
}

type Half = "text" | "note";

/** What the reader does in a half that makes it the one to follow. */
const TOUCHES = ["wheel", "pointerdown", "touchstart", "keydown", "focusin"];

/** How often the follower is put right again after one move of the leader. */
const CORRECTIONS = 5;

/** Room left around the line that is being written. */
const MARGIN = 24;

/** `top`, or the nearest to it that shows what is from `start` to `end`. Of something taller than the screen, its end. */
export function showing(top: number, screen: number, start: number, end: number): number {
  return Math.max(end + MARGIN - screen, Math.min(top, start - MARGIN));
}

function blockOf(view: EditorView, at: { height: number } | { line: number }): NoteBlock {
  const { doc } = view.state;
  const block = "height" in at
    ? view.lineBlockAtHeight(at.height)
    : view.lineBlockAt(doc.line(Math.min(doc.lines, Math.max(1, Math.floor(at.line)))).from);
  return { first: doc.lineAt(block.from).number, last: doc.lineAt(block.to).number, top: block.top, height: block.height };
}

/**
 * Where the follower has to be scrolled to, or null to leave it where it is.
 *
 * What is lined up is the top of the screen at the start of the note, the
 * bottom of it at the end, and in between a place in between. With the top
 * alone, the end of a note whose finished half is taller would stay out of
 * sight. `writing`: the line with the cursor is to be seen in both.
 */
function followedTop(leader: EditorView, follower: EditorView, writing: boolean): number | null {
  const from = leader.scrollDOM;
  const to = follower.scrollDOM;
  const room = from.scrollHeight - from.clientHeight;
  // All of it is on screen: it says nothing about where to be.
  if (room <= 1) return null;
  const start = follower.documentTop - to.getBoundingClientRect().top + to.scrollTop;
  const progress = part(from.scrollTop / room);
  let top: number;
  if (from.scrollTop <= 1) top = 0;
  else if (from.scrollTop >= room - 1) top = to.scrollHeight - to.clientHeight;
  else {
    const height = from.getBoundingClientRect().top + progress * from.clientHeight - leader.documentTop;
    const line = lineAt(blockOf(leader, { height }), height);
    top = start + heightAt(blockOf(follower, { line }), line) - progress * to.clientHeight;
  }
  if (writing) {
    const block = blockOf(follower, { line: leader.state.doc.lineAt(leader.state.selection.main.head).number });
    top = showing(top, to.clientHeight, start + block.top, start + block.top + block.height);
  }
  return Math.max(0, top);
}

export interface ScrollLink {
  /** For the editor with the note's text. */
  text: Extension;
  /** For the view of the finished note. */
  note: Extension;
}

export function createScrollLink(): ScrollLink {
  const views: Partial<Record<Half, EditorView>> = {};
  let leads: Half = "text";
  // The last thing done was typing, not scrolling.
  let writing = false;
  let corrections = 0;

  const place = () => {
    const leader = views[leads];
    const follower = views[leads === "text" ? "note" : "text"];
    if (!leader || !follower) return;
    follower.requestMeasure({
      key: views,
      // For the moment between two notes the two halves hold different texts.
      read: () => (leader.dom.isConnected && leader.state.doc.lines === follower.state.doc.lines ? followedTop(leader, follower, writing && leads === "text") : null),
      write: (top) => {
        if (top === null || Math.abs(follower.scrollDOM.scrollTop - top) <= 1) return;
        follower.scrollDOM.scrollTop = top;
        corrections--;
      },
    });
  };
  const follow = () => {
    corrections = CORRECTIONS;
    place();
  };

  const half = (name: Half): Extension =>
    ViewPlugin.fromClass(
      class {
        private readonly lead = (event: Event) => {
          leads = name;
          writing = event.type === "keydown";
        };
        // Moved to lines it had not drawn yet, the follower measures them and
        // scrolls once more by itself, away from where it was put.
        private readonly onScroll = () => {
          if (leads === name) follow();
          else if (corrections > 0) place();
        };

        constructor(readonly view: EditorView) {
          views[name] = view;
          for (const event of TOUCHES) {
            view.dom.addEventListener(event, this.lead, { capture: true, passive: true });
          }
          view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
          follow();
        }

        update(update: ViewUpdate) {
          // A click in the outline, or on a link to a heading, takes the text
          // to a place in it, also when the finished note was touched last.
          if (name === "text" && leads !== "text" && update.transactions.some((transaction) => transaction.selection)) {
            leads = "text";
            writing = false;
          }
          if (update.docChanged || (update.geometryChanged && leads === name)) follow();
          else if (update.geometryChanged && corrections > 0) place();
        }

        destroy() {
          for (const event of TOUCHES) {
            this.view.dom.removeEventListener(event, this.lead, { capture: true });
          }
          this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
          if (views[name] === this.view) delete views[name];
          leads = "text";
          writing = false;
        }
      }
    );
  return { text: half("text"), note: half("note") };
}
