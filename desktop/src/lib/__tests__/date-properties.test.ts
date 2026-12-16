import { describe, expect, it } from "vitest";
import {
  propertyTime,
  takesDateProperties,
  withCreatedProperties,
  withModifiedProperty,
} from "../date-properties";
import { coerce, inferType, readProperties } from "../properties";

const at = new Date(2026, 11, 16, 9, 5, 42);
const later = new Date(2026, 11, 16, 9, 6, 1);

describe("propertyTime", () => {
  it("is local time to the minute, in the properties editor's date-and-time form", () => {
    expect(propertyTime(at)).toBe("2026-12-16T09:05");
    expect(inferType(propertyTime(at))).toBe("datetime");
    expect(coerce(propertyTime(at), "datetime")).toBe(propertyTime(at));
  });
});

describe("takesDateProperties", () => {
  it("is Markdown notes only, not boards or other files", () => {
    expect(takesDateProperties("/v/Note.md")).toBe(true);
    expect(takesDateProperties("/v/Note.MARKDOWN")).toBe(true);
    expect(takesDateProperties("/v/Plan.board.md")).toBe(false);
    expect(takesDateProperties("/v/notes.txt")).toBe(false);
    expect(takesDateProperties("/v/data.canvas")).toBe(false);
  });
});

describe("withCreatedProperties", () => {
  it("gives an empty note both properties", () => {
    expect(withCreatedProperties("", at)).toBe("---\ncreated: 2026-12-16T09:05\nmodified: 2026-12-16T09:05\n---\n");
  });

  it("puts them above a note's text", () => {
    expect(withCreatedProperties("# 2026-12-16\n\n", at)).toBe(
      "---\ncreated: 2026-12-16T09:05\nmodified: 2026-12-16T09:05\n---\n# 2026-12-16\n\n"
    );
  });

  it("keeps values a template already set, and the template's other properties", () => {
    const template = "---\ntags: [daily]\ncreated: 2026-01-01\n---\nBody\n";
    expect(withCreatedProperties(template, at)).toBe(
      "---\ntags: [daily]\ncreated: 2026-01-01\nmodified: 2026-12-16T09:05\n---\nBody\n"
    );
  });

  it("leaves a note whose properties cannot be read as it is", () => {
    const broken = "---\ntitle: [unclosed\n---\nBody\n";
    expect(withCreatedProperties(broken, at)).toBe(broken);
  });
});

describe("withModifiedProperty", () => {
  it("adds properties to a note that has none", () => {
    expect(withModifiedProperty("Text\n", at)).toBe("---\nmodified: 2026-12-16T09:05\n---\nText\n");
  });

  it("changes only the modified line of a note written by hand", () => {
    const note = [
      "---",
      "title: \"Database: classification\"",
      "# written by hand",
      "aliases:",
      "  - DB",
      "  - Databases",
      "created: 2026-12-02T06:35",
      "modified: 2026-12-15T22:10",
      "rating: 4",
      "---",
      "# Heading",
      "",
      "Body.",
      "",
    ].join("\n");
    const next = withModifiedProperty(note, at);
    const before = note.split("\n");
    const after = next.split("\n");
    expect(after).toHaveLength(before.length);
    const changed = after.map((line, i) => (line === before[i] ? null : i)).filter((i) => i !== null);
    expect(changed).toEqual([7]);
    expect(after[7]).toBe("modified: 2026-12-16T09:05");
  });

  it("keeps Windows line endings", () => {
    const note = "---\r\ntitle: A\r\nmodified: 2026-12-15T22:10\r\n---\r\nBody\r\n";
    expect(withModifiedProperty(note, at)).toBe("---\r\ntitle: A\r\nmodified: 2026-12-16T09:05\r\n---\r\nBody\r\n");
  });

  it("does nothing when the note already says that minute", () => {
    const once = withModifiedProperty("Text\n", at);
    expect(withModifiedProperty(once, later)).not.toBe(once);
    expect(withModifiedProperty(once, new Date(2026, 11, 16, 9, 5, 59))).toBe(once);
  });

  it("replaces a value written in another form", () => {
    const note = "---\nmodified: 2026-12-15 22:10:00\n---\n";
    expect(readProperties(withModifiedProperty(note, at))).toEqual([{ key: "modified", value: "2026-12-16T09:05" }]);
  });

  it("never rewrites properties it cannot read", () => {
    const broken = "---\ntitle: [unclosed\nmodified: 2026-12-15T22:10\n---\nBody\n";
    expect(withModifiedProperty(broken, at)).toBe(broken);
  });

  it("leaves a block that is not a set of properties as it is", () => {
    // Plain text between two rules, a YAML list, a bare number, and a key
    // given twice: none of them is a set of named values.
    for (const text of [
      "---\nSome text here\n---\nBody\n",
      "---\n- a\n- b\n---\nBody\n",
      "---\n42\n---\nBody\n",
      "---\na: 1\na: 2\n---\n",
    ]) {
      expect(withModifiedProperty(text, at)).toBe(text);
      expect(withCreatedProperties(text, at)).toBe(text);
    }
  });

  it("fills an empty block and keeps a comment in it", () => {
    expect(withModifiedProperty("---\n---\nBody\n", at)).toBe("---\nmodified: 2026-12-16T09:05\n---\nBody\n");
    // The YAML writer puts a blank line after a comment that opens the
    // block, as it does for any edit in the properties editor.
    expect(withModifiedProperty("---\n# kept\n---\nBody\n", at)).toBe("---\n# kept\n\nmodified: 2026-12-16T09:05\n---\nBody\n");
  });

  it("puts a new block above a first line of --- that is not closed, and keeps that text", () => {
    expect(withModifiedProperty("---\ntitle: x\nBody\n", at)).toBe(
      "---\nmodified: 2026-12-16T09:05\n---\n---\ntitle: x\nBody\n"
    );
  });

  it("does not take Modified for modified", () => {
    expect(readProperties(withModifiedProperty("---\nModified: 2020-01-01\n---\n", at))).toEqual([
      { key: "Modified", value: "2020-01-01" },
      { key: "modified", value: "2026-12-16T09:05" },
    ]);
  });
});
