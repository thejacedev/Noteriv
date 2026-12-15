import { Decoration } from "@codemirror/view";
import type { RangeSetBuilder } from "@codemirror/state";
import { RenderedMarkdownWidget } from "./widget";
import { getBlockRenderers, getInlineRenderers } from "./registry";
import type { BlockContext, InlineContext, InlineReplacement } from "./types";

/**
 * The pieces every registered inline renderer finds in a stretch of text,
 * without the ones that overlap an earlier renderer's, in the order they are
 * written. Positions count from `offset`.
 */
export function inlineReplacements(text: string, offset: number, context: InlineContext): InlineReplacement[] {
  const renderers = getInlineRenderers();
  const replacements: InlineReplacement[] = [];

  for (const renderer of renderers) {
    const found = renderer.find(text, offset, context);
    for (const r of found) {
      // Skip if overlapping with an existing replacement
      const overlaps = replacements.some(
        (existing) =>
          (r.from >= existing.from && r.from < existing.to) ||
          (r.to > existing.from && r.to <= existing.to)
      );
      if (!overlaps) {
        replacements.push(r);
      }
    }
  }

  // Sort by position (required by RangeSetBuilder)
  replacements.sort((a, b) => a.from - b.from);
  return replacements;
}

/** Adds a decoration to the builder for each inline piece of a line. */
export function addInlineDecorations(
  builder: RangeSetBuilder<Decoration>,
  lineStart: number,
  text: string,
  context: InlineContext
) {
  for (const r of inlineReplacements(text, lineStart, context)) {
    builder.add(
      r.from,
      r.to,
      Decoration.replace({
        widget: new RenderedMarkdownWidget(r.html, r.className, r.media ?? null),
      })
    );
  }
}

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * A stretch of note text as HTML, with the inline formatting a line of the
 * note gets: for text that is shown somewhere other than in its own line,
 * such as a footnote in its popover. The text is note content and the result
 * is not sanitized: whoever puts it in the page passes it through
 * `sanitizeHtml`, as the widgets do.
 */
export function inlineHtml(text: string, context: InlineContext): string {
  let html = "";
  let at = 0;
  for (const r of inlineReplacements(text, 0, context)) {
    html += `${escapeText(text.slice(at, r.from))}<span class="${r.className}">${r.html}</span>`;
    at = r.to;
  }
  return html + escapeText(text.slice(at));
}

/**
 * Draws one line that is not being edited: the first block renderer that
 * takes it, then inline formatting. A block renderer that leaves text to
 * format says where it starts (the text after `> ` in a quote, after the
 * marker in a list item, after the `#`s in a heading); a line no block
 * renderer takes is a paragraph, formatted from its start.
 */
export function drawLine(ctx: BlockContext, inlineContext: InlineContext) {
  for (const renderer of getBlockRenderers()) {
    if (!renderer.process(ctx)) continue;
    const inline = renderer.getContent?.(ctx.text) ?? null;
    if (inline) addInlineDecorations(ctx.builder, ctx.line.from + inline.offset, inline.content, inlineContext);
    return;
  }
  addInlineDecorations(ctx.builder, ctx.line.from, ctx.text, inlineContext);
}
