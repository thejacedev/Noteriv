---
title: File Settings
order: 19
---

# File Settings

These settings decide where new notes go, where attachments are saved, which files are left out of search and suggestions, and what happens to a file you delete. They are all in Settings > General (`Ctrl+,`) in the desktop app. They were added after 2.4.13.

| Setting | Choices | Default |
|---|---|---|
| New notes go | At the top of the vault, Beside the open note, In a folder I choose | At the top of the vault |
| Folder for new notes | A folder inside the vault | Empty |
| Folder for daily notes | A folder inside the vault, or empty for the top of the vault | `Daily` |
| Template for daily notes | A note inside the vault | Empty |
| Attachment folder | A folder inside the vault | `attachments` |
| Deleted files | Move to Noteriv's trash, Move to the system trash | Move to Noteriv's trash |
| Excluded files | One pattern per line | Empty |

The same section has **Reveal the open note** and **Show titles in the file list**, described in [File List](./file-list.md), **Fill in created and updated**, described in [Properties](./properties.md#created-and-modified), **New link format** and **Use \[\[Wikilinks\]\]**, described under [Link Format](./wiki-links.md#link-format), **Open web links in the reader**, described in [Web Page Reader](./web-reader.md), **Open notes in**, described under [Opening notes in the current tab](../getting-started/interface.md#opening-notes-in-the-current-tab), and **Keep note bookmarks in the notes**, described in [Bookmarks](./bookmarks.md#keeping-note-bookmarks-in-the-notes). The last two are there since 4.3.0.

## Where New Notes Go

**New notes go** sets the folder a new note is created in.

| Choice | The note is created |
|---|---|
| At the top of the vault | In the vault folder itself |
| Beside the open note | In the same folder as the note you have open. With no note open, at the top of the vault |
| In a folder I choose | In the folder named in **Folder for new notes** |

**Folder for new notes** appears when you pick the third choice. Write a folder inside the vault, such as `Inbox` or `Projects/Drafts`. The folder is created if it does not exist. If the box is empty, new notes go to the top of the vault.

The setting is used by:

- **New File** (`Ctrl+N`), the new-file button in the sidebar header and the new-note button in the ribbon. The note is called `Untitled`, or `Untitled 2`, `Untitled 3` and so on if that name is taken.
- **Create New Unique Note**, described below.
- **Create New Base**, which makes a `.base` file. See [Bases](../views/bases.md).
- On the [command line](../reference/command-line.md), `noteriv unique`, and `noteriv new` with no name or with a name that has no folder in it. The `noteriv://` links that do the same follow it too.
- **Save to vault** in the [web page reader](./web-reader.md). There, **Beside the open note** counts as the top of the vault.

It is not used when you right-click a folder in the file list and choose **New File**. That note is created in the folder you clicked.

## Unique Notes

The command **Create New Unique Note** makes a note named after the current date and time and opens it. Unless you change it, the name has the form `YYYYMMDDHHmm`:

```text
202611131045.md
```

That is 13 November 2026 at 10:45, in your computer's local time. If a note with that name already exists in the folder, the next free minute is used: `202611131046`, and so on.

Run it with the **New unique note** button in the ribbon on the left edge of the window (since 3.2.0), or from the command palette (`Ctrl+Shift+P`). The command has no default shortcut. You can give it one in Settings > Shortcuts.

Three settings in Settings > General say how a unique note is made (since 3.2.0):

| Setting | What it does |
|---|---|
| **Unique note name** | How the name is written from the date and time. The row shows what the format gives right now |
| **Folder for unique notes** | A folder inside the vault, such as `Zettel`. It is created if it does not exist. Leave it empty and a unique note goes where **New notes go** says |
| **Template for unique notes** | A note inside the vault whose text a unique note starts with, such as `Templates/Zettel`. Leave it empty for an empty note |

The folder and the template belong to the vault that is open: each vault has its own (since 4.8.0). A vault you have not set them for keeps the ones you had before the update, when every vault shared them. The name is the same in all vaults.

The name is written the way Obsidian writes it. `YYYY` is the year, `MM` the month, `DD` the day, `HH` the hour, `mm` the minute and `ss` the second. Text in `[brackets]` is kept as it is:

| Unique note name | A note made on 13 November 2026 at 10:45 |
|---|---|
| `YYYYMMDDHHmm` | `202611131045.md` |
| `YYYY-MM-DD HHmm` | `2026-11-13 1045.md` |
| `[Zettel] YYYYMMDDHHmm` | `Zettel 202611131045.md` |

Things to know:

- A character that a file name cannot hold, such as `/` or `:`, becomes a dash. An empty box means `YYYYMMDDHHmm`.
- If the name is taken, the next free minute is used. A format that does not show the minute, such as `YYYY-MM-DD`, gets a number instead: `2026-11-13-2`.
- The template's variables are filled in as they are by [Insert Template](./templates.md): `{{title}}` is the new note's name, `{{date}}` the date, and so on.
- If the template is not found, the note is still made, empty, and the status bar says that the template was not found.
- The command line's `noteriv unique` and the `noteriv://` link that does the same follow these settings too. Text given with `--content` takes the place of the template.

Versions up to 3.1.0 have no button and none of the three settings. There a unique note is always empty, named `YYYYMMDDHHmm`, and created where **New notes go** says.

## Daily Notes

**Folder for daily notes** and **Template for daily notes** say where a new daily note is made and what it starts with (since 4.0.0). See [Daily Notes](./daily-notes.md#storage-location). Up to 3.4.0 daily notes always went in `Daily` and started with the date as a heading, which is still what happens when the two are left as they are.

## Attachment Folder

**Attachment folder** is the folder inside the vault that new attachments are saved to. It is used for:

- Images you [paste or drop](../editor/live-mode.md#pasting-and-dropping-images) into the editor, or pick in the [image dialog](../editor/formatting-toolbar.md#adding-an-image).
- Recordings made with the Audio Recorder.
- Files you add in the Attachment Manager. The manager also lists what is in this folder, and the links it inserts point to it.
- An image you add to a [canvas](../views/canvas.md) from outside the vault. It is copied into this folder.

Write a folder inside the vault, such as `attachments` or `files/media`. If the box is empty, `attachments` is used.

How the link to an attachment is written depends on where it comes from:

| Added by | What is put in the note |
|---|---|
| The Attachment Manager, the Audio Recorder | A link in the format chosen under [Link Format](./wiki-links.md#link-format). With the default settings a picture, a sound file or a video is embedded as `![[photo.png]]`, and a PDF or any other file is linked as `[[paper.pdf]]`. Versions up to 2.4.13 write `![photo.png](attachments/photo.png)` |
| Pasting or dropping an image into the editor, the image dialog | `![](attachments/photo.png)`, with the attachment folder at the start of the path |

Things to know:

- Changing the setting does not move files that are already in the old folder. Links to them keep working.
- Versions up to 2.4.13 save dropped images to a hidden `.imgs` folder. Images already there still show.
- [Importing notes](../getting-started/importing.md) does not use this setting. An import puts its attachments in an `attachments` folder inside the folder the notes are imported into.

## Excluded Files

**Excluded files** is a list of folders, files and file endings to leave out. Write one pattern per line:

```text
Archive
Templates/Old.md
*.tmp
```

| Pattern | Leaves out |
|---|---|
| `Archive` | The folder `Archive` at the top of the vault, and everything in it |
| `Projects/Old` | A folder further down, by its path from the top of the vault |
| `Templates/Old.md` | One file, by its path from the top of the vault |
| `*.tmp` | Every file whose name ends in `.tmp` |

How patterns are read:

- A folder or file pattern is a path from the top of the vault. `Archive` does not match `Notes/Archive`, and it does not match a folder called `Archived`.
- `*` is only understood at the start of a pattern, where it means "ends with". There are no other wildcards.
- Case is ignored.
- Blank lines, and lines that start with `#`, are ignored.

Excluded files are left out of:

- [Vault Search](./search.md#vault-search), and the results of a [`query` block](./search.md#search-results-in-a-note)
- [Quick Open](./search.md#quick-open)
- The suggestions shown after typing `[[`
- The [graph view](../views/graph-view.md)
- Unlinked mentions in the [links panel](./wiki-links.md#links-panel)

They are still shown in the file list, and you can open them and link to them as usual. The setting is not applied to the rows of a [base](../views/bases.md), or to `noteriv search` on the [command line](../reference/command-line.md).

## Deleted Files

**Deleted files** sets where a file goes when you delete it.

| Choice | What happens |
|---|---|
| Move to Noteriv's trash | The file is moved to the vault's `.trash/` folder, the one Obsidian uses for its trash. You can restore it in Noteriv from the [Trash panel](../getting-started/interface.md#sidebar-panels) |
| Move to the system trash | The file is moved to your computer's own trash: the Recycle Bin on Windows, the Trash on macOS, the desktop's trash on Linux. You restore it from there, not from Noteriv |

If a file cannot be moved to the system trash, the status bar says so and the file stays where it is.

#### The vault's trash folder

Added in 4.1.0. A deleted file keeps its own name in `.trash/`; a second file of the same name becomes `Plan 1.md`. Where it was and when it was deleted are noted in `.noteriv/trash-info/`, so `.trash/` holds nothing but the files and stays the way Obsidian expects it.

- **Files from Obsidian and Noteriv on the phone** in `.trash/` are listed in the Trash too. Their old folder is not known, so **Restore** puts them at the top of the vault. Noteriv never clears them by itself: they show **Kept** in place of the days left.
- **Noteriv clears only files it is sure it put there**, by the time each file was last changed. A file of Noteriv's whose time changed in the trash, for instance because Git wrote it again during a pull, shows **Kept** too, and **Restore** still puts it back in its folder.
- **Files deleted before 4.1.0** stay in `.noteriv/trash/`. They are listed, restored and cleared after 30 days as before.
- **Folders** go to `.trash/` whole, with everything in them, and are one item in the Trash. **Restore** puts the folder back with all it held; **Delete Forever** and **Empty Trash** delete it with all it holds. A second folder of the same name becomes `Projects 1`. Folders Obsidian put in `.trash/` are listed too. Folders go to the Trash since 4.2.0.
- **Restore** never replaces a note or a folder: if one of that name is there again, the restored one gets a number.
- **Git sync:** a vault set up by Noteriv has `.trash/` in its `.gitignore`, so deleted notes do not travel to your other devices through Git. `.noteriv/trash-info/` is never committed. Notes deleted before 4.1.0 were committed with `.noteriv/trash/`.
- Folder, WebDAV and S3 sync never carry the trash; a note deleted on another device lands in this device's trash.

The setting applies to:

- **Delete** in the right-click menu of the file list, and **Delete N Files** when several files are selected.
- The **Delete File** command, which deletes the open note.

Before anything is deleted, Noteriv asks, and the question says where the file will go. Edits not yet saved in a note you delete, or in a note inside a folder you delete, are saved first, so they go to the trash with it.

Folders depend on the choice:

| Choice | Deleting a folder from the file list |
|---|---|
| Move to Noteriv's trash | The folder and everything in it are moved to the vault's `.trash/` folder, as one item you can restore from the Trash. Up to 4.1.0 the folder was deleted for good with this choice, and the question said so first |
| Move to the system trash | The folder and everything in it go to the system trash, and can be put back from there |

A folder is only ever moved, never copied and deleted. If it cannot be moved, for instance on Windows while another program has a file in it open, the status bar says so and the folder stays where it is.
