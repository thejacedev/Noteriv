import type { InlineRenderer, InlineReplacement } from "../types";
import { isExternalPath, parseDestination } from "@/lib/link-resolve";
import { linkPattern } from "@/lib/link-text";

function escapeAttr(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** The attribute that marks a link to a file in the vault, holding its destination as written. */
export const VAULT_LINK_ATTRIBUTE = "data-vault-link";

/**
 * The opening tag for a markdown link with this destination (the text
 * between `](` and `)`).
 *
 * A web or mail address keeps its `href`, which the app opens in the
 * browser. Anything else is a link to a file in the vault, or to a heading
 * in this note: it carries its destination in `data-vault-link` and has no
 * `href`, so a click can only do what the app's own handler does with it
 * and never sends the window somewhere.
 */
export function linkOpenTag(destination: string): string {
  const { path, fragment } = parseDestination(destination);
  if (isExternalPath(path)) {
    return `<a href="${escapeAttr(path + fragment)}" class="md-link">`;
  }
  return `<a class="md-link" ${VAULT_LINK_ATTRIBUTE}="${escapeAttr(destination)}">`;
}

export const linkRenderer: InlineRenderer = {
  name: "links",
  priority: 20, // After images (which use similar syntax)

  find(text: string, offset: number): InlineReplacement[] {
    const results: InlineReplacement[] = [];
    const regex = linkPattern();
    let match;

    while ((match = regex.exec(text)) !== null) {
      const from = offset + match.index;
      const open = linkOpenTag(match[2]);
      results.push({
        from,
        to: from + match[0].length,
        html: "",
        inner: { from: from + 1, to: from + 1 + match[1].length, wrap: (html) => `${open}${html}</a>`, isLink: true },
        className: "md-link-wrapper",
      });
    }

    return results;
  },
};
