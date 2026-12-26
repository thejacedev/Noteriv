import { describe, expect, it } from "vitest";
import { headOf, shownValue } from "../html-head";

/** A parsed page, as far as `headOf` looks at one. */
const page = (title: string, metas: Record<string, string>[]) => ({
  title,
  querySelectorAll: (selector: string) => {
    expect(selector).toBe("head meta[name]");
    return metas.map((attributes) => ({ getAttribute: (name: string) => attributes[name] ?? null }));
  },
});

describe("headOf", () => {
  it("gives the title and the meta tags that have a name and a content, in order", () => {
    const head = headOf(page("Sample HTML File", [
      { name: "notecraft:id", content: "91dddc0ad7ae69c8d03c" },
      { name: "notecraft:dir", content: "rtl" },
      { name: "no-content" },
      { name: "  ", content: "no name" },
      { name: "empty", content: "" },
    ]));
    expect(head.title).toBe("Sample HTML File");
    expect(head.properties).toEqual([
      { name: "notecraft:id", value: "91dddc0ad7ae69c8d03c" },
      { name: "notecraft:dir", value: "rtl" },
      { name: "empty", value: "" },
    ]);
  });

  it("keeps two tags of one name apart and brings each value to one line", () => {
    const head = headOf(page(" Two\n lines ", [{ name: "author", content: "A\n  B" }, { name: "author", content: "C" }]));
    expect(head.title).toBe("Two lines");
    expect(head.properties.map((p) => p.value)).toEqual(["A B", "C"]);
  });

  it("has no title when the page has none or an empty one", () => {
    expect(headOf(page("", [])).title).toBeNull();
    expect(headOf(page("  \n ", [])).title).toBeNull();
  });
});

describe("shownValue", () => {
  it("writes a date the reader's way, and keeps the day it names", () => {
    expect(shownValue("2026-10-18", "en-US")).toEqual({ type: "date", text: "10/18/2026" });
    const moment = shownValue("2026-10-18T00:00:00Z", "en-US");
    expect(moment.type).toBe("datetime");
    expect(moment.text).toMatch(/^10\/1[78]\/26, \d{1,2}:\d{2}\s?[AP]M$/);
  });

  it("leaves everything else as written, a number and an impossible date too", () => {
    expect(shownValue("82")).toEqual({ type: "text", text: "82" });
    expect(shownValue("<b>rtl</b>")).toEqual({ type: "text", text: "<b>rtl</b>" });
    expect(shownValue("2026-99-99")).toEqual({ type: "text", text: "2026-99-99" });
  });
});
