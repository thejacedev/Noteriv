import { EditorView } from "@codemirror/view";
import { HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";

/** What the editor draws itself in a heading line of one level, list markers and indent left out. */
function headingPieces(level: number): string {
  return `.md-h${level} > [class*='md-']:not(.md-bullet):not(.md-checkbox-wrapper):not(.md-li-indent):not(.md-ol-marker)`;
}

/** Theme for rendered markdown elements (non-cursor lines). */
export const markdownRenderTheme = EditorView.baseTheme({
  // CodeMirror wraps every rendered widget in two zero-width `cm-widgetBuffer`
  // images. WebKitGTK's accessibility code counts each one as a character when
  // it locates the caret, but leaves them out of the editor's accessible text,
  // so each widget before the caret pushes the caret index 2 past the text.
  // Typing a non-ASCII character near the end of a note then makes
  // AccessibilityObjectAtspi::textInserted read past its offset table and
  // abort the web process, which leaves the window frozen (issue #39). WebKit's
  // text iterator skips invisible replaced elements, so hiding the buffers
  // keeps the two counts in step. They are already invisible and keep their
  // layout box, which CodeMirror measures for caret placement.
  "& .cm-widgetBuffer": { visibility: "hidden" },

  // Headings
  ".md-h1": { fontSize: "2em", fontWeight: "700", color: "var(--accent)", lineHeight: "1.3", padding: "0.3em 0" },
  ".md-h2": { fontSize: "1.5em", fontWeight: "600", color: "var(--mauve)", lineHeight: "1.3", padding: "0.2em 0" },
  ".md-h3": { fontSize: "1.25em", fontWeight: "600", color: "var(--green)", lineHeight: "1.3", padding: "0.15em 0" },
  ".md-h4": { fontSize: "1.1em", fontWeight: "600", color: "var(--yellow)", lineHeight: "1.3" },
  ".md-h5": { fontSize: "1.05em", fontWeight: "600", color: "var(--peach)", lineHeight: "1.3" },
  ".md-h6": { fontSize: "1em", fontWeight: "600", color: "var(--red)", lineHeight: "1.3" },
  // A heading's own text is larger than its line: the highlighter enlarges it
  // again (`mdHighlightStyle` below). Bold, italics, code and links in a
  // heading are drawn by the editor, outside the highlighter's reach, so they
  // are enlarged by the same amount here. A list marker is not text.
  [headingPieces(1)]: { fontSize: "1.4em" },
  [headingPieces(2)]: { fontSize: "1.2em" },
  [headingPieces(3)]: { fontSize: "1.1em" },

  // Inline formatting
  "& .md-bold strong": { fontWeight: "700", color: "var(--text-primary)" },
  "& .md-italic em": { fontStyle: "italic", color: "var(--text-primary)" },
  "& .md-bold-italic strong em": { fontWeight: "700", fontStyle: "italic" },
  "& .md-strikethrough del": { textDecoration: "line-through", opacity: "0.6" },
  "& .md-inline-code code": {
    background: "var(--bg-tertiary)",
    padding: "0.15em 0.4em",
    borderRadius: "4px",
    fontFamily: "var(--editor-font, 'JetBrains Mono', monospace)",
    fontSize: "0.9em",
    color: "var(--mauve)",
  },

  // Links
  "& .md-link-wrapper a, & .md-link": {
    color: "var(--accent)",
    textDecoration: "none",
    borderBottom: "1px solid color-mix(in srgb, var(--accent) 30%, transparent)",
    cursor: "pointer",
  },
  // A picture that is a link is not underlined (issue 144).
  "& .md-link:has(.md-img-wrapper)": { borderBottom: "none" },

  // Images
  "& .md-image img, & .md-inline-img": {
    maxWidth: "100%",
    borderRadius: "6px",
    margin: "0.5em 0",
    display: "block",
  },

  // Blockquote
  ".md-blockquote": {
    borderInlineStart: "3px solid var(--accent)",
    paddingInlineStart: "1em",
    color: "var(--text-secondary)",
    background: "color-mix(in srgb, var(--accent) 5%, transparent)",
  },

  // Lists
  // A list line hangs: it is pushed in by its indent and its marker, and its
  // first line is pulled back by the same amount, so a line that wraps goes
  // on under the item's text. Both lengths are set on the line itself (see
  // `renderers/list-layout.ts`), and they only add up when the indent and the
  // marker are drawn in boxes of exactly those widths.
  ".md-list-item": { paddingInlineStart: "0.5em" },
  // The pull is inherited, and a box inside the line would pull its own text too.
  ".md-list-item > *": { textIndent: "0" },
  // One character of the indent. Its width is set on it.
  "& .md-li-indent": { display: "inline-block", tabSize: "1" },
  "& .md-bullet": { display: "inline-block", width: "1.1em", color: "var(--accent)", fontWeight: "bold" },
  // The number of an ordered item. Its width is set on it.
  "& .md-ol-marker": { display: "inline-block" },

  // Checkboxes
  "& .md-checkbox-wrapper": { display: "inline-block", width: "max(1.6em, 23px)" },
  "& .md-table-checkbox": { display: "inline", cursor: "pointer" },
  "& .md-table-checkbox .md-cb-box": { marginInlineEnd: "0" },
  "& .md-table-checkbox.checked .md-cb-box": {
    background: "var(--accent)",
    borderColor: "var(--accent)",
    color: "var(--bg-primary)",
  },
  "& .md-cb-box": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "16px",
    height: "16px",
    border: "2px solid var(--text-muted)",
    borderRadius: "3px",
    marginInlineEnd: "6px",
    fontSize: "12px",
    verticalAlign: "middle",
    position: "relative",
    top: "-1px",
  },
  "& .md-checkbox.checked .md-cb-box": {
    background: "var(--accent)",
    borderColor: "var(--accent)",
    color: "var(--bg-primary)",
  },

  // Horizontal rule
  "& .md-hr hr": {
    border: "none",
    borderTop: "1px solid var(--bg-tertiary)",
    margin: "0.5em 0",
  },

  // Legacy code block classes (kept for compatibility)
  ".md-code-fence": {
    color: "var(--text-muted)",
    fontSize: "0.85em",
  },
  ".md-code-block-line": {
    background: "color-mix(in srgb, var(--bg-secondary) 60%, transparent)",
    fontFamily: "var(--editor-font, 'JetBrains Mono', monospace)",
    fontSize: "0.9em",
  },

  // New custom code block widget
  "& .md-codeblock": {
    borderRadius: "8px",
    overflow: "hidden",
    margin: "2px 0",
    border: "1px solid color-mix(in srgb, var(--border) 40%, transparent)",
    width: "100%",
  },
  "& .md-codeblock-header": {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "6px 12px",
    background: "color-mix(in srgb, var(--bg-secondary) 90%, transparent)",
    borderBottom: "1px solid color-mix(in srgb, var(--border) 40%, transparent)",
    fontSize: "12px",
  },
  "& .md-codeblock-lang": {
    color: "var(--text-muted)",
    fontFamily: "var(--editor-font, 'JetBrains Mono', monospace)",
    fontSize: "11px",
    textTransform: "uppercase" as const,
    letterSpacing: "0.04em",
  },
  "& .md-codeblock-copy": {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    background: "none",
    border: "1px solid color-mix(in srgb, var(--text-muted) 30%, transparent)",
    borderRadius: "4px",
    color: "var(--text-muted)",
    cursor: "pointer",
    padding: "2px 8px",
    fontSize: "11px",
    fontFamily: "var(--editor-font, 'JetBrains Mono', monospace)",
    transition: "all 0.15s ease",
  },
  "& .md-codeblock-copy:hover": {
    color: "var(--text-primary)",
    borderColor: "color-mix(in srgb, var(--accent) 40%, transparent)",
    background: "color-mix(in srgb, var(--accent) 8%, transparent)",
  },
  "& .md-codeblock-copy.copied": {
    color: "var(--green)",
    borderColor: "color-mix(in srgb, var(--green) 40%, transparent)",
  },
  // A code block that is being edited shows its lines as they are, in the code font.
  ".md-codeblock-raw": {
    fontFamily: "var(--editor-font, 'JetBrains Mono', monospace)",
    fontSize: "0.9em",
  },
  ".md-codeblock-hidden": {
    fontSize: "0 !important",
    lineHeight: "0 !important",
    height: "0 !important",
    padding: "0 !important",
    margin: "0 !important",
    overflow: "hidden",
    minHeight: "0 !important",
    maxHeight: "0 !important",
  },
  "& .md-codeblock-pre": {
    margin: "0",
    padding: "10px 16px",
    background: "color-mix(in srgb, var(--bg-secondary) 60%, transparent)",
    overflow: "auto",
  },
  "& .md-codeblock-code": {
    fontFamily: "var(--editor-font, 'JetBrains Mono', monospace)",
    fontSize: "13px",
    lineHeight: "1.35",
    color: "var(--text-primary)",
    tabSize: "2",
  },
  "& .md-codeblock-line": {
    display: "block",
    lineHeight: "1.35",
  },

  // Plugin-registered code block processors (e.g. ```chessboard)
  "& .md-codeblock-plugin": {
    borderRadius: "8px",
    overflow: "hidden",
    margin: "2px 0",
    width: "100%",
  },
  "& .md-codeblock-plugin-error": {
    padding: "10px 16px",
    borderRadius: "8px",
    border: "1px solid color-mix(in srgb, var(--red) 40%, transparent)",
    background: "color-mix(in srgb, var(--red) 8%, transparent)",
    color: "var(--red)",
    fontFamily: "var(--editor-font, 'JetBrains Mono', monospace)",
    fontSize: "12px",
  },

  // Syntax highlighting tokens
  "& .tok-keyword": { color: "var(--mauve)" },
  "& .tok-string": { color: "var(--green)" },
  "& .tok-comment": { color: "var(--text-muted)", fontStyle: "italic" },
  "& .tok-number": { color: "var(--peach, #fab387)" },
  "& .tok-type": { color: "var(--yellow)" },
  "& .tok-function": { color: "var(--accent)" },
  "& .tok-meta": { color: "var(--red)" },

  // Tables
  ".md-table-row": {
    background: "color-mix(in srgb, var(--bg-tertiary) 20%, transparent)",
  },
  "& .md-table-row-inner": {
    display: "inline-flex",
    gap: "0",
    width: "100%",
  },
  "& .md-table-cell": {
    padding: "0.25em 0.75em",
    borderBottom: "1px solid color-mix(in srgb, var(--border) 60%, transparent)",
    flex: "1",
    minWidth: "0",
  },
  "& .md-table-divider": {
    color: "var(--border)",
    padding: "0 2px",
    opacity: "0.4",
  },
  "& .md-table-sep-wrapper": {
    display: "inline-block",
    width: "100%",
  },
  "& .md-table-sep": {
    height: "2px",
    background: "linear-gradient(to right, transparent, var(--border), transparent)",
    margin: "2px 0",
  },

  // Callouts
  "& .md-callout": {
    display: "inline-block",
    width: "100%",
  },
  "& .md-callout-header": {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "0.4em 0.75em",
    borderRadius: "6px",
    borderInlineStart: "3px solid var(--callout-color, var(--accent))",
    background: "color-mix(in srgb, var(--accent) 5%, transparent)",
  },
  "& .md-callout-icon": {
    fontSize: "1.1em",
    flexShrink: "0",
  },
  "& .md-callout-type": {
    fontWeight: "600",
    color: "var(--callout-color, var(--accent))",
    textTransform: "uppercase",
    fontSize: "0.75em",
    letterSpacing: "0.05em",
  },
  "& .md-callout-title": {
    color: "var(--text-primary)",
    fontWeight: "500",
  },
  // The arrow that folds and opens a callout marked `+` or `-`.
  "& .md-callout-fold": {
    marginInlineStart: "auto",
    flexShrink: "0",
    width: "1.5em",
    height: "1.5em",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "4px",
    cursor: "pointer",
    color: "var(--text-muted)",
  },
  "& .md-callout-fold:hover": {
    background: "color-mix(in srgb, var(--text-muted) 18%, transparent)",
    color: "var(--text-primary)",
  },
  "& .md-callout-fold::before": {
    content: '""',
    width: "0.42em",
    height: "0.42em",
    borderRight: "2px solid currentColor",
    borderBottom: "2px solid currentColor",
    transform: "translateY(-20%) rotate(45deg)",
    transition: "transform 0.12s ease",
  },
  "& .md-callout-folded .md-callout-fold::before": {
    transform: "translateX(-20%) rotate(-45deg)",
  },
  "&.cm-rtl .md-callout-folded .md-callout-fold::before": {
    transform: "translateX(20%) rotate(135deg)",
  },
  "& .md-callout-reading .md-callout-header": {
    cursor: "pointer",
  },

  // Math
  ".md-math-fence": {
    color: "var(--text-muted)",
    fontSize: "0.85em",
  },
  ".md-math-block-line": {
    background: "color-mix(in srgb, var(--mauve) 4%, transparent)",
    fontFamily: "var(--editor-font, 'JetBrains Mono', monospace)",
    fontSize: "0.9em",
    color: "var(--mauve)",
  },
  "& .md-math-inline": {
    fontFamily: "var(--editor-font, 'JetBrains Mono', monospace)",
    fontSize: "0.9em",
    color: "var(--mauve)",
    background: "color-mix(in srgb, var(--mauve) 8%, transparent)",
    padding: "0.1em 0.35em",
    borderRadius: "3px",
  },

  // Footnotes
  ".md-footnote-def": {
    fontSize: "0.9em",
    color: "var(--text-secondary)",
    borderInlineStart: "2px solid var(--text-muted)",
    paddingInlineStart: "0.75em",
  },
  "& .md-footnote-label": {
    fontWeight: "600",
    color: "var(--accent)",
    fontSize: "0.85em",
  },
  // A footnote's text, shown beside its reference under the pointer. It is
  // the only thing the editor shows on hover.
  "& .cm-tooltip.cm-tooltip-hover": {
    background: "var(--bg-secondary)",
    border: "1px solid var(--border)",
    borderRadius: "8px",
    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.35)",
    overflow: "hidden",
  },
  "& .md-footnote-popover": {
    boxSizing: "border-box",
    maxWidth: "min(26rem, 80vw)",
    maxHeight: "15rem",
    overflowY: "auto",
    padding: "0.6rem 0.85rem",
    fontFamily: "var(--text-font, 'Inter', system-ui, sans-serif)",
    fontSize: "0.9em",
    lineHeight: "1.6",
    color: "var(--text-primary)",
    overflowWrap: "anywhere",
    textAlign: "start",
  },
  "& .md-footnote-popover-empty": {
    color: "var(--text-muted)",
    fontStyle: "italic",
  },
  // Sound and video embedded from the vault
  "& .md-embed-media": {
    display: "block",
    maxWidth: "100%",
    margin: "4px 0",
  },
  "& .md-embed-video-player": {
    width: "480px",
    background: "#000",
    borderRadius: "8px",
  },
  "& .md-embed-audio-player": {
    width: "360px",
  },
  "& .md-embed-pdf": { cursor: "pointer" },
  // Embedded search results
  "& .md-query": {
    display: "block",
    border: "1px solid var(--border)",
    borderRadius: "8px",
    padding: "8px 12px",
    margin: "4px 0",
    background: "color-mix(in srgb, var(--bg-surface) 40%, transparent)",
    fontSize: "0.9em",
  },
  "& .md-query-header": {
    color: "var(--text-muted)",
    fontSize: "0.8em",
    marginBottom: "6px",
  },
  "& .md-query-file": { marginTop: "4px" },
  "& .md-query-line": {
    color: "var(--text-secondary)",
    paddingInlineStart: "14px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  "& .md-query-more, & .md-query-empty": {
    color: "var(--text-muted)",
    paddingInlineStart: "14px",
    fontSize: "0.85em",
  },
  "& .md-query-error": { color: "var(--red)" },
  // Comments: there for the writer, so shown, but out of the way
  "& .md-comment": {
    color: "var(--text-muted)",
    fontStyle: "italic",
  },
  "& .md-frontmatter-line": {
    color: "var(--text-muted)",
    fontFamily: "var(--font-mono, monospace)",
    fontSize: "0.85em",
  },
  // The markdown highlighter reads YAML as markdown (a "# comment" as a
  // heading); inside the properties block its styling is switched off.
  "& .md-frontmatter-line span:not(.cm-foldPlaceholder):not(.cm-fold-arrow)": {
    color: "inherit !important",
    fontSize: "inherit !important",
    fontWeight: "normal !important",
    fontStyle: "normal !important",
    fontFamily: "inherit !important",
    textDecoration: "none !important",
  },
  "& .md-comment-line": {
    color: "var(--text-muted)",
    fontStyle: "italic",
  },
  "& .md-footnote-inline": {
    color: "var(--text-secondary)",
    fontSize: "0.78em",
    verticalAlign: "super",
    lineHeight: "1",
  },
  "& .md-footnote-inline::before": { content: '"["' },
  "& .md-footnote-inline::after": { content: '"]"' },
  "& .md-footnote-ref": {
    color: "var(--accent)",
    fontWeight: "600",
    fontSize: "0.75em",
    cursor: "pointer",
    verticalAlign: "super",
  },

  // Wikilinks
  "& .md-wikilink": {
    color: "var(--accent)",
    borderBottom: "1px dashed color-mix(in srgb, var(--accent) 40%, transparent)",
    cursor: "pointer",
  },
  "& .md-embed": {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    color: "var(--text-secondary)",
    background: "color-mix(in srgb, var(--accent) 6%, transparent)",
    padding: "0.15em 0.5em",
    borderRadius: "4px",
    border: "1px solid color-mix(in srgb, var(--accent) 12%, transparent)",
    fontSize: "0.9em",
  },
  "& .md-embed-icon": {
    fontSize: "0.85em",
    opacity: "0.6",
  },
  "& .md-embed-missing": {
    opacity: "0.6",
    textDecoration: "line-through",
  },
  "& .md-embed-block": {
    display: "block",
  },
  "& .md-embed-img": {
    display: "inline-block",
    maxWidth: "100%",
    borderRadius: "4px",
    verticalAlign: "middle",
  },

  // Highlights are colored in globals.css, which also reaches embedded
  // notes, canvas cards and slides.

  // Superscript / Subscript
  "& .md-superscript sup": {
    color: "var(--teal)",
    fontSize: "0.8em",
  },
  "& .md-subscript sub": {
    color: "var(--teal)",
    fontSize: "0.8em",
  },

  // Tags
  "& .md-tag": {
    color: "var(--green)",
    background: "color-mix(in srgb, var(--green) 8%, transparent)",
    padding: "0.1em 0.4em",
    borderRadius: "3px",
    fontSize: "0.9em",
    cursor: "pointer",
  },

  // Inline HTML (<kbd>, <mark>, etc.)
  "& .md-inline-html": {
    display: "inline",
  },
  "& .md-inline-html kbd": {
    display: "inline-block",
    padding: "0.1em 0.45em",
    fontSize: "0.85em",
    fontFamily: "var(--editor-font, 'JetBrains Mono', monospace)",
    color: "var(--text-primary)",
    background: "var(--bg-tertiary)",
    border: "1px solid var(--border)",
    borderBottom: "2px solid var(--border)",
    borderRadius: "4px",
    boxShadow: "0 1px 0 rgba(0,0,0,0.2)",
    lineHeight: "1.2",
  },
  "& .md-inline-html mark": {
    background: "color-mix(in srgb, var(--yellow) 20%, transparent)",
    color: "var(--yellow)",
    padding: "0.05em 0.2em",
    borderRadius: "2px",
  },
  "& .md-inline-html u": {
    textDecoration: "underline",
    textDecorationColor: "color-mix(in srgb, var(--accent) 40%, transparent)",
    textUnderlineOffset: "2px",
  },
  "& .md-inline-html abbr": {
    borderBottom: "1px dotted var(--text-muted)",
    cursor: "help",
  },
  "& .md-inline-html small": {
    fontSize: "0.85em",
    opacity: "0.8",
  },

  // Block-level HTML
  ".md-html-hidden": {
    fontSize: "0 !important",
    lineHeight: "0 !important",
    height: "0 !important",
    padding: "0 !important",
    margin: "0 !important",
    overflow: "hidden",
  },
  ".md-html-block": {
    background: "color-mix(in srgb, var(--bg-tertiary) 15%, transparent)",
    borderInlineStart: "2px solid color-mix(in srgb, var(--text-muted) 30%, transparent)",
    paddingInlineStart: "0.75em",
  },
  "& .md-html-inline-block": {
    display: "inline-block",
    width: "100%",
  },

  // Definition lists
  ".md-definition": {
    paddingInlineStart: "1.5em",
    color: "var(--text-secondary)",
  },
  "& .md-def-marker": {
    display: "inline-block",
    width: "0.5em",
    marginInlineEnd: "0.5em",
  },
  "& .md-def-marker::before": {
    content: '""',
    display: "inline-block",
    width: "6px",
    height: "6px",
    borderRadius: "50%",
    background: "var(--text-muted)",
    marginInlineEnd: "6px",
    verticalAlign: "middle",
  },
});

/** Syntax highlighting for raw markdown (cursor lines show source). */
export const mdHighlightStyle = HighlightStyle.define([
  { tag: tags.heading1, color: "var(--accent)", fontWeight: "bold", fontSize: "1.4em" },
  { tag: tags.heading2, color: "var(--mauve)", fontWeight: "bold", fontSize: "1.2em" },
  { tag: tags.heading3, color: "var(--green)", fontWeight: "bold", fontSize: "1.1em" },
  { tag: tags.heading4, color: "var(--yellow)", fontWeight: "bold" },
  { tag: tags.heading5, color: "var(--peach)", fontWeight: "bold" },
  { tag: tags.heading6, color: "var(--red)", fontWeight: "bold" },
  { tag: tags.strong, color: "var(--text-primary)", fontWeight: "bold" },
  { tag: tags.emphasis, color: "var(--text-primary)", fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through", opacity: "0.6" },
  { tag: tags.monospace, color: "var(--mauve)", fontFamily: "var(--editor-font, 'JetBrains Mono', monospace)" },
  { tag: tags.link, color: "var(--accent)" },
  { tag: tags.url, color: "var(--accent)", opacity: "0.7" },
  { tag: tags.quote, color: "var(--text-secondary)" },
  { tag: tags.meta, color: "var(--text-muted)" },
  { tag: tags.processingInstruction, color: "var(--text-muted)" },
]);

/** Main editor appearance theme. */
export const editorTheme = EditorView.theme({
  "&": {
    height: "100%",
    background: "var(--bg-primary)",
    color: "var(--text-primary)",
    fontSize: "var(--editor-font-size, 15px)",
  },
  // Note text. Code inside it asks for the code font by name (see above).
  ".cm-scroller": {
    fontFamily: "var(--text-font, 'Inter', system-ui, sans-serif)",
    lineHeight: "var(--editor-line-height, 1.7)",
    padding: "1rem 2rem",
    overflow: "auto",
  },
  ".cm-content": {
    caretColor: "var(--accent)",
    maxWidth: "800px",
    margin: "0 auto",
  },
  ".cm-cursor": {
    borderLeftColor: "var(--accent) !important",
    borderLeftWidth: "2px !important",
  },
  ".cm-activeLine": {
    background: "color-mix(in srgb, var(--bg-tertiary) 30%, transparent) !important",
  },
  ".cm-selectionBackground": {
    background: "color-mix(in srgb, var(--accent) 20%, transparent) !important",
  },
  "&.cm-focused .cm-selectionBackground": {
    background: "color-mix(in srgb, var(--accent) 30%, transparent) !important",
  },
  ".cm-gutters": { display: "none" },
});
