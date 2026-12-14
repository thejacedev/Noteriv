import { Decoration } from "@codemirror/view";
import { RenderedMarkdownWidget } from "../widget";
import { parseListLine, type ListKind, type ListLine } from "@/lib/list-line";
import { addListFrame, hideItemHeadingMarker, itemHeadingClass, markerWidth } from "./list-layout";
import type { BlockRenderer, BlockContext } from "../types";

/** The line as a list item of one kind, read with the editor's tab size. */
export function listItemOf(ctx: BlockContext, kind: ListKind): ListLine | null {
  const item = parseListLine(ctx.text, ctx.state?.tabSize ?? 4);
  return item && item.kind === kind ? item : null;
}

/** The text of a list item that inline markdown is drawn in: what follows the marker, and the `#`s of a heading. */
export function listItemContent(text: string, kind: ListKind): { offset: number; content: string } | null {
  const item = parseListLine(text);
  if (!item || item.kind !== kind) return null;
  return { offset: item.textOffset, content: item.text };
}

const numberMarks = new Map<string, Decoration>();

/** The number of an ordered item, in a box as wide as the line hangs back. */
function numberMark(item: ListLine): Decoration {
  const width = markerWidth(item);
  let mark = numberMarks.get(width);
  if (!mark) {
    mark = Decoration.mark({ class: "md-ol-marker", attributes: { style: `min-width:calc${width}` } });
    numberMarks.set(width, mark);
  }
  return mark;
}

export const unorderedListRenderer: BlockRenderer = {
  name: "unordered-list",
  process(ctx: BlockContext): boolean {
    const item = listItemOf(ctx, "bullet");
    if (!item) return false;

    const markerFrom = addListFrame(ctx.builder, ctx.line.from, item, itemHeadingClass(item));

    // Replace the bullet marker with a rendered bullet
    ctx.builder.add(
      markerFrom,
      ctx.line.from + item.contentOffset,
      Decoration.replace({
        widget: new RenderedMarkdownWidget("&#8226;", "md-bullet"),
      })
    );
    hideItemHeadingMarker(ctx.builder, ctx.line.from, item);

    return true;
  },

  getContent(text: string): { offset: number; content: string } | null {
    return listItemContent(text, "bullet");
  },
};

export const orderedListRenderer: BlockRenderer = {
  name: "ordered-list",
  process(ctx: BlockContext): boolean {
    const item = listItemOf(ctx, "ordered");
    if (!item) return false;

    const markerFrom = addListFrame(ctx.builder, ctx.line.from, item, itemHeadingClass(item));
    ctx.builder.add(markerFrom, ctx.line.from + item.contentOffset, numberMark(item));
    hideItemHeadingMarker(ctx.builder, ctx.line.from, item);

    return true;
  },

  getContent(text: string): { offset: number; content: string } | null {
    return listItemContent(text, "ordered");
  },
};
