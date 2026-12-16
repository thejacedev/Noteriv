import { describe, expect, it } from "vitest";
import {
  buildCalendarMonth,
  dayContents,
  isCalendarNote,
  noteKey,
  readNoteDates,
  summarizeCalendar,
  withoutNotesUnder,
} from "../calendar-utils";

describe("readNoteDates", () => {
  it("knows a daily note by its name", () => {
    const note = readNoteDates("/v/Daily/2026-12-15.md", "# 2026-12-15\n");
    expect(note.name).toBe("2026-12-15");
    expect(note.dailyDate).toBe("2026-12-15");
    expect(note.nameDate).toBe("2026-12-15");
  });

  it("puts a note whose name starts with a day on that day, without making it the daily note", () => {
    const note = readNoteDates("C:\\v\\Meetings\\2026-12-15 Planning.md", "");
    expect(note.name).toBe("2026-12-15 Planning");
    expect(note.dailyDate).toBeNull();
    expect(note.nameDate).toBe("2026-12-15");
  });

  it("reads due tasks and the due property, with Windows line endings too", () => {
    const content = "---\r\ndue: 2026-12-20\r\n---\r\n- [ ] Pay rent @due(2026-12-18)\r\n- [x] Done @due(2026-12-01)\r\n- [ ] No date\r\n";
    const note = readNoteDates("/v/Plan.md", content);
    expect(note.dueDate).toBe("2026-12-20");
    expect(note.dueTasks.map((t) => [t.text, t.dueDate, t.completed, t.line])).toEqual([
      ["Pay rent", "2026-12-18", false, 4],
      ["Done", "2026-12-01", true, 5],
    ]);
  });

  it("finds nothing in an ordinary note", () => {
    const note = readNoteDates("/v/Ideas.md", "Just text\n- [ ] a task\n");
    expect(note).toMatchObject({ dailyDate: null, nameDate: null, dueDate: null, dueTasks: [] });
  });
});

describe("summarizeCalendar and dayContents", () => {
  const notes = [
    readNoteDates("/v/Daily/2026-12-15.md", "- [ ] Call @due(2026-12-16)\n"),
    readNoteDates("/v/Archive/2026-12-15.md", ""),
    readNoteDates("/v/2026-12-15 Planning.md", ""),
    readNoteDates("/v/Plan.md", "---\ndue: 2026-12-16\n---\n- [ ] Write @due(2026-12-16)\n"),
  ];

  it("gives each day one daily note, the first by path, and counts what is due", () => {
    const { dailyNotes, dueByDate } = summarizeCalendar(notes);
    expect(dailyNotes.get("2026-12-15")).toBe("/v/Archive/2026-12-15.md");
    expect(dueByDate.get("2026-12-16")).toBe(3);
    expect(dueByDate.has("2026-12-15")).toBe(false);
  });

  it("lists what a day holds", () => {
    const day15 = dayContents(notes, "2026-12-15");
    expect(day15.named.map((n) => n.name)).toEqual(["2026-12-15", "2026-12-15", "2026-12-15 Planning"]);
    expect(day15.tasks).toEqual([]);
    const day16 = dayContents(notes, "2026-12-16");
    expect(day16.named).toEqual([]);
    expect(day16.dueNotes.map((n) => n.name)).toEqual(["Plan"]);
    expect(day16.tasks.map((t) => t.text)).toEqual(["Call", "Write"]);
  });

  it("feeds the month grid", () => {
    const { dailyNotes, dueByDate } = summarizeCalendar(notes);
    const month = buildCalendarMonth(2026, 11, dailyNotes, dueByDate, new Map());
    const day15 = month.days.find((d) => d.isCurrentMonth && d.dayOfMonth === 15)!;
    const day16 = month.days.find((d) => d.isCurrentMonth && d.dayOfMonth === 16)!;
    expect(day15.hasDailyNote).toBe(true);
    expect(day15.taskCount).toBe(0);
    expect(day16.hasDailyNote).toBe(false);
    expect(day16.taskCount).toBe(3);
  });
});

describe("paths", () => {
  it("reads only notes", () => {
    expect(isCalendarNote("/v/a.md")).toBe(true);
    expect(isCalendarNote("/v/a.MARKDOWN")).toBe(true);
    expect(isCalendarNote("/v/a.png")).toBe(false);
    expect(isCalendarNote("/v/Daily")).toBe(false);
  });

  it("finds a file again whichever way its slashes lean", () => {
    expect(noteKey("C:/v\\Daily\\2026-12-15.md", true)).toBe(noteKey("c:\\V\\daily/2026-12-15.md", true));
    expect(noteKey("/v/A.md", false)).not.toBe(noteKey("/v/a.md", false));
  });
});

describe("withoutNotesUnder", () => {
  const notes = new Map([
    ["/v/Daily/2026-12-15.md", 1],
    ["/v/Daily/Old/2026-01-01.md", 2],
    ["/v/Daily notes.md", 3],
    ["/v/Ideas.md", 4],
  ]);

  it("drops the notes inside a folder, at any depth, and nothing beside it", () => {
    expect([...withoutNotesUnder(notes, "/v/Daily").keys()]).toEqual(["/v/Daily notes.md", "/v/Ideas.md"]);
  });

  it("gives the same map back when nothing is inside, as for a file", () => {
    expect(withoutNotesUnder(notes, "/v/picture.png")).toBe(notes);
    expect(withoutNotesUnder(notes, "/v/Ideas.md")).toBe(notes);
  });
});
