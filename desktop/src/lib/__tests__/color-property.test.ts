import { describe, expect, it } from "vitest";
import { deleteProperty, readProperties, setProperty } from "../properties";
import { noteColorIn } from "../note-color";

const note = (yaml: string) => `---\n${yaml}\n---\nBody\n`;
const color = (content: string) => readProperties(content).find((p) => p.key === "color")?.value;

describe("the color property in the properties editor", () => {
  it("shows a color that is written without quotes", () => {
    expect(color(note("title: A\ncolor: #459D39\ntags: [a]"))).toBe("#459D39");
    expect(color(note("color: #459d39 # green"))).toBe("#459d39");
    expect(color(note('color: "#e06c75"'))).toBe("#e06c75");
  });

  it("is empty when there is no color", () => {
    expect(color(note("color:"))).toBe(null);
    expect(color(note("color: # to do"))).toBe(null);
    expect(color(note("accent: #459d39\ncolor:"))).toBe(null);
  });

  it("puts a new color in place of the old one, not beside it", () => {
    const changed = setProperty(note("title: A\ncolor: #459d39\ntags: [a]"), "color", "#ff0000");
    expect(changed).toBe(note('title: A\ncolor: "#ff0000"\ntags: [a]'));
    expect(noteColorIn(changed, readProperties(changed))).toBe("#ff0000");
    expect(setProperty(note("color: #459d39"), "color", "#ff0000")).toBe(note('color: "#ff0000"'));
  });

  it("keeps a comment that is no color", () => {
    expect(setProperty(note("color: #459d39 # green"), "color", "#ff0000")).toBe(note('color: "#ff0000" # green'));
    expect(setProperty(note("color: # to do"), "color", "#ff0000")).toBe(note('color: "#ff0000" # to do'));
  });

  it("leaves the color alone when something else changes, and goes when it is deleted", () => {
    expect(setProperty(note("title: A\ncolor: #459d39"), "title", "B")).toBe(note("title: B\ncolor: #459d39"));
    expect(deleteProperty(note("title: A\ncolor: #459d39\ntags: [a]"), "color")).toBe(note("title: A\ntags: [a]"));
  });
});
