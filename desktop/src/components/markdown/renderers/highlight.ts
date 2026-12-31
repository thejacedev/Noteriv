import type { InlineRenderer, InlineReplacement } from "../types";
import { findHighlights, markClass } from "@/lib/highlight-colors";

// Highlight: ==text==, or ==🔴text== in a color (issue 87). The color emoji
// stays in the note and is not drawn.
export const highlightRenderer: InlineRenderer = {
  name: "inline-highlight",
  priority: 45,

  find(text: string, offset: number): InlineReplacement[] {
    return findHighlights(text).map((h) => ({
      from: offset + h.from,
      to: offset + h.to,
      html: "",
      inner: {
        from: offset + h.textFrom,
        to: offset + h.textTo,
        wrap: (html) => `<mark class="${markClass(h.color)}">${html}</mark>`,
      },
      className: "md-highlight-wrapper",
    }));
  },
};

// Superscript: ^text^
export const superscriptRenderer: InlineRenderer = {
  name: "inline-superscript",
  priority: 46,

  find(text: string, offset: number): InlineReplacement[] {
    const results: InlineReplacement[] = [];
    // Match ^text^ but not ^^
    const regex = /(?<!\^)\^([^\^\s][^\^]*?)\^(?!\^)/g;
    let match;

    while ((match = regex.exec(text)) !== null) {
      results.push({
        from: offset + match.index,
        to: offset + match.index + match[0].length,
        html: "",
        inner: { from: offset + match.index + 1, to: offset + match.index + 1 + match[1].length, wrap: (html) => `<sup>${html}</sup>` },
        className: "md-superscript",
      });
    }

    return results;
  },
};

// Subscript: ~text~  (single tilde, not ~~strikethrough~~)
export const subscriptRenderer: InlineRenderer = {
  name: "inline-subscript",
  priority: 47,

  find(text: string, offset: number): InlineReplacement[] {
    const results: InlineReplacement[] = [];
    // Match ~text~ but not ~~text~~
    const regex = /(?<!~)~([^~\s][^~]*?)~(?!~)/g;
    let match;

    while ((match = regex.exec(text)) !== null) {
      results.push({
        from: offset + match.index,
        to: offset + match.index + match[0].length,
        html: "",
        inner: { from: offset + match.index + 1, to: offset + match.index + 1 + match[1].length, wrap: (html) => `<sub>${html}</sub>` },
        className: "md-subscript",
      });
    }

    return results;
  },
};
