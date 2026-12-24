import { Decoration } from "@codemirror/view";
import { RangeSetBuilder } from "@codemirror/state";
import type { EditorState, Line } from "@codemirror/state";

/** Context passed to block-level renderers */
export interface BlockContext {
  builder: RangeSetBuilder<Decoration>;
  line: Line;
  text: string;
  lineNumber: number;
  /** The editor's state, for a renderer that draws by more than the line's own text. */
  state?: EditorState;
  /** True in the reading view, where every line is drawn and none is shown as written. */
  reading?: boolean;
}

/**
 * Block renderer — processes a full line of markdown.
 * Return `true` if the line was handled (skips remaining renderers).
 */
export interface BlockRenderer {
  name: string;
  process(ctx: BlockContext, inline?: InlineContext): boolean;
  /**
   * Optional: extract the inline-processable content after this
   * block's prefix (e.g. the text after `> ` in a blockquote).
   */
  getContent?(text: string): { offset: number; content: string } | null;
}

/** Replacement produced by an inline renderer */
export interface InlineReplacement {
  from: number;
  to: number;
  html: string;
  className: string;
  /**
   * For sound and video. "player": the widget is a player. "inside": it is
   * something larger with a player somewhere in it, an embedded note.
   *
   * Either way the widget keeps its element for as long as its markup stays
   * the same, and the editor leaves the clicks on the player to the player.
   * Without this every widget is drawn anew whenever the cursor moves, and a
   * click on one is a click on the text: a video could not be started, and
   * one that played would stop at the next key.
   */
  media?: "player" | "inside";
  /**
   * For a piece that wraps text, such as a highlight, bold text or a link's
   * text: where that text is, in the same positions, and how its HTML is
   * wrapped. The text gets the inline formatting a line gets, so a link in a
   * highlight is a link (issue 135), and `html` is not used.
   */
  inner?: { from: number; to: number; wrap: (html: string) => string; isLink?: boolean };
}

/** What an inline renderer is told about where the text is. */
export interface InlineContext {
  /**
   * The full path of the note being shown, or "" when it is not known. A
   * link can be a path from the folder of the note it is written in.
   */
  notePath: string;
  /** The text is a link's own text: an address or a tag in it is no link of its own. */
  insideLink?: boolean;
  /**
   * The text is drawn away from its place in the note, or in a link, or where a
   * changed size cannot be written: its pictures get no handles to resize them by.
   */
  fixedPictures?: boolean;
  /**
   * HTML tags written in the text work, as they do inside a highlight or a
   * table's cell: what is in one, such as an address, is part of the tag.
   */
  tagsWork?: boolean;
  /** Renderers for this text only, beside the registered ones. */
  also?: readonly InlineRenderer[];
}

/**
 * Inline renderer — finds patterns within a line's text and
 * produces HTML replacements. Called after block renderers.
 */
export interface InlineRenderer {
  name: string;
  /** Order priority — lower runs first. Default 100. */
  priority?: number;
  /** Find all matches in `text`. Positions are relative to `offset`. */
  find(text: string, offset: number, context?: InlineContext): InlineReplacement[];
}
