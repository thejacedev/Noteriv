import type { InlineRenderer, InlineReplacement } from "../types";
import { extraMarks, findMarks, spoilerHtml, underlineHtml, type ExtraMark } from "@/lib/extra-marks";

function markRenderer(
  name: string,
  priority: number,
  mark: ExtraMark,
  isOn: () => boolean,
  wrap: (html: string) => string,
  className: string
): InlineRenderer {
  return {
    name,
    priority,
    find(text: string, offset: number): InlineReplacement[] {
      if (!isOn()) return [];
      return findMarks(text, mark).map((m) => ({
        from: offset + m.from,
        to: offset + m.to,
        html: "",
        inner: { from: offset + m.textFrom, to: offset + m.textTo, wrap },
        className,
      }));
    },
  };
}

// Both run before bare addresses (55), so that `++https://a.b++` is one
// underlined address and not an address that ends in `++`.

/** Underline: ++text++, when it is turned on (issue 159). */
export const underlineRenderer = markRenderer(
  "inline-underline", 48, "++", () => extraMarks().underline, underlineHtml, "md-underline-wrapper"
);

/** Spoiler: ||text||, covered until it is clicked, when it is turned on (issue 158). */
export const spoilerRenderer = markRenderer(
  "inline-spoiler", 49, "||", () => extraMarks().spoilers, spoilerHtml, "md-spoiler-wrapper"
);
