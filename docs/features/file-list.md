---
title: File List
order: 18
---

# File List

The file list is the tree of folders and notes in the sidebar. This page covers changing its order, showing notes under their titles, with icons or in colors, looking into a note without opening it, moving files to another folder, finding the open note in it, and closing all its folders at once. For opening, moving and renaming files, see [Interface](../getting-started/interface.md#file-tree). The features on this page are in the desktop app, and were added after 2.4.13.

## Sort Order

Click the **Change sort order** button in the sidebar header, next to the new-file button, and pick an order from the menu:

| Order | What it does |
|---|---|
| My own order | Keeps the order you have dragged things into. This is the default |
| File name (A to Z) | By name |
| File name (Z to A) | By name, reversed |
| Modified (new to old) | Most recently changed first |
| Modified (old to new) | Least recently changed first |
| Created (new to old) | Newest first |
| Created (old to new) | Oldest first |

The order applies to every folder in the list, and it is remembered.

How the orders work:

- In every order except **My own order**, folders come before files. The folders are sorted the same way as the files.
- Names are compared without regard to case, and numbers in names are read as numbers, so `Note 2` comes before `Note 10`.
- When two files have the same time, they are ordered by name.
- Some file systems do not record when a file was created. For those files the modified time is used.
- Dragging a note to a new place in its folder sets its place in **My own order**. The other orders do not use it.

## Titles in the File List

A note is listed under its file name. If you give your notes short or numbered file names, such as the ones [unique notes](./file-settings.md#unique-notes) get, you can have the list show each note's `title` property instead. Go to Settings > General and switch on **Show titles in the file list**. It is off by default. The setting was added in 3.4.0.

A note with this at the top is then listed as `Database: classification / types`, though its file is still `202612152131.md`:

```markdown
---
title: "Database: classification / types"
---
```

How it works:

- **The title can hold any characters**, including `:`, `/`, `\` and `|`, which a file name cannot. A title on several lines is shown on one.
- **A note without a title shows its file name.** So does a note whose `title` is empty or is a list, and a note whose properties block is not valid YAML.
- **The list follows your changes.** After you save a note with a new title, or a sync brings one in, the list shows it.
- **With [folder notes](#folder-notes) on**, a folder is listed under the title of its note, if the note has one (since 4.9.0). Up to 4.8.0 a folder always showed its own name.
- **Only the list changes.** The file or folder keeps its name. Renaming starts from that name, the **File name** sort orders go by file names, questions such as the one before deleting use the real name, and pointing at a row shows the path. Tabs, the note's header, Quick Open, search results and links still use the file name.

To fill in `title` for a note, use the properties editor. See [Properties](./properties.md).

### Titles of HTML files

An HTML file has a title of its own, in its `<title>` tag. To list HTML files under it, switch on **Show HTML titles in the file list** in Settings > General (off by default, since 4.7.0). A file without a title shows its file name. The two settings do not depend on each other, and only the list changes here too.

## Note Icons

A note can have an emoji as its icon. Right-click the note in the file list, pick **Change Icon…** and click an emoji (since 4.13.0). You can type an English word to find one, such as `plan` or `book`, or paste an emoji of your own. **Remove** takes the icon away again. A click on the icon above the note and the command **Change Note Icon** open the same window.

The emoji is kept in the note, in its `icon` property, so it goes where the note goes. You can also write it there yourself:

```markdown
---
icon: 🐥
---
```

Icons are shown while **Show note icons** is on in Settings > General. It is off by default, and is switched on when you pick an icon. The icon is then shown beside the note's name in three places: the file list, the note's tab, and the title above the note, unless you hide that title with [**Show inline title**](../getting-started/interface.md#inline-title). The setting was added in 4.5.0.

How it works:

- **One emoji is shown.** If the property holds several, or text after the emoji, the first emoji counts.
- **Only an emoji is shown.** Icon plugins for Obsidian can also keep the name of a drawn icon (`LiHome`) or a picture's address there. Noteriv leaves those notes without an icon, and leaves the property as it is.
- **The icon is not part of the name.** The file keeps its name, and renaming starts from the name alone.
- **With [folder notes](#folder-notes) on**, a folder shows the icon of its note, and **Change Icon…** in the folder's menu changes it there.
- **A vault can have an icon too**: see [A Vault's Icon](../getting-started/vaults.md#a-vault-s-icon).
- **It changes as you type** in an open note. For other notes, the list follows a save or a sync.

## Note Colors

A note's name can have a color of its own (since 4.6.0). Go to Settings > General and switch on **Show note colors**, and put the color in the note's `color` property:

```markdown
---
color: "#459d39"
---
```

The name then has that color in the file list, on the note's tab and in the title above the note. The setting is off by default.

- **The color is a hex color:** `#459d39`, the short form `#4a3`, or either with a value for how see-through it is at the end (`#459d3980`). Color names such as `green` are not read.
- **Without quotes it works too**, as in `color: #459d39`. A color you type into the properties editor is written with quotes, because other apps may read a `#` without them as the start of a comment.
- **With [folder notes](#folder-notes) on**, a folder has the color of its note.
- **It changes as you type** in an open note. For other notes, the list follows a save or a sync.

The color is used as it is on every theme, so pick one that can be read on both light and dark if you switch between them.

## Folder Notes

A folder can have a note of its own: the note inside it with the folder's name, such as `Projects/Projects.md`. Go to Settings > General and switch on **Folder notes**. It is off by default and was added in 4.1.0.

With the setting on:

- **A click on a folder's name opens its note**, and opens the folder if it is closed. A click on the arrow, or beside the name, opens or closes the folder as before. A folder without a note behaves as before.
- **A folder with a note has its name underlined.** While its note is open, the folder is marked as the open one.
- **The folder can show its note's title.** With **Show titles in the file list** on as well, a folder whose note has a `title` property is listed under that title (since 4.9.0). See [Titles in the File List](#titles-in-the-file-list).
- **The note is not listed under its folder.** It is still an ordinary note: search, Quick Open, links, the graph and sync see it as one.
- **Renaming the folder renames its note**, unless the folder already holds a note with the new name. With **Update links on rename** on, links to the note are updated too.
- **Right-click a folder** to open its note, delete it, or make one when it has none. **Open Note** at the top of the menu is the same as for a file: in a new tab, in the current tab, to the side, or its place in the file manager (since 4.8.0; up to 4.7.0 it could only be opened one way).
- **A middle click on the folder** opens its note in a new tab, whatever **Open notes in** says (since 4.4.0).

Two more settings appear once it is on:

- **Make a note with each new folder.** A folder made in the file list gets its note as soon as you have named it.
- **Template for folder notes.** A note inside the vault, such as `Templates/Folder`, whose text a new folder note starts with. `{{title}}` in it becomes the folder's name.

## Preview on Hover

To see what is in a note without opening it, go to Settings > General and switch on **Preview on hover** (off by default, since 4.13.0). Rest the pointer on a note or a picture in the file list, or on a tab, and a small window shows:

- the start of the note as it looks when it is finished, or the picture. In an open note that is what you typed, saved or not;
- its name, the folder it is in, and when it was last changed.

The preview goes away when you move on, click, scroll or press a key. With [folder notes](#folder-notes) on, a folder shows its note. Other files, such as PDFs and canvases, have no preview: they keep the small label with their path.

## Move to Another Folder

Drag a file onto a folder, or right-click it and pick **Move to Folder** (since 4.13.0). The menu lists the folders of the vault, with the top of the vault first. In a vault with more than 20 folders it lists the ones at the top, and **Find Another Folder…** opens a list of all of them to type in.

- **Folders move the same way**, with everything in them. A folder cannot be moved into itself.
- **With several files selected**, all of them move. See [Multi-Select](./multi-select.md#moving-to-a-folder).
- **Links are kept.** With **Update links on rename** on, links to a moved note are changed to its new place, and the status bar says how many.
- **Nothing is replaced.** If the folder has a file with the same name already, the file stays where it is and the status bar says so.

The command **Move File to Another Folder** does it for the open file.

## Reveal the Open Note

To find the note you are working on in the file list, open the command palette (`Ctrl+Shift+P`) and run **Reveal the Open Note in the File List**. Noteriv opens the sidebar if it is closed, opens the folders the note is inside, and scrolls the list to the note.

To have this happen on its own, go to Settings > General and switch on **Reveal the open note**. The file list then opens at each note you open or switch to. The setting is off by default.

## Making a Note

Double-click the empty part of the file list, below the last row, to make a new note (since 4.6.0). It is the same as the new-file button: the note goes where **New notes go** in Settings > General says.

## Opening and Copying a Note

Right-click a note in the file list for these (since 4.4.0). Since 4.6.0 the first three are together under **Open Note**, or **Open File** for a file that is not a note, and since 4.7.0 [**Open File Location**](#open-file-location) is there too. Point at it, click it, or press the right arrow key to open the menu beside it:

- **Open in New Tab** opens it in a tab of its own, whatever **Open notes in** (Settings > General) says. A middle click on the note does the same.
- **Open in Current Tab** opens it in place of the note in front, as **Open notes in: The current tab** would. The note you leave is closed as closing its tab would close it, so you are asked about unsaved changes when auto-save is off. A pinned tab is never replaced: the note opens beside it.
- **Open to the Side** shows it in the right pane of a [split](../editor/split-editor.md), beside the note in front (since 4.5.0). It is there for notes, boards and other text files.
- **Duplicate** makes a copy of the note in the same folder, named as Obsidian names a copy (`Plan 1.md`, or `Plan 2.md` if that is taken), and opens it. The copy is exact, properties included, so a `title` or a bookmark kept in the note is copied too. It never replaces a file that is already there.

A note already open in a tab is switched to, not opened twice.

## Export as .zip

Right-click a note or a folder and choose **Export as .zip**, or right-click the empty part of the list and choose **Export Vault as .zip** (since 4.5.0). See [Export as .zip](./export-zip.md).

## Open File Location

Right-click a note and choose **Open Note > Open File Location** (**Open File > Open File Location** for a file that is not a note), or right-click a folder and choose **Open Folder Location**, to see it in your computer's file manager with the note or folder selected. On Linux Noteriv asks the file manager to show it; if none answers, it opens the folder the note is in with your default program for folders. If nothing can be opened, the status bar says so.

Up to 4.6.0 **Open File Location** was in the menu itself, not under **Open Note**. With several files selected it still is.

Up to 4.0.0 this did nothing for a note or folder that you had not picked in a file dialog in the same session, which was nearly always.

## Collapse All Folders

When at least one folder is open, the sidebar header has a **Collapse all folders** button. Click it to close every folder in the list. The command **Collapse All Folders** in the command palette does the same.

## Commands

| Command | Default shortcut |
|---|---|
| Reveal the Open Note in the File List | None |
| Collapse All Folders | None |
| Change Note Icon | None |
| Move File to Another Folder | None |
| Pin or Unpin Note on Home Screen | None |

To give a command a shortcut, open Settings (`Ctrl+,`) and go to Shortcuts.

## Related

- [File Settings](./file-settings.md) covers where new notes go, the attachment folder, excluded files and what happens to deleted files.
- [Multi-Select](./multi-select.md) covers selecting several files in the list.
