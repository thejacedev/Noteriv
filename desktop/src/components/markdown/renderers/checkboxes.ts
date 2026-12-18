import { Decoration, WidgetType, EditorView } from "@codemirror/view";
import { addListFrame, hideItemHeadingMarker, itemHeadingClass } from "./list-layout";
import { listItemContent, listItemOf } from "./lists";
import type { BlockRenderer, BlockContext } from "../types";
import { checkboxClick } from "@/lib/checkbox-sync";

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly pos: number,        // position of [ in the document
  ) {
    super();
  }

  toDOM(view: EditorView) {
    const span = document.createElement("span");
    span.className = "md-checkbox-wrapper";

    const box = document.createElement("span");
    box.className = `md-checkbox ${this.checked ? "checked" : ""}`;

    const inner = document.createElement("span");
    inner.className = "md-cb-box";
    inner.textContent = this.checked ? "\u2713" : "";
    box.appendChild(inner);

    box.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();

      // Toggle [x] <-> [ ] in the document
      const newChar = this.checked ? " " : "x";
      // pos points to [, so pos+1 is the x or space. The click is marked so
      // that nested boxes can follow it (issue 83).
      view.dispatch({
        changes: { from: this.pos + 1, to: this.pos + 2, insert: newChar },
        annotations: checkboxClick.of(true),
      });
    });

    span.appendChild(box);
    return span;
  }

  ignoreEvent() { return true; }

  eq(other: CheckboxWidget) {
    return this.checked === other.checked && this.pos === other.pos;
  }
}

export const checkboxRenderer: BlockRenderer = {
  name: "checkboxes",
  process(ctx: BlockContext): boolean {
    const item = listItemOf(ctx, "task");
    if (!item || !item.task) return false;

    // The indent stays in the line, in front of the box: a subtask is drawn
    // as far in as it is written.
    const markerFrom = addListFrame(ctx.builder, ctx.line.from, item, itemHeadingClass(item));

    ctx.builder.add(
      markerFrom,
      ctx.line.from + item.contentOffset,
      Decoration.replace({
        // The widget is told where the `[` is, which is where a click writes.
        widget: new CheckboxWidget(item.task.checked, ctx.line.from + item.task.bracket),
      })
    );
    hideItemHeadingMarker(ctx.builder, ctx.line.from, item);

    return true;
  },

  getContent(text: string): { offset: number; content: string } | null {
    return listItemContent(text, "task");
  },
};
