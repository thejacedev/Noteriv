import type { InlineRenderer, InlineReplacement } from "../types";

interface InlinePattern {
  name: string;
  regex: RegExp;
  className: string;
  render: (captured: string) => string;
}

const patterns: InlinePattern[] = [
  {
    name: "bold-italic",
    regex: /(?<!\*)\*\*\*(.+?)\*\*\*(?!\*)/g,
    className: "md-bold-italic",
    render: (m) => `<strong><em>${m}</em></strong>`,
  },
  {
    name: "bold",
    regex: /(?<!\*)\*\*(.+?)\*\*(?!\*)/g,
    className: "md-bold",
    render: (m) => `<strong>${m}</strong>`,
  },
  {
    name: "italic",
    regex: /(?<!\*)\*(.+?)\*(?!\*)/g,
    className: "md-italic",
    render: (m) => `<em>${m}</em>`,
  },
  {
    name: "strikethrough",
    regex: /~~(.+?)~~/g,
    className: "md-strikethrough",
    render: (m) => `<del>${m}</del>`,
  },
  {
    name: "inline-code",
    regex: /(?<!`)`([^`]+)`(?!`)/g,
    className: "md-inline-code",
    render: (m) => `<code>${m}</code>`,
  },
];

/**
 * Emphasis written with underscores. Unlike a star, an underscore inside a
 * word is not markup (`snake_case`, `file_name.md`), and neither is one
 * behind a backslash. These run after links and code, so an address or a
 * piece of code that holds underscores is left whole.
 */
const WORD = "\\p{L}\\p{N}_";
function underscores(count: number): RegExp {
  const mark = "_".repeat(count);
  return new RegExp(`(?<![${WORD}\\\\])${mark}(?![\\s_])(.+?)(?<![\\s_\\\\])${mark}(?![${WORD}])`, "gu");
}

const underscorePatterns: InlinePattern[] = [
  {
    name: "bold-italic-underscore",
    regex: underscores(3),
    className: "md-bold-italic",
    render: (m) => `<strong><em>${m}</em></strong>`,
  },
  {
    name: "bold-underscore",
    regex: underscores(2),
    className: "md-bold",
    render: (m) => `<strong>${m}</strong>`,
  },
  {
    name: "italic-underscore",
    regex: underscores(1),
    className: "md-italic",
    render: (m) => `<em>${m}</em>`,
  },
];

/** Creates an InlineRenderer for a single formatting pattern. */
function makeInlineRenderer(pattern: InlinePattern, priority = 50): InlineRenderer {
  return {
    name: `inline-${pattern.name}`,
    priority,
    find(text: string, offset: number): InlineReplacement[] {
      const results: InlineReplacement[] = [];
      const re = new RegExp(pattern.regex.source, pattern.regex.flags);
      let match;

      while ((match = re.exec(text)) !== null) {
        results.push({
          from: offset + match.index,
          to: offset + match.index + match[0].length,
          html: pattern.render(match[1]),
          className: pattern.className,
        });
      }

      return results;
    },
  };
}

/** All inline formatting renderers (bold, italic, code, etc.) */
export const inlineRenderers: InlineRenderer[] = [
  ...patterns.map((pattern) => makeInlineRenderer(pattern)),
  // After bare addresses (55), before tags (90).
  ...underscorePatterns.map((pattern) => makeInlineRenderer(pattern, 56)),
];
