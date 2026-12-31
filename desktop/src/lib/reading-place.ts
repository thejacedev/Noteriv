/**
 * Where the reader was in each open tab: the place on screen and the cursor.
 *
 * One editor shows whichever note's tab is in front, and it stayed at the
 * height in pixels it was scrolled to: up to 4.9.0 a note opened as far down
 * as the one before it. Now the editor hands in the place it leaves and asks
 * for the one of the note it goes to. A note that has none starts at its top.
 *
 * A place is a line, and how far into it, not a height on the page: lines
 * that were never on screen have a guessed height, and the same note is
 * taller in Live than in Source.
 */
import { EditorView } from "@codemirror/view";
import { ChangeSet, EditorSelection, type StateEffect, type Text } from "@codemirror/state";
import { pathAfterRename } from "./file-path";
import { changeBetween } from "./replace-document";

interface Place {
  /** The text it is a place in: a sync can change the note while another tab is in front. */
  doc: Text;
  selection: EditorSelection;
  /** At the very top or end, which stays the top or the end whatever the note looks like by then. */
  edge: "top" | "end" | null;
  /** CodeMirror's own note of the line at the top of the screen. */
  scroll: StateEffect<unknown>;
}

export interface ReadingPlaces {
  /** Whether a tab went from one path to the other because its file was renamed or moved: it still shows the same note. */
  isRenamed(from: string, to: string): boolean;
  /** Keep the place the editor is at in the note it is showing. To be called while its text and its element are still there. */
  leave(view: EditorView, path: string): void;
  /** Take the editor, which has the note's text by now, to the note's place, or to its top. */
  arrive(view: EditorView, path: string): void;
  /** Like `arrive`, for an editor that was just made: it is at the top already. */
  open(view: EditorView, path: string): void;
  /** A file or a folder has another path from now on. */
  rename(oldPath: string, newPath: string): void;
  /** Forget the tabs that were closed. Told of the open ones once the editors are done with them. */
  keepOnly(paths: string[]): void;
}

/** More than the editor is high, so that the first line ends up as far down as it goes. */
const FAR = 1e6;

const toTop = () => EditorView.scrollIntoView(0, { y: "start", yMargin: FAR });
const toEnd = (doc: Text) => EditorView.scrollIntoView(doc.length, { y: "end", yMargin: FAR });

/** How often an editor is taken to a place at most until it stays there. */
const TRIES = 6;

/** Where a place is in the text `doc`. */
function placeIn(place: Place, doc: Text): Pick<Place, "selection" | "scroll"> {
  let { selection, scroll } = place;
  if (!place.doc.eq(doc)) {
    // Text that was put in above moves the place down with what it was at.
    const change = changeBetween(place.doc.toString(), doc.toString());
    const changes = ChangeSet.of(change ?? [], place.doc.length);
    selection = selection.map(changes);
    scroll = scroll.map(changes) ?? toTop();
  }
  if (place.edge !== null) scroll = place.edge === "top" ? toTop() : toEnd(doc);
  return { selection, scroll };
}

/**
 * Take the editor there and have it drawn there at once. Lines above the
 * screen change their height when they are drawn, such as a table that was
 * text until then, and CodeMirror does not make up for that after a jump. So
 * it is sent there again until nothing moves.
 *
 * All of it is done when this returns. A jump to a heading that the page asks
 * for next goes from here, and nothing takes the note back afterwards.
 */
function goTo(view: EditorView, { selection, scroll }: { selection?: EditorSelection; scroll: StateEffect<unknown> }) {
  if (selection) view.dispatch({ selection });
  let before = NaN;
  for (let i = 0; i < TRIES; i++) {
    view.dispatch({ effects: scroll });
    view.lineBlockAtHeight(0); // Reading a height makes it measure now, not with the next frame.
    const top = view.scrollDOM.scrollTop;
    if (Math.abs(top - before) < 1) return;
    before = top;
  }
}

export function createReadingPlaces(): ReadingPlaces {
  let places = new Map<string, Place>();
  let renames: [string, string][] = [];

  const pathNow = (path: string) => renames.reduce((now, [from, to]) => pathAfterRename(now, from, to), path);

  const open = (view: EditorView, path: string) => {
    const place = places.get(path);
    if (place) goTo(view, placeIn(place, view.state.doc));
    return place !== undefined;
  };

  return {
    isRenamed: (from, to) => from !== to && pathNow(from) === to,

    leave(view, path) {
      const { scrollTop, scrollHeight, clientHeight } = view.scrollDOM;
      const { doc, selection } = view.state;
      places.set(pathNow(path), {
        doc,
        selection,
        edge: scrollTop <= 1 ? "top" : scrollTop >= scrollHeight - clientHeight - 1 ? "end" : null,
        scroll: view.scrollSnapshot(),
      });
    },

    arrive(view, path) {
      if (open(view, path)) return;
      // The first line can be one that is not drawn, such as hidden
      // properties, and CodeMirror does not scroll to that.
      view.scrollDOM.scrollTop = 0;
      // Two notes with the same text: nothing was put in, and the cursor is still the last one's.
      const { main } = view.state.selection;
      goTo(view, { selection: main.empty && main.head === 0 ? undefined : EditorSelection.single(0), scroll: toTop() });
    },

    open,

    rename(oldPath, newPath) {
      places = new Map([...places].map(([path, place]) => [pathAfterRename(path, oldPath, newPath), place]));
      renames.push([oldPath, newPath]);
    },

    keepOnly(paths) {
      places = new Map([...places].filter(([path]) => paths.includes(path)));
      renames = [];
    },
  };
}
