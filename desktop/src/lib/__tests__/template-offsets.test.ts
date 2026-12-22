import { describe, expect, it } from "vitest";
import { dailyNoteText } from "../daily-note";
import { fillTemplate } from "../template-utils";

// Wednesday 31 January 2024, 22:15:30.
const now = new Date(2024, 0, 31, 22, 15, 30);
const fill = (text: string) => fillTemplate(text, "My note", now);

describe("template variables", () => {
  it("fills in the plain variables as before", () => {
    expect(fill("{{date}} {{time}} {{title}} {{weekday}} {{month}} {{year}}")).toBe(
      "2024-01-31 22:15 My note Wednesday January 2024"
    );
    expect(fill("{{ DATE }}|{{ Title }}")).toBe("2024-01-31|My note");
    expect(fill("{{datetime}}")).toBe(now.toISOString());
  });

  it("moves a date by days and a time by hours when no unit is given (issue 123)", () => {
    expect(fill("{{date+1}} {{date-1}}")).toBe("2024-02-01 2024-01-30");
    expect(fill("{{time+1}} {{time-1}}")).toBe("23:15 21:15");
    expect(fill("{{date+1}}")).toBe(fill("{{date+1d}}"));
    expect(fill("{{time+1}}")).toBe(fill("{{time+1h}}"));
  });

  it("takes every unit, on both variables", () => {
    const stamp = "YYYY-MM-DD HH:mm:ss";
    for (const name of ["date", "time"]) {
      expect(fill(`{{${name}+30s:${stamp}}}`)).toBe("2024-01-31 22:16:00");
      expect(fill(`{{${name}+15m:${stamp}}}`)).toBe("2024-01-31 22:30:30");
      expect(fill(`{{${name}+2h:${stamp}}}`)).toBe("2024-02-01 00:15:30");
      expect(fill(`{{${name}-1d:${stamp}}}`)).toBe("2024-01-30 22:15:30");
      expect(fill(`{{${name}+1w:${stamp}}}`)).toBe("2024-02-07 22:15:30");
      expect(fill(`{{${name}+1M:${stamp}}}`)).toBe("2024-02-29 22:15:30");
      expect(fill(`{{${name}-1y:${stamp}}}`)).toBe("2023-01-31 22:15:30");
    }
    expect(fill("{{date+2h}}")).toBe("2024-02-01");
  });

  it("tells minutes from months", () => {
    expect(fill("{{date+1m}}")).toBe("2024-01-31");
    expect(fill("{{date+1M}}")).toBe("2024-02-29");
  });

  it("writes a date in the format after the colon", () => {
    expect(fill("{{date:dddd, MMMM D, YYYY}}")).toBe("Wednesday, January 31, 2024");
    expect(fill("{{date-1:dddd, MMMM D, YYYY}}")).toBe("Tuesday, January 30, 2024");
    expect(fill("{{time-2:HH:mm}} {{time+30m:HH:mm:ss}}")).toBe("20:15 22:45:30");
    expect(fill("{{date:[Week] WW}}")).toBe("Week 05");
    expect(fill("{{date:}}")).toBe("2024-01-31");
    expect(fill("{{ date + 1 d : YYYY }}")).toBe("2024");
  });

  it("leaves what it does not know as it is written", () => {
    for (const text of [
      "{{nope}}", "{{nope+1}}", "{{date+1D}}", "{{date+1q}}", "{{date+}}", "{{date+1.5}}", "{{title+1}}",
      "{{title:YYYY}}", "{{weekday+1}}", "{{date+999999999y}}", "{{date-3000y}}", "{{constructor}}", "{{time+1toString}}",
    ]) {
      expect(fill(text)).toBe(text);
    }
  });

  it("counts from the note's own day in a daily note", () => {
    expect(dailyNoteText("2027-03-01", "[[{{date-1}}]] [[{{date+1}}]] {{date+1:dddd}}", now)).toBe(
      "[[2027-02-28]] [[2027-03-02]] Tuesday"
    );
  });
});
