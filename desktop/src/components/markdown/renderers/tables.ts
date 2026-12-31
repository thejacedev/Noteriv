import { Decoration, WidgetType, EditorView } from "@codemirror/view";
import { RenderedMarkdownWidget } from "../widget";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { splitCells } from "@/lib/table-row";
import { startsWithSpoiler } from "@/lib/extra-marks";
import { cellHtml } from "../line-decorations";
import { unloadPlayers } from "./media-player";
import type { BlockRenderer, BlockContext, InlineContext, InlineRenderer } from "../types";

const tableRowRegex = /^\|(.+)\|\s*$/;
const separatorRegex = /^\|[\s:]*-+[\s:]*(\|[\s:]*-+[\s:]*)*\|\s*$/;
/** A box in a cell, but not a link with a one-letter text: `[x](address)` or `[[x]]`. A function, since a pattern with the `g` flag remembers where it stopped. */
const checkboxPattern = () => /(?<!\[)\[([xX ])\](?![(\]])/g;

interface CellCheckbox {
  pos: number;    // absolute document position of '['
  checked: boolean;
}

/** Draws `[ ]` and `[x]` in a cell as a box. */
const checkboxRenderer: InlineRenderer = {
  name: "table-checkbox",
  priority: 6, // Before links

  find(text, offset) {
    return Array.from(text.matchAll(checkboxPattern()), (match) => {
      const checked = match[1] !== " ";
      return {
        from: offset + match.index,
        to: offset + match.index + match[0].length,
        html: `<span class="md-cb-box">${checked ? "\u2713" : ""}</span>`,
        className: `md-table-checkbox${checked ? " checked" : ""}`,
      };
    });
  },
};

/** The boxes in a line of a table, where they are in the line. One in inline code is an example. */
export function rowCheckboxes(line: string): { at: number; checked: boolean }[] {
  const text = line.replace(/(`+)[^`]*?\1/g, (code) => " ".repeat(code.length));
  return Array.from(text.matchAll(checkboxPattern()), (match) => ({ at: match.index, checked: match[1] !== " " }));
}

/**
 * The cells of a table's row as HTML, each with the inline formatting a line
 * of the note gets: links, footnotes (issue 136), bold text, code. `row` is
 * what stands between the outer bars. The text is note content, and the
 * widget sanitizes it.
 */
export function rowHtml(row: string, context: InlineContext): string {
  const inCell = { ...context, also: [checkboxRenderer] };
  return splitCells(row)
    .map((cell) => `<span class="md-table-cell">${cellHtml(cell, inCell)}</span>`)
    .join('<span class="md-table-divider">|</span>');
}

/**
 * A row of a rendered table.
 *
 * Cell text is note content, so this widget carries the same injection risk as
 * {@link RenderedMarkdownWidget} and sanitizes at the same point: where the
 * markup reaches the document. It cannot reuse that widget because the cells
 * need click handlers bound to the checkboxes inside them.
 */
class TableRowWidget extends WidgetType {
  constructor(
    readonly cellsHtml: string,
    readonly checkboxes: CellCheckbox[]
  ) {
    super();
  }

  toDOM(view: EditorView) {
    const span = document.createElement("span");
    span.className = "md-table-row-inner";
    span.innerHTML = sanitizeHtml(this.cellsHtml);

    // Checkboxes are matched to document positions by their order in the row,
    // so bind only when the row rendered exactly the ones we counted in the
    // source line. Sanitizing can drop a cell that carried one, and cell text
    // can carry markup that looks like one; either way the mapping is no longer
    // trustworthy and a click would edit the wrong position.
    const cbEls = span.querySelectorAll<HTMLElement>(".md-table-checkbox");
    if (cbEls.length !== this.checkboxes.length) return span;
    cbEls.forEach((el, i) => {
      const cb = this.checkboxes[i];
      if (!cb) return;
      el.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const newChar = cb.checked ? " " : "x";
        view.dispatch({ changes: { from: cb.pos + 1, to: cb.pos + 2, insert: newChar } });
      });
    });

    return span;
  }

  eq(other: TableRowWidget) {
    return (
      this.cellsHtml === other.cellsHtml &&
      this.checkboxes.length === other.checkboxes.length &&
      this.checkboxes.every((c, i) => c.pos === other.checkboxes[i].pos && c.checked === other.checkboxes[i].checked)
    );
  }

  destroy(dom: HTMLElement) {
    unloadPlayers(dom);
  }

  ignoreEvent(e: Event) {
    const target = e.target as Partial<HTMLElement> | null;
    // A player takes every click on it, as one in a line of its own does.
    if (target?.closest?.(".md-media, video, audio")) return true;
    return e.type === "mousedown" && Boolean(target?.closest?.(".md-table-checkbox, .md-img-wrapper"));
  }
}

/**
 * Whether a line is one of a table's: the table's rule, `|---|`, is right
 * under it, or somewhere above it with nothing but rows between.
 */
export function standsInTable(lineAt: (n: number) => string | null, n: number): boolean {
  if (separatorRegex.test(lineAt(n + 1) ?? "")) return true;
  for (let i = n - 1; ; i--) {
    const above = lineAt(i);
    if (above === null || !tableRowRegex.test(above)) return false;
    if (separatorRegex.test(above)) return true;
  }
}

export const tableRenderer: BlockRenderer = {
  name: "tables",
  process(ctx: BlockContext, inline: InlineContext = { notePath: "" }): boolean {
    const match = ctx.text.match(tableRowRegex);
    if (!match) return false;

    // `||hidden||` is a line with a spoiler, unless it stands in a table (issue 158).
    if (startsWithSpoiler(ctx.text)) {
      const doc = ctx.state?.doc;
      if (!doc || !standsInTable((n) => (n >= 1 && n <= doc.lines ? doc.line(n).text : null), ctx.lineNumber)) return false;
    }

    // Separator rows (|---|---|)
    if (separatorRegex.test(ctx.text)) {
      ctx.builder.add(
        ctx.line.from,
        ctx.line.to,
        Decoration.replace({
          widget: new RenderedMarkdownWidget(
            '<div class="md-table-sep"></div>',
            "md-table-sep-wrapper"
          ),
        })
      );
      return true;
    }

    // Collect checkbox positions from raw line text
    const checkboxes: CellCheckbox[] = rowCheckboxes(ctx.text).map((box) => ({
      pos: ctx.line.from + box.at,
      checked: box.checked,
    }));

    ctx.builder.add(ctx.line.from, ctx.line.from, Decoration.line({ class: "md-table-row" }));
    ctx.builder.add(
      ctx.line.from,
      ctx.line.to,
      Decoration.replace({
        widget: new TableRowWidget(rowHtml(match[1], inline), checkboxes),
      })
    );

    return true;
  },
};
