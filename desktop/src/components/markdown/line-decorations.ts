import { Decoration } from "@codemirror/view";
import type { RangeSetBuilder } from "@codemirror/state";
import { RenderedMarkdownWidget } from "./widget";
import { getBlockRenderers, getInlineRenderers } from "./registry";
import type { BlockContext, InlineContext, InlineReplacement } from "./types";

/**
 * Collect inline replacements from all registered inline renderers,
 * resolve overlaps, and add decorations to the builder.
 */
export function addInlineDecorations(
  builder: RangeSetBuilder<Decoration>,
  lineStart: number,
  text: string,
  context: InlineContext
) {
  const renderers = getInlineRenderers();
  const replacements: InlineReplacement[] = [];

  for (const renderer of renderers) {
    const found = renderer.find(text, lineStart, context);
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

  for (const r of replacements) {
    builder.add(
      r.from,
      r.to,
      Decoration.replace({
        widget: new RenderedMarkdownWidget(r.html, r.className),
      })
    );
  }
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
