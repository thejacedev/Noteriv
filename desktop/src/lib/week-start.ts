/**
 * The day the calendar panel's weeks start on (issue 161).
 *
 * Days are numbered as JavaScript numbers them: 0 is Sunday, 6 is Saturday.
 */

export type WeekStart = "sunday" | "monday" | "saturday" | "auto";

const DAY_OF: Record<Exclude<WeekStart, "auto">, number> = { sunday: 0, monday: 1, saturday: 6 };

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A saved choice as one this app knows. Anything else is Sunday, which is what every week started on up to 4.8.0. */
export function weekStartOf(value: unknown): WeekStart {
  return value === "monday" || value === "saturday" || value === "auto" ? value : "sunday";
}

/** The language the app runs in, which is the system's. */
function appLanguage(): string {
  return typeof navigator === "undefined" ? "" : navigator.language;
}

/**
 * The day weeks start on where `language` is spoken: Monday for "de-DE",
 * Saturday for "fa-IR". Sunday when the web view does not know.
 */
export function languageWeekStart(language: string = appLanguage()): number {
  try {
    // A method in newer engines and a property in older ones; 1 is Monday and 7 is Sunday.
    const locale = new Intl.Locale(language) as Intl.Locale & {
      getWeekInfo?: () => { firstDay?: number };
      weekInfo?: { firstDay?: number };
    };
    const day = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay;
    return typeof day === "number" && day >= 1 && day <= 7 ? day % 7 : 0;
  } catch {
    return 0;
  }
}

/** The day a choice stands for. */
export function weekStartDay(choice: WeekStart, language?: string): number {
  return choice === "auto" ? languageWeekStart(language) : DAY_OF[choice];
}

/** The choices in Settings, in the order shown. "Automatic" says which day that is here. */
export function weekStartChoices(language?: string): { id: WeekStart; label: string }[] {
  return [
    { id: "auto", label: `Automatic (${DAY_NAMES[languageWeekStart(language)]})` },
    { id: "sunday", label: "Sunday" },
    { id: "monday", label: "Monday" },
    { id: "saturday", label: "Saturday" },
  ];
}
