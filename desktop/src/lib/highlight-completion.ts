/**
 * Colors offered after a `==` that opens a highlight (issue 87), as Obsidian
 * offers them. Picking one puts its emoji in after the `==`; typing on
 * instead closes the list.
 */

import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";

import { HIGHLIGHT_COLORS, opensHighlight } from "./highlight-colors";
import { inCodeOrProperties } from "./tag-completion";

export function highlightColorCompletions(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos);
  const lineAboveHasText = line.number > 1 && context.state.doc.line(line.number - 1).text.trim() !== "";
  if (!opensHighlight(line.text, context.pos - line.from, lineAboveHasText)) return null;
  if (inCodeOrProperties(context.state, context.pos)) return null;
  return {
    from: context.pos,
    filter: false,
    options: HIGHLIGHT_COLORS.map((color) => ({
      label: color.label,
      detail: "highlight",
      // The class colors the dot in front: the app draws it, not the emoji font.
      type: `hl-${color.id}`,
      apply: color.emoji,
    })),
  };
}
