import { describe, expect, it } from "vitest";
import { dailyNoteFolder, dailyNoteText } from "../daily-note";

describe("dailyNoteFolder", () => {
  it("is the folder the settings name, inside the vault", () => {
    expect(dailyNoteFolder("/v", "Journal/Days")).toBe("/v/Journal/Days");
    expect(dailyNoteFolder("/v", " /Journal/ ")).toBe("/v/Journal");
  });

  it("is the top of the vault when no folder is named", () => {
    expect(dailyNoteFolder("/v", "")).toBe("/v");
  });

  it("never leaves the vault", () => {
    expect(dailyNoteFolder("/v", "../outside")).toBe("/v");
  });

  it("uses the separator of a Windows vault throughout", () => {
    expect(dailyNoteFolder("C:\\Notes\\V", "Journal/Days")).toBe("C:\\Notes\\V\\Journal\\Days");
  });

  it("keeps the folder Daily by default", () => {
    expect(dailyNoteFolder("/v", "Daily")).toBe("/v/Daily");
  });
});

describe("dailyNoteText", () => {
  const now = new Date(2026, 11, 17, 9, 5, 0);

  it("is a heading with the date without a template, as before", () => {
    expect(dailyNoteText("2026-12-17", null, now)).toBe("# 2026-12-17\n\n");
  });

  it("fills the template in", () => {
    expect(dailyNoteText("2026-12-17", "# {{date}} ({{weekday}})\n\n## Tasks\n", now)).toBe("# 2026-12-17 (Thursday)\n\n## Tasks\n");
  });

  it("uses the note's own day for a day picked in the calendar, and the time it was made", () => {
    expect(dailyNoteText("2027-01-04", "{{date}} {{weekday}} {{month}} {{year}} {{time}} {{title}}", now)).toBe(
      "2027-01-04 Monday January 2027 09:05 2027-01-04"
    );
  });

  it("keeps an empty template empty", () => {
    expect(dailyNoteText("2026-12-17", "", now)).toBe("");
  });
});
