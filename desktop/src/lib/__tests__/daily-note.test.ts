import { describe, expect, it } from "vitest";
import { dailyNoteFolder, dailyNoteText, dailyTemplateName } from "../daily-note";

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

describe("dailyTemplateName (issue 99)", () => {
  // 2026-12-21 is a Monday; "now" is another day, to show the note's own day counts.
  const now = new Date(2026, 11, 19, 9, 30);

  it("fills in the note's own weekday, as {{dddd}} and as {{weekday}}", () => {
    expect(dailyTemplateName("Templates/{{dddd}}", "2026-12-21", now)).toBe("Templates/Monday");
    expect(dailyTemplateName("Templates/{{weekday}}", "2026-12-21", now)).toBe("Templates/Monday");
    expect(dailyTemplateName("Templates/{{ dddd }}", "2026-12-20", now)).toBe("Templates/Sunday");
  });

  it("fills in the other day variables", () => {
    expect(dailyTemplateName("T/{{year}}/{{month}}/{{DATE}}", "2026-12-21", now)).toBe("T/2026/December/2026-12-21");
  });

  it("leaves a name without variables, and unknown ones, as they are", () => {
    expect(dailyTemplateName("Templates/Daily", "2026-12-21", now)).toBe("Templates/Daily");
    expect(dailyTemplateName("Templates/{{DDDD}}", "2026-12-21", now)).toBe("Templates/{{DDDD}}");
    expect(dailyTemplateName("Templates/{{time}}", "2026-12-21", now)).toBe("Templates/{{time}}");
    expect(dailyTemplateName("", "2026-12-21", now)).toBe("");
  });
});
