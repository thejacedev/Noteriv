import { describe, expect, it } from "vitest";
import { noteTitleMap, titleFromProperties, titleKey } from "../note-titles";

describe("titleFromProperties", () => {
  it("is a title that is text or a number, on one line", () => {
    expect(titleFromProperties({ title: "Database: classification / types" })).toBe("Database: classification / types");
    expect(titleFromProperties({ title: "  Two\nlines  " })).toBe("Two lines");
    expect(titleFromProperties({ title: 2026 })).toBe("2026");
  });

  it("is nothing for a missing, empty or odd title", () => {
    expect(titleFromProperties({})).toBeNull();
    expect(titleFromProperties({ title: "   " })).toBeNull();
    expect(titleFromProperties({ title: null })).toBeNull();
    expect(titleFromProperties({ title: ["a", "b"] })).toBeNull();
    expect(titleFromProperties({ title: { a: 1 } })).toBeNull();
    expect(titleFromProperties({ Title: "Capital T is another property" })).toBeNull();
  });
});

describe("noteTitleMap", () => {
  it("finds a note by its path whichever slashes it is written with", () => {
    const titles = noteTitleMap([
      { filePath: "C:\\Users\\me\\Notes\\202612152131.md", properties: { title: "Database classification" } },
      { filePath: "/home/me/Notes/plain.md", properties: { tags: ["x"] } },
    ]);
    expect(titles.get(titleKey("C:/Users/me/Notes/202612152131.md"))).toBe("Database classification");
    expect(titles.get(titleKey("C:\\Users\\me\\Notes\\202612152131.md"))).toBe("Database classification");
    expect(titles.has(titleKey("/home/me/Notes/plain.md"))).toBe(false);
  });
});
