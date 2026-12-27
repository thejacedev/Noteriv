import { describe, expect, it } from "vitest";
import { buildCalendarMonth, formatDate, generateMonthGrid, getWeekdayHeaders } from "../calendar-utils";
import { mergeSettings } from "../settings";
import { languageWeekStart, weekStartChoices, weekStartDay, weekStartOf } from "../week-start";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

describe("the month grid", () => {
  it("starts every row on the day picked, in every month of four years", () => {
    for (let start = 0; start < 7; start++) {
      const headers = getWeekdayHeaders(start);
      expect(headers).toHaveLength(7);
      for (let m = 0; m < 48; m++) {
        const year = 2026 + Math.floor(m / 12);
        const month = m % 12;
        const grid = generateMonthGrid(year, month, start);
        expect(grid).toHaveLength(42);
        // Each day stands under its own name.
        grid.forEach((d, i) => expect(DAYS[d.getDay()]).toBe(headers[i % 7]));
        // One day after the other, and the first of the month in the first row.
        grid.forEach((d, i) => expect(formatDate(d)).toBe(formatDate(new Date(grid[0].getFullYear(), grid[0].getMonth(), grid[0].getDate() + i))));
        const first = grid.findIndex((d) => d.getDate() === 1 && d.getMonth() === month);
        expect(first).toBeGreaterThanOrEqual(0);
        expect(first).toBeLessThan(7);
        expect(grid.filter((d) => d.getMonth() === month)).toHaveLength(new Date(year, month + 1, 0).getDate());
      }
    }
  });

  it("starts on Sunday when nothing is picked", () => {
    expect(getWeekdayHeaders()).toEqual(DAYS);
    expect(generateMonthGrid(2026, 11)[0].getDay()).toBe(0);
    const month = buildCalendarMonth(2026, 11, new Map(), new Map(), new Map(), 6);
    expect(formatDate(month.days[0].date)).toBe("2026-11-28");
  });
});

describe("the setting", () => {
  it("is Sunday unless a day it knows was picked", () => {
    expect(mergeSettings({}).weekStart).toBe("sunday");
    expect(mergeSettings({ weekStart: "saturday" }).weekStart).toBe("saturday");
    expect(weekStartOf("friday")).toBe("sunday");
    expect(weekStartOf(1)).toBe("sunday");
    expect(weekStartOf(undefined)).toBe("sunday");
    expect(["sunday", "monday", "saturday"].map((d) => weekStartDay(weekStartOf(d)))).toEqual([0, 1, 6]);
  });

  it("goes by the language when it is automatic", () => {
    expect(languageWeekStart("en-US")).toBe(0);
    expect(languageWeekStart("de-DE")).toBe(1);
    expect(languageWeekStart("de")).toBe(1);
    expect(languageWeekStart("fa-IR")).toBe(6);
    expect(weekStartDay("auto", "fa")).toBe(6);
    expect(weekStartChoices("en-GB")[0]).toEqual({ id: "auto", label: "Automatic (Monday)" });
  });

  it("falls back to Sunday for a language nobody knows", () => {
    expect(languageWeekStart("")).toBe(0);
    expect(languageWeekStart("not a language")).toBe(0);
  });
});
