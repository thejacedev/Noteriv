---
title: Daily Notes
order: 4
---

# Daily Notes

Daily notes give you a quick way to capture thoughts, tasks, and logs for the current day. Press a single shortcut to open today's note -- if it does not exist yet, Noteriv creates it for you automatically.

## Opening Today's Note

Press `Ctrl+D` (or `Cmd+D` on macOS) to open the daily note for the current date. If the file already exists, it opens in the editor. If it does not, Noteriv creates it and opens it: with your [daily note template](#a-template-for-daily-notes) if you set one, else with the date as its heading.

You can also trigger this action from the command palette (`Ctrl+Shift+P`, search for "Open Daily Note").

## Naming Convention

Daily notes follow the `YYYY-MM-DD.md` format:

```
2025-11-03.md
2025-11-04.md
2025-11-05.md
```

This format sorts chronologically in any file browser and avoids locale-dependent date ambiguities. The date used is always the local date on your machine at the moment you invoke the command.

## Storage Location

Daily notes are created in a folder named `Daily/` in the vault root, unless you choose another. Noteriv makes the folder the first time it needs it:

```
vault/
  Daily/
    2025-11-03.md
    2025-11-04.md
```

To choose another folder, open **Settings > General** and fill in **Folder for daily notes**, for example `Journal` or `Journal/Days`. Leave it empty to keep daily notes at the top of the vault. Up to 3.4.0 the folder was always `Daily`.

Daily notes you already have, in `Daily/` or anywhere else in the vault, are not moved when you change the folder. The [calendar](#calendar) finds a note named for a day in any folder, and `Ctrl+D` opens today's note from the folder now set: if today's note is in the old folder, move it, or `Ctrl+D` makes a second one.

## Calendar

The calendar is a panel on the right side of the window that shows a month of your vault. It stays open beside your notes while you work. Up to 3.2.1 the calendar was a dialog that closed after each pick.

Open it with the calendar button in the ribbon, or run **Toggle Calendar** from the command palette (`Ctrl+Shift+P`). The button or the command closes it again. Each vault remembers whether it was open, and shows it again when you switch back to that vault and at the next start. Up to 3.4.0 it was open or closed for every vault at once. See [Each Vault Opens the Way You Left It](../features/workspaces.md#each-vault-opens-the-way-you-left-it).

### What a Day Shows

- **A dot in the accent colour** on a day that has a daily note: a note named for that day, `YYYY-MM-DD.md`, in any folder.
- **A green dot** (the theme's green) on a day that something is due: a task with `@due(YYYY-MM-DD)`, or a note whose `due` property is that day.
- **Today** in the accent colour, and the selected day with an outline.
- **A shaded day** for the daily note that is open in the editor.

Days of the previous and next month fill the first and last rows, dimmed.

### Picking a Day

Click a day to select it. If the day has a daily note, the note opens. A middle click on a day, or on a note or task listed under it, opens it in a new tab, whatever **Open notes in** says (since 4.4.0). Under the month the panel lists what the day holds:

- **Notes** -- the notes whose name starts with the day, such as `2025-11-03.md` or `2025-11-03 Meeting.md`.
- **Due** -- the notes whose `due` property is the day and the tasks due that day. Click a task to open its note at the task's line. A finished task is crossed out.

A day without a daily note has a **Create the daily note** button. It makes `YYYY-MM-DD.md` in the folder for daily notes, the way `Ctrl+D` makes today's (with your template if you set one), and opens it. A click on such a day never makes a note by itself.

### Moving Between Months

The arrows beside the month name show the previous and the next month. **Today** goes back to this month and selects today.

### The First Day of the Week

The week starts on Sunday. To start it on another day, go to Settings > General and pick **Monday** or **Saturday** under **Week start** (since 4.9.0). The calendar changes at once.

**Automatic** goes by your system's language and shows in brackets which day that is: Monday for German, for example, and Saturday for Persian. It reads the language, not the region set for dates and numbers, so pick the day yourself if the two differ. If your system cannot say, it is Sunday.

### A Second Calendar

The calendar can show a second calendar beside the usual one, like Google Calendar's alternate calendars. Go to Settings > General and pick one under **Second calendar**: Persian (Solar Hijri), Hijri (Umm al-Qura or civil), Hebrew, Chinese, Korean or Indian (Saka). It is set to **None** by default and was added in 4.1.0.

With one picked:

- **Each day shows its date in the second calendar**, small and in the theme's green, under the day's number.
- **Under the month's name** are the months of the second calendar that the month spans, such as *Azar – Dey 1405*.
- **Under the selected day's date** is the whole date in the second calendar, such as *Azar 27, 1405 AP*. Hovering over a day shows it too.

Month names are written in English and numbers in Western digits. The dates come from your system's own calendars; if a system does not have the one picked, the panel shows the usual calendar only.

### Keeping Up to Date

The calendar reads the vault once when it opens. After that it reads again only the notes that change, whether you edit them in Noteriv or something else changes them on disk, such as a sync. When a folder is renamed, moved or deleted, it reads only the notes in that folder.

## A Template for Daily Notes

A new daily note can start with the text of a template. Write the template as a note, for example `Templates/Daily.md`:

```markdown
# {{date}} ({{weekday}})

## Tasks

- [ ]

## Notes

```

Then open **Settings > General** and set **Template for daily notes** to `Templates/Daily` (the `.md` may be left off). From then on every new daily note starts with that text, whether you make it with `Ctrl+D`, the ribbon button or the calendar. Daily notes that already exist are not changed.

In a daily note's template, `{{date}}`, `{{weekday}}`, `{{month}}` and `{{year}}` are the note's own day, also when you make the note for another day in the calendar. `{{title}}` is the note's name, its date. `{{time}}` is the time the note was made. Offsets count from the note's own day too: `[[{{date-1}}]]` links to the day before it and `[[{{date+1}}]]` to the day after (since 4.6.0). See [Templates](./templates.md) for the other variables.

### A Template for Each Day of the Week

Since 4.3.0 the template's name can hold the same variables, filled in with the note's own day. Set **Template for daily notes** to `Templates/{{weekday}}`, or `Templates/{{dddd}}` as in Obsidian, and make one note for each day:

```text
Templates/Monday.md
Templates/Tuesday.md
...
Templates/Sunday.md
```

A daily note for a Monday then starts with `Templates/Monday`. `{{date}}`, `{{month}}` and `{{year}}` work in the name too, for example `Templates/{{month}}` for one template a month. `{{dddd}}` must be written in small letters; other variables in braces are left as they are. When the template for that day does not exist, the status bar names the one it looked for.

If the template is not found, for example because it was renamed, the daily note starts with the date as its heading and the status bar says so. Without a template set, a new daily note starts with the date as its heading, as it did up to 3.4.0, when there was no template setting.

## Tasks and Due Dates

Daily notes work well as a home for tasks. Noteriv recognizes the standard checkbox syntax:

```markdown
- [ ] Review pull request
- [ ] Send status update @due(2025-11-03)
- [x] Deploy staging build
```

Tasks with `@due(YYYY-MM-DD)` annotations are picked up by the calendar: the day they are due gets a green dot, and selecting the day lists them. This gives you a forward-looking view of what is due without leaving your notes.

## Frontmatter

Like any Markdown file, daily notes can include YAML frontmatter:

```yaml
---
tags: [daily, work]
mood: productive
---
```

Frontmatter fields are indexed by the [Dataview](./dataview.md) engine, so you can query across daily notes:

```dataview
TABLE mood FROM "Daily" WHERE mood != "" SORT BY file.name DESC LIMIT 30
```

This returns a table of your last 30 daily notes that have a `mood` field.

## Searching Daily Notes

All daily notes are regular Markdown files, so they appear in Quick Open (`Ctrl+P`) and Vault Search (`Ctrl+Shift+F`) like any other file. Typing `2025-11` in Quick Open will show all daily notes from November 2025.

## Tips

- **Use daily notes as an inbox.** Capture everything quickly during the day, then move structured content to permanent notes later.
- **Link to project notes.** Add wiki-links like `[[project-alpha]]` in your daily note to create a trail of context. The backlinks panel on the project note will then show every daily note that mentioned it.
- **Review weekly.** Step through the months in the calendar to see which days had notes and which did not. Gaps can be informative.
- **Keep a consistent structure.** Using the same template for every daily note makes it easy to scan them later.
- **Tag daily notes.** Adding `#daily` in the body or frontmatter lets you query all daily notes via the tag pane or dataview without relying on the folder name.
