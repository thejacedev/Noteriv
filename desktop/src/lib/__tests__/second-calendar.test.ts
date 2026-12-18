import { describe, expect, it } from "vitest";
import {
  canShowCalendar,
  secondCalendarOf,
  secondDayNumber,
  secondLongDate,
  secondMonthSpan,
  SECOND_CALENDARS,
} from "../second-calendar";

// Anchors worked out by hand, not taken from the engine: Nowruz 1405 is
// 21 March 2026 (the equinox falls after noon in Tehran on the 20th), so
// 1404 has 365 days and ends on 29 Esfand; 1403 was a leap year and ended on
// 30 Esfand, 20 March 2025. 18 December 2026 is day 273 of 1405: six months
// of 31 days and two of 30 leave 27, so 27 Azar. Rosh Hashanah 5787 is
// 12 September 2026.
describe("second calendar", () => {
  it("gives Persian days", () => {
    expect(secondDayNumber(new Date(2026, 2, 21), "persian")).toBe("1");
    expect(secondDayNumber(new Date(2026, 2, 20), "persian")).toBe("29");
    expect(secondDayNumber(new Date(2025, 2, 20), "persian")).toBe("30");
    expect(secondDayNumber(new Date(2026, 11, 18), "persian")).toBe("27");
  });

  it("writes a Persian day out", () => {
    expect(secondLongDate(new Date(2026, 11, 18), "persian")).toBe("Azar 27, 1405 AP");
    expect(secondLongDate(new Date(2026, 2, 21), "persian")).toBe("Farvardin 1, 1405 AP");
  });

  it("names the months a Gregorian month spans", () => {
    expect(secondMonthSpan(2026, 11, "persian")).toBe("Azar – Dey 1405");
    // March 2026 crosses the Persian new year.
    expect(secondMonthSpan(2026, 2, "persian")).toBe("Esfand 1404 – Farvardin 1405");
    expect(secondMonthSpan(2026, 8, "hebrew")).toBe("Elul 5786 – Tishri 5787");
  });

  it("gives the Hebrew new year", () => {
    expect(secondDayNumber(new Date(2026, 8, 12), "hebrew")).toBe("1");
    expect(secondLongDate(new Date(2026, 8, 12), "hebrew")).toContain("Tishri 5787");
  });

  it("names the Gregorian year for the Chinese and Korean calendars", () => {
    expect(secondMonthSpan(2026, 11, "chinese")).toMatch(/2026$/);
    expect(secondMonthSpan(2026, 11, "dangi")).toMatch(/2026$/);
  });

  it("shows nothing for none", () => {
    expect(secondDayNumber(new Date(2026, 11, 18), "")).toBe("");
    expect(secondLongDate(new Date(2026, 11, 18), "")).toBe("");
    expect(secondMonthSpan(2026, 11, "")).toBe("");
    expect(canShowCalendar("")).toBe(false);
  });

  it("knows every calendar in the list", () => {
    for (const { id } of SECOND_CALENDARS) {
      if (!id) continue;
      expect(canShowCalendar(id), id).toBe(true);
      expect(secondDayNumber(new Date(2026, 11, 18), id), id).toMatch(/^\d{1,2}$/);
    }
  });

  it("reads a setting, and only a known calendar", () => {
    expect(secondCalendarOf("persian")).toBe("persian");
    expect(secondCalendarOf("gregory")).toBe("");
    expect(secondCalendarOf(undefined)).toBe("");
    expect(secondCalendarOf(42)).toBe("");
  });
});
