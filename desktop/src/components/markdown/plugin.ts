import {
  Decoration,
  DecorationSet,
  ViewPlugin,
  ViewUpdate,
  EditorView,
} from "@codemirror/view";
import { EditorState, RangeSetBuilder, Facet, StateEffect } from "@codemirror/state";
import { calloutFolds, foldedCalloutRanges, setCalloutFold } from "./callout-folds";
import { footnotePopover } from "./footnote-popover";
import { CodeBlockTracker } from "./renderers/code-blocks";
import { MathBlockTracker } from "./renderers/math";
import { HtmlBlockTracker } from "./renderers/html";
import { processTocLine } from "./renderers/toc";
import { addRawListLine } from "./renderers/list-layout";
import { drawLine } from "./line-decorations";
import { extractHeadings } from "@/lib/toc-utils";
import { onCodeBlockProcessorsChange } from "@/lib/markdown-code-block-registry";
import { onEmbedDataChange } from "./renderers/embeds";
import { isCommentFence } from "@/lib/comments";
import { frontmatterLineCount } from "@/lib/frontmatter-block";
import { notePathFacet } from "@/lib/note-path";
import { onDefaultDirectionChange } from "@/lib/text-direction";
import { onExtraMarksChange } from "@/lib/extra-marks";
import type { InlineContext } from "./types";

/** Dispatched when a plugin registers or removes a code-block processor. */
const codeBlockProcessorsChanged = StateEffect.define<null>();

/** Dispatched when the note or file behind an embed has been loaded or has changed. */
const embedDataChanged = StateEffect.define<null>();

/** When true, all lines render as non-cursor (pure view mode). */
export const renderAllLines = Facet.define<boolean, boolean>({
  combine: (values) => values.some(Boolean),
});

// Detect which lines the cursor is on
function getCursorLines(state: EditorState): Set<number> {
  if (state.facet(renderAllLines)) return new Set();
  const lines = new Set<number>();
  for (const range of state.selection.ranges) {
    const startLine = state.doc.lineAt(range.from).number;
    const endLine = state.doc.lineAt(range.to).number;
    for (let i = startLine; i <= endLine; i++) {
      lines.add(i);
    }
  }
  return lines;
}

/** Get the visible line range with a buffer for smooth scrolling. */
function getVisibleRange(view: EditorView, buffer: number = 50): { from: number; to: number } {
  const { from, to } = view.viewport;
  const doc = view.state.doc;
  const firstLine = doc.lineAt(from).number;
  const lastLine = doc.lineAt(to).number;
  return {
    from: Math.max(1, firstLine - buffer),
    to: Math.min(doc.lines, lastLine + buffer),
  };
}

/**
 * The lines that belong to a block comment: two lines holding only `%%` and
 * everything between them. Fenced code is skipped, where `%%` is just text.
 */
function findCommentLines(doc: EditorState["doc"]): Set<number> {
  const lines = new Set<number>();
  let fence: string | null = null;
  let open: number | null = null;
  for (let i = 1; i <= doc.lines; i++) {
    const text = doc.line(i).text;
    if (open === null) {
      const fenceMatch = text.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1][0];
        if (fence === null) fence = marker;
        else if (fence === marker) fence = null;
        continue;
      }
      if (fence !== null) continue;
    }
    if (isCommentFence(text)) {
      if (open === null) {
        open = i;
      } else {
        for (let n = open; n <= i; n++) lines.add(n);
        open = null;
      }
    }
  }
  return lines;
}

function buildDecorations(
  view: EditorView,
  codeTracker: CodeBlockTracker,
  htmlTracker: HtmlBlockTracker,
  cachedHeadings: { level: number; text: string; line: number }[] | null,
  commentLines: Set<number>,
  frontmatterLines: number
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const cursorLines = getCursorLines(view.state);
  const doc = view.state.doc;
  const mathTracker = new MathBlockTracker();
  const visible = getVisibleRange(view);
  // Links and embeds can be paths from the folder of the note being shown.
  const inlineContext: InlineContext = { notePath: view.state.facet(notePathFacet) };
  const reading = view.state.facet(renderAllLines);
  // The lines of a folded callout are hidden as one stretch, and not drawn.
  const folded = foldedCalloutRanges(view.state);
  let nextFold = 0;

  // Math tracker needs to know state up to the visible range
  // Pre-run math tracker from line 1 to visible.from to get correct state
  for (let i = 1; i < visible.from; i++) {
    const line = doc.line(i);
    mathTracker.process(
      { builder: new RangeSetBuilder<Decoration>(), line, text: line.text, lineNumber: i },
      false
    );
  }

  for (let i = visible.from; i <= visible.to; i++) {
    const line = doc.line(i);
    const text = line.text;

    // Every hidden line is a quoted line (it starts with ">"), so none of
    // the trackers below misses a fence by not seeing it.
    while (nextFold < folded.length && folded[nextFold].to < line.from) nextFold++;
    if (nextFold < folded.length && line.from > folded[nextFold].from && line.to <= folded[nextFold].to) continue;

    // A block comment is shown as written, dimmed, and never rendered. The
    // reading view hides `.md-comment-line`.
    if (commentLines.has(i)) {
      builder.add(line.from, line.from, Decoration.line({ class: "md-comment-line" }));
      continue;
    }

    // The properties block at the top is YAML, not markdown: shown as written
    // and never rendered, or its fences would turn into rules and headings.
    // The properties editor above the note is where it is edited as values.
    if (i <= frontmatterLines) {
      builder.add(line.from, line.from, Decoration.line({ class: "md-frontmatter-line" }));
      continue;
    }

    // Code blocks are special — they span multiple lines
    const codeResult = codeTracker.process(
      { builder, line, text, lineNumber: i },
      cursorLines.has(i),
      cursorLines
    );
    if (codeResult) continue;

    // Math blocks ($$...$$) — also span multiple lines
    const mathResult = mathTracker.process(
      { builder, line, text, lineNumber: i },
      cursorLines.has(i)
    );
    if (mathResult) continue;

    // HTML blocks (<div>...</div>, <details>...</details>, etc.)
    const htmlResult = htmlTracker.process(
      { builder, line, text, lineNumber: i },
      cursorLines.has(i)
    );
    if (htmlResult) continue;

    // [TOC] block — use cached headings
    if (text.trim() === "[TOC]") {
      if (processTocLine(builder, line, text, cursorLines.has(i), cachedHeadings)) continue;
    }

    // Skip cursor lines — show raw markdown. A list item keeps its indent
    // and its hanging wrap, so that it stays where it is while it is edited.
    if (cursorLines.has(i)) {
      addRawListLine(builder, line.from, text, view.state.tabSize);
      continue;
    }

    // Skip empty lines
    if (text.trim() === "") continue;

    // Block renderers first, then inline formatting in what they leave.
    drawLine({ builder, line, text, lineNumber: i, state: view.state, reading }, inlineContext);
  }

  return builder.finish();
}

/** CodeMirror ViewPlugin that applies live markdown rendering. */
export const liveMarkdownPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    private codeTracker: CodeBlockTracker;
    private htmlTracker: HtmlBlockTracker;
    private cachedHeadings: { level: number; text: string; line: number }[] | null = null;
    private commentLines: Set<number> = new Set();
    private frontmatterLines = 0;
    private rebuildTimer: ReturnType<typeof setTimeout> | null = null;
    private unsubscribeProcessors: () => void;
    private unsubscribeEmbeds: () => void;
    private processorRebuildQueued = false;
    private destroyed = false;

    constructor(view: EditorView) {
      this.codeTracker = new CodeBlockTracker();
      this.htmlTracker = new HtmlBlockTracker();
      this.runPreScans(view);
      this.decorations = buildDecorations(view, this.codeTracker, this.htmlTracker, this.cachedHeadings, this.commentLines, this.frontmatterLines);
      // Re-render open code blocks when a plugin is enabled or disabled.
      // Deferred because a registration can happen mid-update (e.g. from a
      // processor), and coalesced since a plugin may register several languages.
      this.unsubscribeProcessors = onCodeBlockProcessorsChange(() => {
        if (this.processorRebuildQueued) return;
        this.processorRebuildQueued = true;
        queueMicrotask(() => {
          this.processorRebuildQueued = false;
          if (!this.destroyed) view.dispatch({ effects: codeBlockProcessorsChanged.of(null) });
        });
      });
      // Embeds load their note or image in the background; render them once
      // it is there. The notification is already deferred and coalesced. An
      // embedded note without a direction of its own follows the setting.
      // Spoilers and underline are drawn, or not, as soon as they are switched.
      const redrawEmbeds = () => {
        if (!this.destroyed) view.dispatch({ effects: embedDataChanged.of(null) });
      };
      const stopFollowing = [onEmbedDataChange(redrawEmbeds), onDefaultDirectionChange(redrawEmbeds), onExtraMarksChange(redrawEmbeds)];
      this.unsubscribeEmbeds = () => stopFollowing.forEach((stop) => stop());
    }

    destroy() {
      this.destroyed = true;
      this.unsubscribeProcessors();
      this.unsubscribeEmbeds();
    }

    private runPreScans(view: EditorView) {
      const doc = view.state.doc;
      const cursorLines = getCursorLines(view.state);
      this.codeTracker = new CodeBlockTracker();
      this.codeTracker.preScan(doc);
      this.htmlTracker = new HtmlBlockTracker();
      this.htmlTracker.preScan(doc, cursorLines);
      // Extract headings once per doc change so any [TOC] widgets have them.
      const text = doc.toString();
      this.frontmatterLines = frontmatterLineCount(text);
      this.cachedHeadings = extractHeadings(text).map((h) => ({
        level: h.level,
        text: h.text,
        line: h.line,
      }));
      this.commentLines = findCommentLines(doc);
    }

    update(update: ViewUpdate) {
      if (update.docChanged) {
        // Document changed — re-scan block structure and rebuild
        this.runPreScans(update.view);
        this.decorations = buildDecorations(update.view, this.codeTracker, this.htmlTracker, this.cachedHeadings, this.commentLines, this.frontmatterLines);
      } else if (
        update.selectionSet ||
        update.viewportChanged ||
        // Another note in the same editor: its relative links lead elsewhere.
        update.startState.facet(notePathFacet) !== update.state.facet(notePathFacet) ||
        // The Tab size setting changed: a tab in a list's indent is another width now.
        update.startState.tabSize !== update.state.tabSize ||
        update.transactions.some((tr) =>
          tr.effects.some((e) => e.is(codeBlockProcessorsChanged) || e.is(embedDataChanged) || e.is(setCalloutFold))
        )
      ) {
        // Cursor moved or scrolled — rebuild viewport decorations only (cheap, no pre-scan)
        this.decorations = buildDecorations(update.view, this.codeTracker, this.htmlTracker, this.cachedHeadings, this.commentLines, this.frontmatterLines);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
    // Which callouts are folded, and the decoration that hides their lines;
    // and a footnote's text beside its reference when the pointer rests on it.
    provide: () => [calloutFolds, footnotePopover],
  }
);
