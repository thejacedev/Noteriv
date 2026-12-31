import { beforeAll, describe, expect, it } from "vitest";
import { rowCheckboxes, rowHtml } from "../../components/markdown/renderers/tables";
import { markdownToHTML } from "../markdown-to-html";
import { splitCells } from "../table-row";
import { registerTestRenderers } from "./markdown-test-renderers";

beforeAll(() => registerTestRenderers());

const row = (text: string) => rowHtml(text.replace(/^\||\|$/g, ""), { notePath: "" });

describe("splitCells", () => {
  it("splits at the bars", () => {
    expect(splitCells(" a | b |  ")).toEqual(["a", "b", ""]);
  });

  it("keeps a bar written with a backslash in its cell", () => {
    expect(splitCells(" [[Note\\|name]] | `a\\|b` ")).toEqual(["[[Note|name]]", "`a|b`"]);
  });
});

describe("a row of a table", () => {
  it("draws a footnote's reference (issue 136)", () => {
    const html = row("| Cell 1 | Cell 2[^1] |");
    expect(html).toContain('Cell 2<span class="md-footnote"><sup class="md-footnote-ref">1</sup></span>');
    expect(html).not.toContain("[^1]");
  });

  it("draws a link with a name of its own, and in the pages that leave the app", () => {
    expect(row("| [[Note\\|name]] | x |")).toContain('data-target="Note">name</span>');
    expect(markdownToHTML("| a | b |\n|---|---|\n| [[Note\\|name]] | x |")).toContain(">[[Note|name]]</td>");
  });

  it("draws as many boxes as there are in the line, so that a click changes the right one", () => {
    for (const line of [
      "| [ ] | [x] |",
      "| [X] done | ==[ ] later== |",
      "| `[x]` | [ ] |",
      "| [x](https://a.b) | [ ] |",
      "| [[x]] | [x] |",
      "| **[x] a** [^1] | [[A\\|x]] [ ] |",
    ]) {
      expect(row(line).match(/md-table-checkbox/g)?.length ?? 0).toBe(rowCheckboxes(line).length);
    }
  });

  it("does not draw as many where something else took one, so that no click is taken for another box", () => {
    for (const line of ["| ^[x] | [ ] |", '| <a title="[x]">a</a> | [ ] |']) {
      expect(row(line).match(/md-table-checkbox/g)?.length ?? 0).toBeLessThan(rowCheckboxes(line).length);
    }
  });

  it("knows where each box is and whether it is ticked", () => {
    expect(rowCheckboxes("| [ ] | [x] |")).toEqual([
      { at: 2, checked: false },
      { at: 8, checked: true },
    ]);
  });
});
