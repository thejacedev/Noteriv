import { describe, expect, it } from "vitest";
import {
  dateStampOf,
  modifiedPropertyOf,
  propertyTime,
  takesDateProperties,
  withCreatedProperties,
  withModifiedProperty,
} from "../date-properties";
import { coerce, inferType, readProperties } from "../properties";
import { mergeSettings } from "../settings";
import { settingsToStore } from "../vault-sync-settings";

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
    expect(withCreatedProperties("", at, "modified")).toBe("---\ncreated: 2026-12-16T09:05\nmodified: 2026-12-16T09:05\n---\n");
  });

  it("puts them above a note's text", () => {
    expect(withCreatedProperties("# 2026-12-16\n\n", at, "modified")).toBe(
      "---\ncreated: 2026-12-16T09:05\nmodified: 2026-12-16T09:05\n---\n# 2026-12-16\n\n"
    );
  });

  it("keeps values a template already set, and the template's other properties", () => {
    const template = "---\ntags: [daily]\ncreated: 2026-01-01\n---\nBody\n";
    expect(withCreatedProperties(template, at, "modified")).toBe(
      "---\ntags: [daily]\ncreated: 2026-01-01\nmodified: 2026-12-16T09:05\n---\nBody\n"
    );
  });

  it("leaves a note whose properties cannot be read as it is", () => {
    const broken = "---\ntitle: [unclosed\n---\nBody\n";
    expect(withCreatedProperties(broken, at, "modified")).toBe(broken);
  });
});

describe("withModifiedProperty", () => {
  it("adds properties to a note that has none", () => {
    expect(withModifiedProperty("Text\n", at, "modified")).toBe("---\nmodified: 2026-12-16T09:05\n---\nText\n");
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
    const next = withModifiedProperty(note, at, "modified");
    const before = note.split("\n");
    const after = next.split("\n");
    expect(after).toHaveLength(before.length);
    const changed = after.map((line, i) => (line === before[i] ? null : i)).filter((i) => i !== null);
    expect(changed).toEqual([7]);
    expect(after[7]).toBe("modified: 2026-12-16T09:05");
  });

  it("keeps Windows line endings", () => {
    const note = "---\r\ntitle: A\r\nmodified: 2026-12-15T22:10\r\n---\r\nBody\r\n";
    expect(withModifiedProperty(note, at, "modified")).toBe("---\r\ntitle: A\r\nmodified: 2026-12-16T09:05\r\n---\r\nBody\r\n");
  });

  it("does nothing when the note already says that minute", () => {
    const once = withModifiedProperty("Text\n", at, "modified");
    expect(withModifiedProperty(once, later, "modified")).not.toBe(once);
    expect(withModifiedProperty(once, new Date(2026, 11, 16, 9, 5, 59), "modified")).toBe(once);
  });

  it("replaces a value written in another form", () => {
    const note = "---\nmodified: 2026-12-15 22:10:00\n---\n";
    expect(readProperties(withModifiedProperty(note, at, "modified"))).toEqual([{ key: "modified", value: "2026-12-16T09:05" }]);
  });

  it("never rewrites properties it cannot read", () => {
    const broken = "---\ntitle: [unclosed\nmodified: 2026-12-15T22:10\n---\nBody\n";
    expect(withModifiedProperty(broken, at, "modified")).toBe(broken);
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
      expect(withModifiedProperty(text, at, "modified")).toBe(text);
      expect(withCreatedProperties(text, at, "modified")).toBe(text);
    }
  });

  it("fills an empty block and keeps a comment in it", () => {
    expect(withModifiedProperty("---\n---\nBody\n", at, "modified")).toBe("---\nmodified: 2026-12-16T09:05\n---\nBody\n");
    // The YAML writer puts a blank line after a comment that opens the
    // block, as it does for any edit in the properties editor.
    expect(withModifiedProperty("---\n# kept\n---\nBody\n", at, "modified")).toBe("---\n# kept\n\nmodified: 2026-12-16T09:05\n---\nBody\n");
  });

  it("puts a new block above a first line of --- that is not closed, and keeps that text", () => {
    expect(withModifiedProperty("---\ntitle: x\nBody\n", at, "modified")).toBe(
      "---\nmodified: 2026-12-16T09:05\n---\n---\ntitle: x\nBody\n"
    );
  });

  it("does not take Modified for modified", () => {
    expect(readProperties(withModifiedProperty("---\nModified: 2020-01-01\n---\n", at, "modified"))).toEqual([
      { key: "Modified", value: "2020-01-01" },
      { key: "modified", value: "2026-12-16T09:05" },
    ]);
  });
});

describe("the name of the date of the last change", () => {
  it("is updated in a new note", () => {
    expect(withCreatedProperties("", at, "updated")).toBe("---\ncreated: 2026-12-16T09:05\nupdated: 2026-12-16T09:05\n---\n");
    expect(withModifiedProperty("Text\n", at, "updated")).toBe("---\nupdated: 2026-12-16T09:05\n---\nText\n");
  });

  it("stays modified in a note that says modified, which never gets both", () => {
    const old = "---\ncreated: 2026-12-01T08:00\nmodified: 2026-12-02T08:00\n---\nBody\n";
    expect(withModifiedProperty(old, at, "updated")).toBe("---\ncreated: 2026-12-01T08:00\nmodified: 2026-12-16T09:05\n---\nBody\n");
    const template = "---\nmodified: 2026-01-01\n---\nBody\n";
    expect(withCreatedProperties(template, at, "updated")).toBe("---\nmodified: 2026-01-01\ncreated: 2026-12-16T09:05\n---\nBody\n");
  });

  it("sets updated and leaves modified alone in a note that has both", () => {
    const both = "---\nmodified: 2026-12-02T08:00\nupdated: 2026-12-03T08:00\n---\nBody\n";
    expect(withModifiedProperty(both, at, "updated")).toBe("---\nmodified: 2026-12-02T08:00\nupdated: 2026-12-16T09:05\n---\nBody\n");
    expect(withModifiedProperty(both, at, "modified")).toBe("---\nmodified: 2026-12-16T09:05\nupdated: 2026-12-03T08:00\n---\nBody\n");
  });

  it("never touches updated while the name is modified", () => {
    const kept = "---\nupdated: 2026-12-03\n---\nBody\n";
    expect(withModifiedProperty(kept, at, "modified")).toBe("---\nupdated: 2026-12-03\nmodified: 2026-12-16T09:05\n---\nBody\n");
  });

  it("does nothing when the note already says that minute, by either name", () => {
    for (const note of ["---\nupdated: 2026-12-16T09:05\n---\n", "---\nmodified: 2026-12-16T09:05\n---\n"]) {
      expect(withModifiedProperty(note, at, "updated")).toBe(note);
    }
  });
});

describe("the setting", () => {
  it("is updated, but modified for someone who had the dates filled in before there was a choice", () => {
    expect(modifiedPropertyOf({})).toBe("updated");
    expect(modifiedPropertyOf({ dateProperties: false })).toBe("updated");
    expect(modifiedPropertyOf({ dateProperties: true })).toBe("modified");
    expect(modifiedPropertyOf({ dateProperties: true, modifiedProperty: "updated" })).toBe("updated");
    expect(modifiedPropertyOf({ dateProperties: false, modifiedProperty: "modified" })).toBe("modified");
    expect(modifiedPropertyOf({ dateProperties: true, modifiedProperty: "lastmod" })).toBe("modified");
  });

  it("is read from the saved settings, and kept when the dates are switched on later", () => {
    expect(mergeSettings({}).modifiedProperty).toBe("updated");
    expect(mergeSettings({ dateProperties: true }).modifiedProperty).toBe("modified");
    // What the settings window saves is the whole of what it was given.
    const fresh = mergeSettings({});
    const stored = settingsToStore({}, { ...fresh, dateProperties: true }, "v");
    expect(mergeSettings(stored).modifiedProperty).toBe("updated");
    expect(mergeSettings(stored).dateProperties).toBe(true);
  });

  it("dates nothing while it is off", () => {
    expect(dateStampOf({ dateProperties: false, modifiedProperty: "updated" })).toBeNull();
    expect(dateStampOf({ dateProperties: true, modifiedProperty: "updated" })).toBe("updated");
    expect(dateStampOf({ dateProperties: true, modifiedProperty: "modified" })).toBe("modified");
  });
});
