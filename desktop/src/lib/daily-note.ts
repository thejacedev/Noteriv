/**
 * Where a daily note goes and what a new one starts with (issues 71, 72).
 * A daily note is named by its date, 2026-12-17.md; the calendar finds it
 * by that name wherever it is in the vault.
 */
import { insideVault } from "@/lib/file-list";
import { childPath } from "@/lib/file-path";
import { fillTemplate, getTemplateVariables } from "@/lib/template-utils";

/** The folder daily notes go in: the folder the settings name, or the top of the vault. */
export function dailyNoteFolder(vaultPath: string, folder: string): string {
  const own = insideVault(folder);
  // One step at a time, so a Windows vault gets its own separator throughout.
  return own ? own.split("/").reduce(childPath, vaultPath) : vaultPath;
}

/** The day `dateStr` (YYYY-MM-DD) at the time of day of `now`. */
export function momentOnDay(dateStr: string, now: Date): Date {
  const [year, month, day] = dateStr.split("-").map(Number);
  if (!year || !month || !day) return now;
  return new Date(year, month - 1, day, now.getHours(), now.getMinutes(), now.getSeconds());
}

/**
 * What a new daily note for `dateStr` starts with: its template with the
 * variables filled in, or a heading with the date when there is none. In
 * the template, {{date}}, {{weekday}}, {{month}} and {{year}} are the
 * note's own day, also for a day picked in the calendar, and {{date+1}} is
 * the day after it; {{time}} is when the note was made.
 */
export function dailyNoteText(dateStr: string, template: string | null, now: Date = new Date()): string {
  if (template === null) return `# ${dateStr}\n\n`;
  return fillTemplate(template, dateStr, momentOnDay(dateStr, now));
}

/**
 * The daily note template for the day `dateStr`, as the setting names it
 * with its variables filled in (issue 99), so each day of the week can have
 * its own: Templates/{{dddd}} is Templates/Monday on a Monday. {{dddd}} is
 * the day's name, as in Obsidian's date formats, and so is {{weekday}};
 * {{date}}, {{month}} and {{year}} are as in the template's text. Anything
 * else in braces is left as it is.
 */
export function dailyTemplateName(setting: string, dateStr: string, now: Date = new Date()): string {
  if (!setting.includes("{{")) return setting;
  const day = momentOnDay(dateStr, now);
  const vars = getTemplateVariables(dateStr, day);
  const known: Record<string, string> = { date: vars.date, weekday: vars.weekday, month: vars.month, year: vars.year };
  return setting.replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (whole, name: string) => {
    // Only "dddd" in lower case: "DDDD" is the day of the year in those formats.
    if (name === "dddd") return vars.weekday;
    return known[name.toLowerCase()] ?? whole;
  });
}
