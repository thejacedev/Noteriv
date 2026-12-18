/**
 * A second calendar beside the Gregorian one in the calendar panel (issue 85),
 * like Google Calendar's "Alternate calendars". The dates come from the
 * system's own Intl calendars; an engine without the chosen calendar falls
 * back to Gregorian, and then nothing extra is shown.
 */

export type SecondCalendar =
  | ""
  | "persian"
  | "islamic-umalqura"
  | "islamic-civil"
  | "hebrew"
  | "chinese"
  | "dangi"
  | "indian";

/** The choices in Settings, in the order shown. */
export const SECOND_CALENDARS: { id: SecondCalendar; label: string }[] = [
  { id: "", label: "None" },
  { id: "persian", label: "Persian (Solar Hijri)" },
  { id: "islamic-umalqura", label: "Hijri (Umm al-Qura)" },
  { id: "islamic-civil", label: "Hijri (civil)" },
  { id: "hebrew", label: "Hebrew" },
  { id: "chinese", label: "Chinese" },
  { id: "dangi", label: "Korean" },
  { id: "indian", label: "Indian (Saka)" },
];

/** A setting's value as a calendar this app knows, or "" for none. */
export function secondCalendarOf(value: unknown): SecondCalendar {
  return SECOND_CALENDARS.some((c) => c.id === value) ? (value as SecondCalendar) : "";
}

const formatters = new Map<string, Intl.DateTimeFormat | null>();

/** A formatter for the calendar, or null when the engine does not have it. */
function formatter(calendar: SecondCalendar, kind: "day" | "month" | "long"): Intl.DateTimeFormat | null {
  if (!calendar) return null;
  const key = `${calendar}:${kind}`;
  if (formatters.has(key)) return formatters.get(key) ?? null;
  let made: Intl.DateTimeFormat | null = null;
  try {
    const options: Intl.DateTimeFormatOptions =
      kind === "day" ? { day: "numeric" }
      : kind === "month" ? { month: "long", year: "numeric" }
      : { day: "numeric", month: "long", year: "numeric" };
    const f = new Intl.DateTimeFormat(`en-u-ca-${calendar}`, options);
    made = f.resolvedOptions().calendar === calendar ? f : null;
  } catch {
    made = null;
  }
  formatters.set(key, made);
  return made;
}

/** Whether this engine can show the calendar. */
export function canShowCalendar(calendar: SecondCalendar): boolean {
  return formatter(calendar, "day") !== null;
}

/** The day of the month in the second calendar, as in "27"; "" when none. */
export function secondDayNumber(date: Date, calendar: SecondCalendar): string {
  const f = formatter(calendar, "day");
  if (!f) return "";
  return f.formatToParts(date).find((p) => p.type === "day")?.value ?? "";
}

/** A day written out in the second calendar, as in "Azar 27, 1405 AP"; "" when none. */
export function secondLongDate(date: Date, calendar: SecondCalendar): string {
  return formatter(calendar, "long")?.format(date) ?? "";
}

/** Month and year in the second calendar, as in ["Azar", "1405"]. */
function monthAndYear(date: Date, f: Intl.DateTimeFormat): [string, string] {
  const parts = f.formatToParts(date);
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  // The Chinese and Korean calendars name their year; the Gregorian year it
  // falls in is given as relatedYear.
  // (TypeScript's list of part types leaves relatedYear out.)
  const year = parts.find((p) => p.type === "year" || (p.type as string) === "relatedYear")?.value ?? "";
  return [month, year];
}

/**
 * The second calendar's months that a Gregorian month spans, as in
 * "Azar – Dey 1405" or "Esfand 1404 – Farvardin 1405"; "" when none.
 */
export function secondMonthSpan(year: number, month: number, calendar: SecondCalendar): string {
  const f = formatter(calendar, "month");
  if (!f) return "";
  const [firstMonth, firstYear] = monthAndYear(new Date(year, month, 1), f);
  const [lastMonth, lastYear] = monthAndYear(new Date(year, month + 1, 0), f);
  if (firstMonth === lastMonth && firstYear === lastYear) return `${firstMonth} ${firstYear}`;
  if (firstYear === lastYear) return `${firstMonth} – ${lastMonth} ${lastYear}`;
  return `${firstMonth} ${firstYear} – ${lastMonth} ${lastYear}`;
}
