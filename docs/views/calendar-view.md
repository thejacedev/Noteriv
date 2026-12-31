---
title: Calendar
order: 4
---

# Calendar

The calendar shows a month of your vault: which days have a daily note and on which days something is due. In the desktop app it is a panel on the right side of the window, beside your notes (since 3.3.0; up to 3.2.1 it was a dialog that closed after each pick).

This page is an overview. [Daily Notes: Calendar](../features/daily-notes.md#calendar) describes every part of the panel.

## Opening the Calendar

- **Ribbon**: click the calendar button on the left edge of the window. It is lit while the panel is open, and a second click closes it.
- **Command palette** (`Ctrl+Shift+P`): run **Toggle Calendar**.

Each vault remembers whether the panel was open, and shows it again when you switch back to that vault and at the next start. Up to 3.4.0 it was open or closed for every vault at once. A saved layout remembers it too. See [Each Vault Opens the Way You Left It](../features/workspaces.md#each-vault-opens-the-way-you-left-it).

## What the Calendar Reads

The calendar reads every note in the vault, except those in hidden folders such as `.git`:

- **Daily notes**: a note named for a day, `YYYY-MM-DD.md`, in any folder. Its day gets a dot in the accent colour.
- **Tasks with a due date**: a task line with `@due(YYYY-MM-DD)` anywhere in it. Finished tasks count too and are shown crossed out.
- **Notes with a due date**: a note whose `due` property is a day.

```markdown
---
due: 2026-03-28
---

- [ ] Submit report @due(2026-03-25)
- [x] Review PR @due(2026-03-20)
```

A day that something is due on gets a green dot.

## Clicking a Day

Clicking a day opens its daily note if there is one, and lists under the month the notes named for that day, the notes due that day and the tasks due that day. Click a task to open its note at the task's line. A day without a daily note has a **Create the daily note** button, which makes `Daily/YYYY-MM-DD.md`.

## Interaction with Board View

The cards of a [board](./board-view.md) are task lines, so a card with `@due(YYYY-MM-DD)` is shown on the calendar like any other task.

## Mobile Calendar

On the mobile app, the calendar is a screen of its own, reached from the navigation. Tapping a day opens or creates that day's daily note. See [Mobile Features](../mobile/features.md#calendar-view).

## Limitations

- Only the `YYYY-MM-DD` form is read. Other forms, such as `03/20/2026` or `@due(friday)`, are not shown.
- A daily note is found by its name alone. A daily note named another way, such as `March 20 2026.md`, gets no dot.
- The week starts on Sunday, Monday or Saturday, as set under **Week start** in Settings > General (since 4.9.0). See [The First Day of the Week](../features/daily-notes.md#the-first-day-of-the-week). In the mobile app it always starts on Sunday.
- There are no recurring tasks and no times of day.
