---
title: File List
order: 18
---

# File List

The file list is the tree of folders and notes in the sidebar. This page covers changing its order, showing notes under their titles, finding the open note in it, and closing all its folders at once. For opening, moving and renaming files, see [Interface](../getting-started/interface.md#file-tree). The features on this page are in the desktop app, and were added after 2.4.13.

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

A note is listed under its file name. If you give your notes short or numbered file names, such as the ones [unique notes](./file-settings.md#unique-notes) get, you can have the list show each note's `title` property instead. Go to Settings > General and switch on **Show titles in the file list**. It is off by default. The setting was added after 3.3.1.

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
- **Only the list changes.** The file keeps its name. Renaming a note starts from its file name, the **File name** sort orders go by file names, questions such as the one before deleting name the file, and pointing at a row shows the file's path. Tabs, the note's header, Quick Open, search results and links still use the file name.

To fill in `title` for a note, use the properties editor. See [Properties](./properties.md).

## Reveal the Open Note

To find the note you are working on in the file list, open the command palette (`Ctrl+Shift+P`) and run **Reveal the Open Note in the File List**. Noteriv opens the sidebar if it is closed, opens the folders the note is inside, and scrolls the list to the note.

To have this happen on its own, go to Settings > General and switch on **Reveal the open note**. The file list then opens at each note you open or switch to. The setting is off by default.

## Collapse All Folders

When at least one folder is open, the sidebar header has a **Collapse all folders** button. Click it to close every folder in the list. The command **Collapse All Folders** in the command palette does the same.

## Commands

| Command | Default shortcut |
|---|---|
| Reveal the Open Note in the File List | None |
| Collapse All Folders | None |

To give a command a shortcut, open Settings (`Ctrl+,`) and go to Shortcuts.

## Related

- [File Settings](./file-settings.md) covers where new notes go, the attachment folder, excluded files and what happens to deleted files.
- [Multi-Select](./multi-select.md) covers selecting several files in the list.
