"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { middleClickOpens } from "@/lib/middle-click";
import {
  buildCalendarMonth,
  dayContents,
  formatDate,
  getWeekdayHeaders,
  isCalendarNote,
  noteKey,
  parseDate,
  readNoteDates,
  summarizeCalendar,
  withoutNotesUnder,
  type CalendarDay,
  type NoteDates,
} from "@/lib/calendar-utils";
import { secondDayNumber, secondLongDate, secondMonthSpan, type SecondCalendar } from "@/lib/second-calendar";

interface CalendarPanelProps {
  vaultPath: string;
  /** Whether file names ignore case here (Windows), for matching a changed file. */
  caseless: boolean;
  /** The note open in the editor; its day is marked when it is a daily note. */
  activeFile: string | null;
  /** Open a note, at a line when one is given; in a new tab on a middle click (issue 103). */
  onOpenFile: (filePath: string, line?: number, how?: { newTab?: boolean }) => void;
  onCreateDailyNote: (date: string) => void;
  onClose: () => void;
  /** A second calendar shown beside the Gregorian dates (issue 85), or "" for none. */
  secondCalendar?: SecondCalendar;
  /** The day weeks start on (issue 161), 0 for Sunday to 6 for Saturday. */
  weekStart?: number;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const EMPTY_MONTH_COUNTS = new Map<string, number>();
/** How many notes are read at once when the vault is read. */
const READ_BATCH = 16;

/** Read notes, a few at a time. Notes that cannot be read are left out. */
async function readNotes(files: { filePath: string }[], stopped: () => boolean = () => false): Promise<NoteDates[]> {
  const out: NoteDates[] = [];
  for (let i = 0; i < files.length && !stopped(); i += READ_BATCH) {
    const batch = files.slice(i, i + READ_BATCH);
    const texts = await Promise.all(batch.map((f) => window.electronAPI.readFile(f.filePath)));
    batch.forEach((f, n) => {
      const text = texts[n];
      if (text !== null) out.push(readNoteDates(f.filePath, text));
    });
  }
  return out;
}

/** A day written out, as in "Tuesday, December 15, 2026". */
function longDate(date: string): string {
  const d = parseDate(date);
  if (!d) return date;
  const weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.getDay()];
  return `${weekday}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

/**
 * A month of the vault beside the notes (issue 65): daily notes and due tasks
 * as dots, a click opens a day's daily note, and the day's notes and tasks
 * are listed below. The vault is read once; after that only the notes that
 * change are read again.
 */
export default function CalendarPanel({ vaultPath, caseless, activeFile, onOpenFile, onCreateDailyNote, onClose, secondCalendar = "", weekStart = 0 }: CalendarPanelProps) {
  const [today, setToday] = useState(() => formatDate(new Date()));
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState(() => new Date().getMonth());
  const [selectedDate, setSelectedDate] = useState(today);
  // Every note's dates, by noteKey. Null while the vault is being read.
  const [notes, setNotes] = useState<Map<string, NoteDates> | null>(null);

  // "Today" moves on at midnight, also for a panel left open.
  useEffect(() => {
    const check = () => setToday(formatDate(new Date()));
    const timer = window.setInterval(check, 60_000);
    window.addEventListener("focus", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, []);

  // Read the whole vault, once.
  useEffect(() => {
    if (!window.electronAPI) return;
    let cancelled = false;
    (async () => {
      const files = await window.electronAPI.listAllFiles(vaultPath);
      const read = await readNotes(files, () => cancelled);
      if (cancelled) return;
      setNotes(new Map(read.map((note) => [noteKey(note.filePath, caseless), note])));
    })();
    return () => {
      cancelled = true;
    };
  }, [vaultPath, caseless]);

  // Follow changes on disk without reading the vault again. A changed note is
  // read by itself. Any other path may be a folder: the notes that were under
  // it are dropped (it was renamed, moved or deleted) and the notes now under
  // it are read (it was created or moved here). For a file that is not a note,
  // both find nothing.
  useEffect(() => {
    if (!window.electronAPI?.onVaultChanged) return;
    const add = (read: NoteDates[]) => {
      if (read.length === 0) return;
      setNotes((current) => {
        if (!current) return current;
        const next = new Map(current);
        for (const note of read) {
          const key = noteKey(note.filePath, caseless);
          // Keep the path as it was first listed, which is how its tab is named.
          const known = current.get(key);
          next.set(key, known ? { ...note, filePath: known.filePath, dueTasks: note.dueTasks.map((task) => ({ ...task, filePath: known.filePath })) } : note);
        }
        return next;
      });
    };
    const folderChanged = (changedPath: string) => {
      setNotes((current) => (current ? withoutNotesUnder(current, noteKey(changedPath, caseless)) : current));
      void window.electronAPI.listAllFiles(changedPath).then((files) => readNotes(files)).then(add);
    };
    const unsubscribe = window.electronAPI.onVaultChanged((changedPath: string) => {
      if (!isCalendarNote(changedPath)) {
        folderChanged(changedPath);
        return;
      }
      void window.electronAPI.readFile(changedPath).then((text) => {
        if (text !== null) {
          add([readNoteDates(changedPath, text)]);
          return;
        }
        // Gone, or a folder whose name ends in .md.
        const key = noteKey(changedPath, caseless);
        setNotes((current) => {
          if (!current?.has(key)) return current;
          const next = new Map(current);
          next.delete(key);
          return next;
        });
        folderChanged(changedPath);
      });
    });
    return unsubscribe;
  }, [vaultPath, caseless]);

  const summary = useMemo(() => summarizeCalendar(notes?.values() ?? []), [notes]);
  const calendar = useMemo(
    () => buildCalendarMonth(year, month, summary.dailyNotes, summary.dueByDate, EMPTY_MONTH_COUNTS, weekStart),
    // Which day is today comes from `today` below, not from the grid, so it moves on at midnight.
    [year, month, summary, weekStart]
  );
  const day = useMemo(() => dayContents(notes?.values() ?? [], selectedDate), [notes, selectedDate]);
  const weekdays = useMemo(() => getWeekdayHeaders(weekStart), [weekStart]);
  const openDate = activeFile ? notes?.get(noteKey(activeFile, caseless))?.dailyDate ?? null : null;

  const showMonth = useCallback((y: number, m: number) => {
    const first = new Date(y, m, 1);
    setYear(first.getFullYear());
    setMonth(first.getMonth());
  }, []);

  const goToday = useCallback(() => {
    const now = new Date();
    showMonth(now.getFullYear(), now.getMonth());
    setSelectedDate(formatDate(now));
  }, [showMonth]);

  const pickDay = useCallback((d: CalendarDay, newTab = false) => {
    setSelectedDate(formatDate(d.date));
    if (d.dailyNotePath) onOpenFile(d.dailyNotePath, undefined, { newTab });
  }, [onOpenFile]);

  const dailyForSelected = summary.dailyNotes.get(selectedDate) ?? null;
  const secondMonths = useMemo(() => secondMonthSpan(year, month, secondCalendar), [year, month, secondCalendar]);
  const selectedDay = parseDate(selectedDate);
  const secondSelected = selectedDay ? secondLongDate(selectedDay, secondCalendar) : "";
  const nothingThatDay = day.named.length === 0 && day.dueNotes.length === 0 && day.tasks.length === 0;

  return (
    <div className="bl-panel cal-panel">
      <div className="bl-header">
        <span className="bl-title">Calendar</span>
        <div className="bl-header-right">
          <button onClick={onClose} className="bl-close" title="Close">
            <svg width="12" height="12" viewBox="0 0 12 12">
              <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>

      <div className="cal-body">
        <div className="cal-nav">
          <button className="cal-nav-btn" title="Previous month" aria-label="Previous month" onClick={() => showMonth(year, month - 1)}>
            <svg width="12" height="12" viewBox="0 0 12 12"><path d="M7.5 2.5L4 6l3.5 3.5" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <span className="cal-month">{MONTHS[month]} {year}</span>
          <button className="cal-nav-btn" title="Next month" aria-label="Next month" onClick={() => showMonth(year, month + 1)}>
            <svg width="12" height="12" viewBox="0 0 12 12"><path d="M4.5 2.5L8 6l-3.5 3.5" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <button className="cal-today-btn" onClick={goToday}>Today</button>
        </div>
        {secondMonths && <div className="cal-month-second">{secondMonths}</div>}

        <div className={`cal-grid${secondMonths ? " cal-grid-second" : ""}`} role="grid" aria-label={`${MONTHS[month]} ${year}`}>
          {weekdays.map((w) => (
            <div key={w} className="cal-weekday">{w.slice(0, 2)}</div>
          ))}
          {calendar.days.map((d) => {
            const date = formatDate(d.date);
            const classes = [
              "cal-day",
              d.isCurrentMonth ? "" : "cal-day-out",
              date === today ? "cal-day-today" : "",
              date === selectedDate ? "cal-day-selected" : "",
              date === openDate ? "cal-day-open" : "",
            ].filter(Boolean).join(" ");
            const second = secondLongDate(d.date, secondCalendar);
            const about = [
              longDate(date) + (second ? ` (${second})` : ""),
              d.hasDailyNote ? "daily note" : "",
              d.taskCount > 0 ? `${d.taskCount} due` : "",
            ].filter(Boolean).join(", ");
            return (
              <button key={date} className={classes} title={about} aria-label={about} onClick={() => pickDay(d)} {...middleClickOpens(() => pickDay(d, true))}>
                <span className="cal-day-number">{d.dayOfMonth}</span>
                {secondCalendar && <span className="cal-day-second">{secondDayNumber(d.date, secondCalendar)}</span>}
                <span className="cal-dots">
                  {d.hasDailyNote && <span className="cal-dot cal-dot-note" />}
                  {d.taskCount > 0 && <span className="cal-dot cal-dot-due" />}
                </span>
              </button>
            );
          })}
        </div>

        <div className="cal-legend">
          <span><span className="cal-dot cal-dot-note" /> Daily note</span>
          <span><span className="cal-dot cal-dot-due" /> Something due</span>
        </div>

        <div className="cal-details">
          <div className="cal-details-date">
            {longDate(selectedDate)}
            {secondSelected && <div className="cal-details-second">{secondSelected}</div>}
          </div>
          {notes === null ? (
            <div className="cal-quiet">Reading the vault…</div>
          ) : (
            <>
              {day.named.length > 0 && (
                <div className="cal-section">
                  <div className="cal-section-title">Notes</div>
                  {day.named.map((n) => (
                    <button key={n.filePath} className="cal-item" title={n.filePath} onClick={() => onOpenFile(n.filePath)} {...middleClickOpens(() => onOpenFile(n.filePath, undefined, { newTab: true }))}>
                      {n.name}
                    </button>
                  ))}
                </div>
              )}
              {(day.dueNotes.length > 0 || day.tasks.length > 0) && (
                <div className="cal-section">
                  <div className="cal-section-title">Due</div>
                  {day.dueNotes.map((n) => (
                    <button key={n.filePath} className="cal-item" title={n.filePath} onClick={() => onOpenFile(n.filePath)} {...middleClickOpens(() => onOpenFile(n.filePath, undefined, { newTab: true }))}>
                      {n.name}
                    </button>
                  ))}
                  {day.tasks.map((t) => (
                    <button
                      key={`${t.filePath}:${t.line}`}
                      className={`cal-item cal-task${t.completed ? " cal-task-done" : ""}`}
                      title={`${t.filePath}, line ${t.line}`}
                      onClick={() => onOpenFile(t.filePath, t.line)}
                      {...middleClickOpens(() => onOpenFile(t.filePath, t.line, { newTab: true }))}
                    >
                      <span className="cal-task-box">{t.completed ? "✓" : "○"}</span>
                      <span className="cal-task-text">{t.text || "(no text)"}</span>
                    </button>
                  ))}
                </div>
              )}
              {nothingThatDay && <div className="cal-quiet">Nothing on this day.</div>}
              {!dailyForSelected && (
                <button className="cal-create" onClick={() => onCreateDailyNote(selectedDate)}>
                  Create the daily note
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
