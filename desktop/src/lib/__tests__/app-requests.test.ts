import { describe, expect, it } from "vitest";
import { addText, fileNameFromTitle, freeNoteName, headingLine, linkWriteQuestion } from "../app-requests";
import { nameKey } from "../name-key";

describe("addText", () => {
  it("adds at the end on a line of its own", () => {
    expect(addText("One", "Two", "append")).toBe("One\nTwo");
    expect(addText("One\n", "Two", "append")).toBe("One\nTwo");
    expect(addText("", "Two", "append")).toBe("Two");
    expect(addText("One", "", "append")).toBe("One");
  });

  it("adds at the start, below a properties block", () => {
    expect(addText("One", "Zero", "prepend")).toBe("Zero\nOne");
    expect(addText("---\ntitle: A\n---\nOne", "Zero", "prepend")).toBe("---\ntitle: A\n---\nZero\nOne");
    expect(addText("---\ntitle: A\n---\n", "Zero", "prepend")).toBe("---\ntitle: A\n---\nZero");
    expect(addText("", "Zero", "prepend")).toBe("Zero");
  });
});

describe("fileNameFromTitle", () => {
  it("leaves out what a file name may not hold", () => {
    expect(fileNameFromTitle('What is a/b: "c"? [Part #1]', "Page")).toBe("What is a b c Part 1");
    expect(fileNameFromTitle("...hidden. ", "Page")).toBe("hidden");
    expect(fileNameFromTitle("Naïve 日本語 😀", "Page")).toBe("Naïve 日本語 😀");
    expect(fileNameFromTitle(" ?/. ", "Page")).toBe("Page");
  });

  it("cuts a long title without cutting an emoji in two", () => {
    expect(fileNameFromTitle("x".repeat(200), "Page")).toBe("x".repeat(100));
    // 200 bytes, so that the name still fits with a number and ".md" behind it.
    expect(fileNameFromTitle("😀".repeat(200), "Page")).toBe("😀".repeat(50));
  });
});

describe("freeNoteName", () => {
  it("keeps a free name and numbers a taken one", () => {
    const taken = new Set(["Plan.md", "Plan 2.md", "Folder/Idea.md"]);
    expect(freeNoteName("New.md", (n) => taken.has(n))).toBe("New.md");
    expect(freeNoteName("Plan.md", (n) => taken.has(n))).toBe("Plan 3.md");
    expect(freeNoteName("Folder/Idea.md", (n) => taken.has(n))).toBe("Folder/Idea 2.md");
  });

  it("knows a name with its accents written another way", () => {
    const onDisk = new Set(["Re\u0301sume\u0301.md"].map(nameKey));
    expect(freeNoteName("R\u00e9sum\u00e9.md", (n) => onDisk.has(nameKey(n)))).toBe("R\u00e9sum\u00e9 2.md");
    expect(freeNoteName("resume.md", (n) => onDisk.has(nameKey(n)))).toBe("resume.md");
  });
});

describe("headingLine", () => {
  const note = "# Title\n\ntext\n\n## Goals ##\n\n```\n# not this\n```\n";
  it("finds a heading whatever its level or capitals", () => {
    expect(headingLine(note, "goals")).toBe(5);
    expect(headingLine(note, "## Title")).toBe(1);
    expect(headingLine(note, "Missing")).toBeNull();
    expect(headingLine(note, "  ")).toBeNull();
  });
});

describe("linkWriteQuestion", () => {
  it("says what the link would do and shows the start of its text", () => {
    const q = linkWriteQuestion({ action: "new", fromLink: true, name: "Inbox.md", mode: "append", content: "x".repeat(400) });
    expect(q.title).toBe('A link wants to add text to the end of "Inbox.md"');
    expect(q.message).toContain("x".repeat(300) + "…");
    expect(linkWriteQuestion({ action: "new", fromLink: true, mode: "create" }).title).toBe("A link wants to create a new note");
    expect(linkWriteQuestion({ action: "unique", fromLink: true }).title).toBe(
      "A link wants to create a new note named by the time"
    );
    expect(linkWriteQuestion({ action: "daily", fromLink: true }).title).toBe("A link wants to open today's daily note");
  });
});
