/**
 * The editor's renderers for tests: the built-in ones, in the order the app
 * registers them (`renderers/index.ts`), without the few that need a page to
 * load (images, embeds, raw HTML, callouts and tables).
 */

import { registerBlockRenderer, registerInlineRenderer } from "../../components/markdown/registry";
import { horizontalRuleRenderer } from "../../components/markdown/renderers/horizontal-rule";
import { headingRenderer } from "../../components/markdown/renderers/headings";
import { blockquoteRenderer } from "../../components/markdown/renderers/blockquotes";
import { checkboxRenderer } from "../../components/markdown/renderers/checkboxes";
import { unorderedListRenderer, orderedListRenderer } from "../../components/markdown/renderers/lists";
import { footnoteDefRenderer, footnoteRefRenderer } from "../../components/markdown/renderers/footnotes";
import { definitionListRenderer } from "../../components/markdown/renderers/definition-lists";
import { linkRenderer } from "../../components/markdown/renderers/links";
import { autolinkRenderer } from "../../components/markdown/renderers/autolinks";
import { wikilinkRenderer } from "../../components/markdown/renderers/wikilinks";
import { highlightRenderer, superscriptRenderer, subscriptRenderer } from "../../components/markdown/renderers/highlight";
import { underlineRenderer, spoilerRenderer } from "../../components/markdown/renderers/extra-marks";
import { inlineMathRenderer } from "../../components/markdown/renderers/math";
import { tagRenderer } from "../../components/markdown/renderers/tags";
import { inlineRenderers } from "../../components/markdown/renderers/inline";
import { commentRenderer, inlineFootnoteRenderer } from "../../components/markdown/renderers/comments";

export function registerTestRenderers() {
  registerBlockRenderer(horizontalRuleRenderer);
  registerBlockRenderer(headingRenderer);
  registerBlockRenderer(blockquoteRenderer);
  registerBlockRenderer(checkboxRenderer);
  registerBlockRenderer(unorderedListRenderer);
  registerBlockRenderer(orderedListRenderer);
  registerBlockRenderer(footnoteDefRenderer);
  registerBlockRenderer(definitionListRenderer);

  registerInlineRenderer(commentRenderer);
  registerInlineRenderer(inlineFootnoteRenderer);
  registerInlineRenderer(footnoteRefRenderer);
  registerInlineRenderer(wikilinkRenderer);
  registerInlineRenderer(inlineMathRenderer);
  registerInlineRenderer(linkRenderer);
  registerInlineRenderer(highlightRenderer);
  registerInlineRenderer(autolinkRenderer);
  registerInlineRenderer(superscriptRenderer);
  registerInlineRenderer(subscriptRenderer);
  registerInlineRenderer(underlineRenderer);
  registerInlineRenderer(spoilerRenderer);
  for (const r of inlineRenderers) registerInlineRenderer(r);
  registerInlineRenderer(tagRenderer);
}
