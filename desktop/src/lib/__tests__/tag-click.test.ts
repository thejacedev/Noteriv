import { describe, expect, it } from "vitest";
import { tagRenderer } from "../../components/markdown/renderers/tags";
import { parseTags, rowsToOpen } from "../tag-utils";

describe("a tag in a note", () => {
  it("carries its name for the click", () => {
    const [tag] = tagRenderer.find("see #project/alpha here", 10);
    expect(tag.from).toBe(14);
    expect(tag.to).toBe(28);
    expect(tag.html).toBe('<span class="md-tag" data-tag="project/alpha">#project/alpha</span>');
  });

  it("names the tag the way the tag pane lists it", () => {
    const text = "one #Work and #work/2026 and #to-do";
    const drawn = tagRenderer.find(text, 0).map((t) => `#${/data-tag="([^"]*)"/.exec(t.html)?.[1]}`);
    expect(drawn).toEqual(parseTags(text));
  });
});

describe("rowsToOpen", () => {
  it("opens the tag itself", () => {
    expect(rowsToOpen("#work")).toEqual(["#work", "__group:work:0"]);
  });

  it("opens every tag above a nested one, a tag of its own or not", () => {
    expect(rowsToOpen("#project/alpha/beta")).toEqual([
      "#project",
      "__group:project:0",
      "#project/alpha",
      "__group:alpha:1",
      "#project/alpha/beta",
      "__group:beta:2",
    ]);
  });
});
