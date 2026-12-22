/**
 * Template engine for Noteriv.
 *
 * Templates are regular .md files stored in a `Templates/` folder within the vault.
 * Template variables (e.g. {{date}}, {{title}}) are replaced at insertion time.
 */

import { addDuration, formatDate, MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from "./bases/dates";
import { dateValue, durationValue, type DurationValue } from "./bases/values";

const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * Build a map of all built-in template variables for the current moment.
 */
export function getTemplateVariables(noteTitle: string, now: Date = new Date()): Record<string, string> {
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const min = String(now.getMinutes()).padStart(2, "0");

  return {
    date: `${yyyy}-${mm}-${dd}`,
    time: `${hh}:${min}`,
    title: noteTitle,
    datetime: now.toISOString(),
    weekday: DAYS[now.getDay()],
    month: MONTHS[now.getMonth()],
    year: yyyy,
  };
}

/** How far each unit moves the clock. Lower case m is minutes and upper case M months, as in date formats. */
const OFFSET_UNITS: Record<string, (n: number) => DurationValue> = {
  s: (n) => durationValue(0, 0, n * MS_PER_SECOND),
  m: (n) => durationValue(0, 0, n * MS_PER_MINUTE),
  h: (n) => durationValue(0, 0, n * MS_PER_HOUR),
  d: (n) => durationValue(0, n, 0),
  w: (n) => durationValue(0, n * 7, 0),
  M: (n) => durationValue(n, 0, 0),
  y: (n) => durationValue(n * 12, 0, 0),
};

const DATE_VARIABLES: Record<string, { unit: string; format: string }> = {
  date: { unit: "d", format: "YYYY-MM-DD" },
  time: { unit: "h", format: "HH:mm" },
};

const VARIABLE = /\{\{\s*(\w+)\s*(?:([+-])\s*(\d+)\s*([A-Za-z]+)?\s*)?(?::([^{}]*))?\}\}/g;

/**
 * A template with its `{{variables}}` filled in, for a note called `noteTitle`
 * made at `now`. Names can be written in either case and with spaces around
 * them.
 *
 * `{{date}}` and `{{time}}` can be moved and written in another way (issue
 * 123): `{{date+1}}` is tomorrow, `{{time-30m}}` half an hour ago, and
 * `{{date+1M:MMMM YYYY}}` next month, by its name. Without a unit a date
 * moves by days and a time by hours. Days, weeks, months and years are
 * counted on the calendar: a month after 31 January is the last of February.
 *
 * Anything that is none of this is left as it is written.
 */
export function fillTemplate(content: string, noteTitle: string, now: Date = new Date()): string {
  const variables = getTemplateVariables(noteTitle, now);
  return content.replace(
    VARIABLE,
    (whole, name: string, sign?: string, amount?: string, unit?: string, format?: string) => {
      const key = name.toLowerCase();
      if (!Object.hasOwn(variables, key)) return whole;
      if (sign === undefined && format === undefined) return variables[key];
      if (!Object.hasOwn(DATE_VARIABLES, key)) return whole;
      const defaults = DATE_VARIABLES[key];
      let when = now.getTime();
      if (sign !== undefined) {
        const step = unit ?? defaults.unit;
        if (!Object.hasOwn(OFFSET_UNITS, step)) return whole;
        when = addDuration(dateValue(when, true), OFFSET_UNITS[step](Number(amount)), sign === "-" ? -1 : 1).ms;
        const year = new Date(when).getFullYear();
        if (!(year >= 1 && year <= 9999)) return whole;
      }
      return formatDate(when, format?.trim() || defaults.format);
    }
  );
}

/**
 * List every `.md` file inside the vault's `Templates/` directory.
 * Returns an empty array when the directory does not exist.
 */
export async function listTemplates(
  vaultPath: string,
): Promise<{ name: string; path: string }[]> {
  if (!window.electronAPI) return [];

  const templatesDir = `${vaultPath}/Templates`;

  try {
    const entries = await window.electronAPI.readDir(templatesDir);
    return entries
      .filter((e) => !e.isDirectory && /\.(md|markdown)$/i.test(e.name))
      .map((e) => ({
        name: e.name.replace(/\.(md|markdown)$/i, ""),
        path: e.path,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/**
 * Read the raw content of a template file.
 */
export async function loadTemplate(templatePath: string): Promise<string> {
  if (!window.electronAPI) return "";
  const content = await window.electronAPI.readFile(templatePath);
  return content ?? "";
}
