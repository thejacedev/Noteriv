import { Decoration } from "@codemirror/view";
import type { RangeSetBuilder } from "@codemirror/state";
import { RenderedMarkdownWidget } from "./widget";
import { getBlockRenderers, getInlineRenderers } from "./registry";
import { shownLinkText } from "@/lib/link-text";
import { imageDataAside, type ShortText } from "@/lib/embedded-images";
import type { BlockContext, InlineContext, InlineRenderer, InlineReplacement } from "./types";

/** What makes a link of its own out of a piece of text, and so has no place in a link's text. */
const LINK_RENDERERS = new Set(["links", "autolinks", "wikilinks", "tags"]);

function renderersFor(context: InlineContext): readonly InlineRenderer[] {
  let renderers = getInlineRenderers();
  if (context.insideLink) renderers = renderers.filter((r) => !LINK_RENDERERS.has(r.name));
  if (context.also) renderers = [...renderers, ...context.also].sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
  return renderers;
}

/** Tags, comments, and the elements whose text is not markdown either. */
const TAGS = /<(a|code|pre|svg|math|audio|video)\b[^<>]*>.*?<\/\1>|<!--.*?-->|<\/?[a-z][^<>]*>/gi;

/**
 * The pieces every registered inline renderer finds in a stretch of text,
 * without the ones that overlap an earlier renderer's, in the order they are
 * written. Positions count from `offset`.
 *
 * A piece that holds whole earlier ones takes their place: `==[[Note]]==` is
 * one highlight, and the link is drawn as part of it.
 */
export function inlineReplacements(text: string, offset: number, context: InlineContext): InlineReplacement[] {
  const found: InlineReplacement[] = [];
  // A picture stored in the note is drawn by its own renderer. The others need not go through its data.
  const aside = imageDataAside(text);
  const tags = context.tagsWork
    ? Array.from(text.matchAll(TAGS), (m) => ({ from: offset + m.index, to: offset + m.index + m[0].length }))
    : [];

  for (const renderer of renderersFor(context)) {
    const pieces = aside && renderer.name !== "images"
      ? renderer.find(aside.short, offset, context).map((r) => inWholeText(r, aside, offset))
      : renderer.find(text, offset, context);
    for (const r of pieces) {
      if (tags.some((tag) => r.from > tag.from && r.from < tag.to)) continue;
      // Skip if overlapping with an existing replacement
      const overlaps = found.some(
        (existing) =>
          (r.from >= existing.from && r.from < existing.to) ||
          (r.to > existing.from && r.to <= existing.to)
      );
      if (!overlaps) found.push(r);
    }
  }

  // By position (required by RangeSetBuilder), the longest first.
  found.sort((a, b) => a.from - b.from || b.to - a.to);
  const replacements: InlineReplacement[] = [];
  let end = -1;
  for (const r of found) {
    if (r.from < end) continue;
    end = r.to;
    replacements.push(r.inner ? withInnerDrawn(r, r.inner, text, offset, context) : r);
  }
  return replacements;
}

/** A piece found in the short text, as it is in the whole one. */
function inWholeText(r: InlineReplacement, aside: ShortText, offset: number): InlineReplacement {
  const at = (position: number) => offset + aside.position(position - offset);
  const { inner } = r;
  return {
    ...r,
    from: at(r.from),
    to: at(r.to),
    html: aside.restore(r.html),
    ...(inner && { inner: { ...inner, from: at(inner.from), to: at(inner.to), wrap: (html: string) => aside.restore(inner.wrap(html)) } }),
  };
}

function withInnerDrawn(
  r: InlineReplacement,
  inner: NonNullable<InlineReplacement["inner"]>,
  text: string,
  offset: number,
  context: InlineContext
): InlineReplacement {
  const drawn = drawInline(text.slice(inner.from - offset, inner.to - offset), inner.from, {
    ...context,
    tagsWork: true,
    insideLink: context.insideLink || inner.isLink,
    // A click on a picture in a link opens the link, so it is not selected and resized (issue 144).
    fixedPictures: context.fixedPictures || inner.isLink,
  });
  return { ...r, html: inner.wrap(drawn.html), media: r.media ?? (drawn.media ? "inside" : undefined) };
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
 * Text as HTML in which the tags work (`<br>`, `<sup>2</sup>`), and so do
 * entities. A `<` that starts no tag is a character: the browser would drop
 * what follows it.
 */
function keepTags(text: string): string {
  return text.replace(/<(?!!--|\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>)/gi, "&lt;");
}

function drawInline(text: string, offset: number, context: InlineContext): { html: string; media: boolean } {
  const asHtml = context.tagsWork ? keepTags : escapeText;
  const plain = context.insideLink ? (part: string) => asHtml(shownLinkText(part)) : asHtml;
  let html = "";
  let at = 0;
  let media = false;
  for (const r of inlineReplacements(text, offset, context)) {
    html += `${plain(text.slice(at, r.from - offset))}<span class="${r.className}">${r.html}</span>`;
    at = r.to - offset;
    if (r.media) media = true;
  }
  return { html: html + plain(text.slice(at)), media };
}

/**
 * A stretch of note text as HTML, with the inline formatting a line of the
 * note gets: for text that is shown somewhere other than in its own line,
 * such as a footnote in its popover. The text is note content and the result
 * is not sanitized: whoever puts it in the page passes it through
 * `sanitizeHtml`, as the widgets do.
 */
export function inlineHtml(text: string, context: InlineContext): string {
  return drawInline(text, 0, { ...context, fixedPictures: true }).html;
}

/** The text of a table's cell as HTML (issue 136), with the tags in it kept. Not sanitized, as `inlineHtml`. */
export function cellHtml(text: string, context: InlineContext): string {
  // A resized picture's size is written behind a "|", which would end the cell.
  return drawInline(text, 0, { ...context, fixedPictures: true, tagsWork: true }).html;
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
    if (!renderer.process(ctx, inlineContext)) continue;
    const inline = renderer.getContent?.(ctx.text) ?? null;
    if (inline) addInlineDecorations(ctx.builder, ctx.line.from + inline.offset, inline.content, inlineContext);
    return;
  }
  addInlineDecorations(ctx.builder, ctx.line.from, ctx.text, inlineContext);
}
