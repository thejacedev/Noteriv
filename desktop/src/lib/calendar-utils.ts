/**
 * Calendar utilities for date-based note navigation and task aggregation.
 */

export interface CalendarDay {
  date: Date;
  dayOfMonth: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  hasDailyNote: boolean;
  dailyNotePath: string | null;
  taskCount: number;
  noteCount: number;
}

export interface CalendarMonth {
  year: number;
  month: number; // 0-indexed
  days: CalendarDay[];
}

export interface TaskItem {
  text: string;
  completed: boolean;
  dueDate: string | null;
  filePath: string;
  line: number;
}

/** Format a date as YYYY-MM-DD */
export function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Parse a date string YYYY-MM-DD */
export function parseDate(str: string): Date | null {
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return new Date(parseInt(match[1]), parseInt(match[2]) - 1, parseInt(match[3]));
}

/** Check if two dates are the same day */
function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/**
 * Generate a month grid (includes trailing/leading days to fill weeks).
 * `weekStart` is the day its rows start on, 0 for Sunday to 6 for Saturday.
 */
export function generateMonthGrid(year: number, month: number, weekStart: number = 0): Date[] {
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  // How far into its week the month's first day is.
  const startDow = (firstDay.getDay() - weekStart + 7) % 7;

  const days: Date[] = [];

  // Leading days from previous month
  for (let i = startDow - 1; i >= 0; i--) {
    days.push(new Date(year, month, -i));
  }

  // Current month days
  for (let d = 1; d <= lastDay.getDate(); d++) {
    days.push(new Date(year, month, d));
  }

  // Trailing days to fill 6 rows
  while (days.length < 42) {
    const last = days[days.length - 1];
    days.push(new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1));
  }

  return days;
}

/** Extract tasks with due dates from markdown content */
export function extractTasks(content: string, filePath: string): TaskItem[] {
  const tasks: TaskItem[] = [];
  const lines = content.split("\n");

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.match(/^(\s*)-\s*\[([ xX])\]\s*(.*)/);
    if (!match) continue;

    const completed = match[2].toLowerCase() === "x";
    const text = match[3];

    // Check for @due(YYYY-MM-DD)
    const dueMatch = text.match(/@due\((\d{4}-\d{2}-\d{2})\)/);
    const dueDate = dueMatch ? dueMatch[1] : null;

    tasks.push({ text: text.replace(/@due\([^)]+\)/, "").trim(), completed, dueDate, filePath, line: i + 1 });
  }

  return tasks;
}

/** Extract due date from frontmatter */
export function extractFrontmatterDue(content: string): string | null {
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
  if (!fmMatch) return null;
  const dueMatch = fmMatch[1].match(/^due:\s*["']?(\d{4}-\d{2}-\d{2})["']?/m);
  return dueMatch ? dueMatch[1] : null;
}

/** Build calendar data for a month, given vault file info */
export function buildCalendarMonth(
  year: number,
  month: number,
  dailyNotes: Map<string, string>, // dateStr -> filePath
  tasksByDate: Map<string, number>, // dateStr -> count
  notesByDate: Map<string, number>, // dateStr -> count
  weekStart: number = 0
): CalendarMonth {
  const today = new Date();
  const grid = generateMonthGrid(year, month, weekStart);

  const days: CalendarDay[] = grid.map((date) => {
    const dateStr = formatDate(date);
    return {
      date,
      dayOfMonth: date.getDate(),
      isCurrentMonth: date.getMonth() === month,
      isToday: isSameDay(date, today),
      hasDailyNote: dailyNotes.has(dateStr),
      dailyNotePath: dailyNotes.get(dateStr) || null,
      taskCount: tasksByDate.get(dateStr) || 0,
      noteCount: notesByDate.get(dateStr) || 0,
    };
  });

  return { year, month, days };
}

/** Get weekday headers, from the day weeks start on (0 for Sunday to 6 for Saturday). */
export function getWeekdayHeaders(weekStart: number = 0): string[] {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return [...days.slice(weekStart), ...days.slice(0, weekStart)];
}

/** What one note puts on the calendar. */
export interface NoteDates {
  filePath: string;
  /** The note's name without its extension. */
  name: string;
  /** The day the note is the daily note of: its name is that day, YYYY-MM-DD. */
  dailyDate: string | null;
  /** The day its name starts with, as in "2026-12-15 Meeting". */
  nameDate: string | null;
  /** The day of its own `due` property. */
  dueDate: string | null;
  /** Its tasks that have a @due(YYYY-MM-DD). */
  dueTasks: TaskItem[];
}

const NOTE_EXTENSION = /\.(md|markdown)$/i;

/** Whether a path is a note the calendar reads. */
export function isCalendarNote(filePath: string): boolean {
  return NOTE_EXTENSION.test(filePath);
}

/**
 * A path the same file always gives, whichever way its slashes lean (and,
 * where names ignore case, whatever its case), so a changed file is found again.
 */
export function noteKey(filePath: string, caseless: boolean): string {
  const slashes = filePath.replace(/\\/g, "/");
  return caseless ? slashes.toLocaleLowerCase() : slashes;
}

/** Read the dates out of one note. */
export function readNoteDates(filePath: string, content: string): NoteDates {
  const fileName = filePath.split(/[\\/]/).pop() ?? filePath;
  const name = fileName.replace(NOTE_EXTENSION, "");
  const daily = name.match(/^(\d{4}-\d{2}-\d{2})$/);
  const named = name.match(/^(\d{4}-\d{2}-\d{2})/);
  // Notes may have Windows line endings on disk.
  const text = content.replace(/\r\n?/g, "\n");
  return {
    filePath,
    name,
    dailyDate: daily ? daily[1] : null,
    nameDate: named ? named[1] : null,
    dueDate: extractFrontmatterDue(text),
    dueTasks: extractTasks(text, filePath).filter((task) => task.dueDate !== null),
  };
}

/** The dots of the calendar: daily notes, and how many things are due on each day. */
export function summarizeCalendar(notes: Iterable<NoteDates>): {
  dailyNotes: Map<string, string>;
  dueByDate: Map<string, number>;
} {
  const dailyNotes = new Map<string, string>();
  const dueByDate = new Map<string, number>();
  const count = (date: string) => dueByDate.set(date, (dueByDate.get(date) ?? 0) + 1);
  // In path order, so the same vault always gives the same daily note for a day.
  const sorted = [...notes].sort((a, b) => (a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0));
  for (const note of sorted) {
    if (note.dailyDate && !dailyNotes.has(note.dailyDate)) dailyNotes.set(note.dailyDate, note.filePath);
    if (note.dueDate) count(note.dueDate);
    for (const task of note.dueTasks) if (task.dueDate) count(task.dueDate);
  }
  return { dailyNotes, dueByDate };
}

/** What a day holds: the notes named for it, the notes due on it, and the tasks due on it. */
export function dayContents(
  notes: Iterable<NoteDates>,
  date: string
): { named: NoteDates[]; dueNotes: NoteDates[]; tasks: TaskItem[] } {
  const named: NoteDates[] = [];
  const dueNotes: NoteDates[] = [];
  const tasks: TaskItem[] = [];
  for (const note of notes) {
    if (note.nameDate === date) named.push(note);
    if (note.dueDate === date) dueNotes.push(note);
    for (const task of note.dueTasks) if (task.dueDate === date) tasks.push(task);
  }
  const byName = (a: NoteDates, b: NoteDates) => a.name.localeCompare(b.name);
  named.sort(byName);
  dueNotes.sort(byName);
  tasks.sort((a, b) => a.filePath.localeCompare(b.filePath) || a.line - b.line);
  return { named, dueNotes, tasks };
}

/** The notes without those inside a folder, given by its noteKey. The same map when there are none. */
export function withoutNotesUnder<T>(notes: Map<string, T>, folderKey: string): Map<string, T> {
  const prefix = folderKey.endsWith("/") ? folderKey : `${folderKey}/`;
  let next: Map<string, T> | null = null;
  for (const key of notes.keys()) {
    if (key.startsWith(prefix)) {
      next ??= new Map(notes);
      next.delete(key);
    }
  }
  return next ?? notes;
}
