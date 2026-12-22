import { describe, expect, it } from "vitest";
import { noteColor, noteColorIn, noteColorMap } from "../note-color";
import { titleKey } from "../note-titles";
import { readProperties } from "../properties";
import { parseProperties } from "../vault-index";

const ofNote = (yaml: string) => {
  const content = `---\n${yaml}\n---\nText\ncolor: #123456\n`;
  return noteColorIn(content, readProperties(content));
};

describe("noteColor", () => {
  it("is the hex colour in the property", () => {
    expect(ofNote('color: "#459d39"')).toBe("#459d39");
    expect(ofNote("color: '#ABC'")).toBe("#abc");
    expect(ofNote('color: "#459d3980"')).toBe("#459d3980");
  });

  it("is read without quotes too, where YAML sees a comment (issue 116)", () => {
    expect(ofNote("color: #459d39")).toBe("#459d39");
    expect(ofNote("title: x\ncolor:   #459D39   # green\ntags: [a]")).toBe("#459d39");
  });

  it("is nothing for anything that is not a hex colour", () => {
    for (const yaml of [
      "color: red", "color:", "color: 12", 'color: "#12"', "color: #12345", "color: # none", "colour: #459d39",
      'color: "#fff; background: url(https://a.b)"', "a:\n  color: #459d39", "# color: #459d39", "title: x",
    ]) {
      expect(ofNote(yaml)).toBeNull();
    }
    expect(noteColor(undefined, undefined)).toBeNull();
    expect(noteColor(["#fff"], null)).toBeNull();
  });
});

describe("noteColorMap", () => {
  it("finds a note by its path", () => {
    const note = (filePath: string, frontmatter: string | null) => ({ filePath, frontmatter, properties: parseProperties(frontmatter) });
    const colors = noteColorMap([
      note("C:\\Notes\\Green.md", "color: #459d39"),
      note("/home/me/Quoted.md", 'color: "#f00"'),
      note("/home/me/None.md", null),
      note("/home/me/Nested.md", "a:\n  color: #459d39"),
    ]);
    expect(colors.get(titleKey("C:/Notes/Green.md"))).toBe("#459d39");
    expect([...colors.values()]).toEqual(["#459d39", "#f00"]);
  });
});
