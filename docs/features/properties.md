---
title: Properties
order: 20
---

# Properties

Properties are the named values at the top of a note, such as its tags, a status or a due date. They are stored in the note as YAML frontmatter, between two lines of `---`. Noteriv shows them above the note as a list of values that you edit in place, each with a type: text, list, number, checkbox, date, or date and time.

This page describes the desktop app. The properties editor, property types and the All properties panel were added after 2.4.13. Versions up to 2.4.13 do not have them. The Note properties panel was added in 3.3.0.

For the YAML itself and the properties Noteriv reads, see [Frontmatter](../reference/frontmatter.md).

## Properties Editor

The properties editor is shown above the text of a note that has a properties block. You do not open it: it is there in live mode and in preview mode.

| Where | Properties editor |
|---|---|
| Live mode | Shown |
| Preview mode | Shown |
| Source mode | Not shown. You edit the YAML as text |
| Board notes | Not shown |
| The right pane of a [split](../editor/split-editor.md) | Not shown. The editor belongs to the note in the left pane |
| A [pop-out window](./pop-out-windows.md) | Not shown |
| While the [Note properties panel](#note-properties-panel) is open | Not shown. The panel shows the properties instead. A setting changes this: see [Hiding the Properties in Notes](#hiding-the-properties-in-notes) |

### Hiding the Properties in Notes

**Hide properties in notes** in Settings > Appearance says when the properties above a note's text are left out (since 4.7.0):

| Choice | The properties above the text |
|---|---|
| Automatic (the default) | Hidden while the [Note properties panel](#note-properties-panel) is open, and shown while it is closed |
| Always hide | Never shown. The right pane of a split and a pop-out window leave the YAML block out too |
| Never hide | Always shown, also while the panel is open |

The setting changes what you see, not the note: the properties stay in the file, and the panel and Source mode show them whatever you choose. With **Always hide**, **Add Property to the Open Note** opens the panel and adds the property there.

### Layout

The header has an arrow, the label **Properties** and the number of properties. Click the header to fold the editor away or to show it again. The choice applies to every note you open, and the editor is shown again the next time Noteriv starts.

Under the header there is one row for each property, in the order the properties are written in the note:

| Part of the row | What it does |
|---|---|
| Type button | Shows the type as a short mark: `T` for text, three lines for a list, `#` for a number, a ticked box for a checkbox, `D` for a date and `DT` for a date and time. Point at it to see the type by name. Click it to change the type |
| Name | The name of the property. Click it to rename the property |
| Value | The value, in a control that suits the type |
| X | Removes the property. Shown while the pointer is on the row |

The last line is the **Add property** button.

### Adding a Property

Click **Add property**, or run **Add Property to the Open Note** from the [command palette](./command-palette.md) (`Ctrl+Shift+P`). Type a name and press `Enter`. `Esc` closes the box without adding anything.

While you type, up to eight names are suggested: names that other notes in the vault use, followed by `tags`, `aliases`, `cssclasses`, `title`, `date`, `status` and `publish`. Names the note already has are left out. Click a suggestion to add it.

Things to know:

- The new property is added after the others, with no value. A list starts with no items and a checkbox starts unchecked.
- Its type is the one the vault has for that name. If the vault has none, it is text. See [How a Type Is Chosen](#how-a-type-is-chosen).
- A name the note already has is not added a second time.
- If the note has no properties block, one is made at the top of the note.

**Add Property to the Open Note** also works on a note that has no properties yet: it shows the editor with the name box open. If you are in source mode, it switches to live mode first. The command has no default shortcut. You can give it one in Settings > Shortcuts.

Adding `status` with the value `open` to a note that starts with a heading gives:

```markdown
---
status: open
---
# Title
```

### Editing a Value

| Type | Control | How to edit |
|---|---|---|
| Text | A text box | Type, then press `Enter` or click somewhere else. `Esc` drops what you typed |
| Number | A number box | The same as text |
| Checkbox | A checkbox | Click it |
| Date | A date picker | Pick a day. Each pick is saved at once |
| Date and time | A date and time picker | Pick a day and a time. Each pick is saved at once |
| List | One chip for each item, and a box after them | See below |

A property with no value shows `Empty`.

To edit a list:

- Type in the box after the chips and press `Enter` or `,` to add an item. Clicking somewhere else adds it too.
- Text you paste with commas in it is split into one item for each part.
- Click the **×** on a chip to remove that item.
- `Backspace` in the empty box removes the last item.

### Renaming and Removing

To rename a property, click its name, type the new name and press `Enter`. The value and the property's place in the list are kept. If the note already has a property with the new name, nothing changes. Renaming changes this note only.

To remove a property, click the X at the end of its row. When you remove the last property, the whole block is taken out of the note, the `---` lines included.

### Undo

In live mode, a change made in the properties editor is an edit to the note like any other, and the cursor and the folds in the note stay where they are. To undo it, click in the text of the note and press `Ctrl+Z`. While the cursor is still in a box of the properties editor, `Ctrl+Z` does not reach the note.

In preview mode the change is made to the note in the same way, but preview mode has no undo.

## Property Types

| Type | Holds | In the note |
|---|---|---|
| Text | Any text | `status: open` |
| List | Several values | `tags: [work, planning]` |
| Number | A number | `rating: 4` |
| Checkbox | Yes or no | `done: false` |
| Date | A day | `due: 2026-11-20` |
| Date and time | A day and a time | `start: 2026-11-20T09:30` |

### How a Type Is Chosen

Noteriv decides the type of a property in this order:

1. **Fixed names.** `tags`, `aliases` and `cssclasses` are always lists, however the name is capitalised. Their type button cannot be clicked.
2. **The type you chose.** Once you pick a type for a name, it is kept for the vault, and a property with that name has that type in every note.
3. **The look of the value.** With no chosen type, the type follows the value in each note:

| Value in the note | Type |
|---|---|
| A YAML list | List |
| A number | Number |
| `true` or `false` | Checkbox |
| Text of the form `2026-11-20` | Date |
| Text that starts with a date and a time, such as `2026-11-20T09:30` or `2026-11-20 09:30:00` | Date and time |
| Anything else, or no value | Text |

Until you choose a type, a property can therefore be a number in one note and text in another.

### Changing a Type

Click the type button at the start of the row and pick a type from the menu. Two things happen:

- The type is recorded for the vault, under that exact name.
- The value in the note you have open is changed to fit the new type, where it can be.

| New type | What happens to the value |
|---|---|
| Text | A list becomes its items with commas between them. A number or a checkbox becomes its text |
| List | Text is split at the commas |
| Number | Text that reads as a number becomes that number. Other text is kept and marked |
| Checkbox | `true`, `yes`, `1` and `on` become checked. Every other value becomes unchecked |
| Date | The first date of the form `2026-11-20` in the text is kept. Text with no date is kept and marked |
| Date and time | A date with a time is kept. A date alone gets the time `00:00`. Other text is kept and marked |

Changing to Checkbox replaces any other text with unchecked. In live mode you can bring the old value back: click in the text of the note and press `Ctrl+Z`.

Values in other notes are not rewritten. A value there that does not fit the new type is marked when you open the note.

### Values That Do Not Fit

A value that does not fit the type of its property is not thrown away. It is shown as text in a box with a yellow border, and pointing at the box says what is wrong, for example `This value is not a number`. The note is left as it is until you type something else.

When you type a new value into a marked box, Noteriv saves it as the property's type if it can be read that way. If it cannot, it is saved as the text you typed.

A property that holds properties of its own (a nested YAML block) is shown as dimmed text that cannot be edited here. Edit it in the note.

A property with no value fits every type.

### Where Types Are Stored

The types you choose are kept per vault, in the file `.noteriv/types.json` inside the vault folder:

```json
{
  "types": {
    "due": "date",
    "rating": "number",
    "start": "datetime"
  }
}
```

The file only holds names you have chosen a type for. The type names are `text`, `list`, `number`, `checkbox`, `date` and `datetime`. Upper and lower case count in a property name here: `Status` and `status` each have their own type.

If you sync the vault to a folder, over WebDAV or to S3 storage, the **Vault settings** switch in Settings > Sync decides whether this file goes to your other devices. See [What Syncs](../sync/what-syncs.md).

## The YAML Block in the Note

The properties editor is another way of editing the YAML at the top of the note. The YAML stays in the file.

### What Counts as a Properties Block

- The first line of the note is `---` and nothing else.
- The block ends at the next line that is `---` or `...` and nothing else.

A note whose first line is `---` but which has no closing line has no properties block.

### In Each Mode

| Mode | The YAML block |
|---|---|
| Live | Not shown (since 4.6.0). The properties editor above the note, or the Note properties panel, shows the values |
| Source | Shown as text with the rest of the note. It is not folded when the note opens. You can fold it with the arrow in the margin beside the first line |
| Preview | Hidden. The properties editor above the note shows the values |

To edit the YAML as text, switch to source mode.

While live mode leaves the block out, typing cannot change it. The cursor stays below it, `Ctrl+A` selects the text of the note without it, and **Replace all** passes over it. To copy a note with its properties, copy it in source mode or in preview mode.

Live mode still shows the block as text, folded to its first `---` and a `…` marker, in these cases. Click the marker, or the arrow beside the first line, to unfold it:

- in the right pane of a [split](../editor/split-editor.md) and in a [pop-out window](./pop-out-windows.md), which have no properties editor
- when the YAML is not valid (see [Invalid YAML](#invalid-yaml)) or the block has no properties in it
- when the block is the whole note, with no line after it

Up to 4.5.0 it was shown like this in every note. A block you unfold stays unfolded until the note is loaded again, for example when you switch to another tab and back. See [Folding](../editor/folding.md).

### What an Edit Keeps

A change in the properties editor is made to that one property in the YAML. The block is not written out again from scratch, so these are kept:

- Comments in the block.
- The order of the properties.
- The form of a list: one written one item to a line stays that way, and one written on one line stays on one line.
- The line endings of the note.
- The text of the note under the block.

Changing `rating` to 5 in this note changes that line and nothing else:

```yaml
---
title: Weekly plan
# written by hand
tags:
  - work
  - planning
rating: 4
---
```

Two things are written in a fixed way. A new list goes on one line, such as `tags: [a, b]`. And the block is closed with `---` after an edit, also when it was closed with `...` before.

### Invalid YAML

If the block is not valid YAML, or is something other than a list of `name: value` pairs, the properties editor does not show rows. It shows this instead:

```text
The properties at the top of this note are not valid YAML, so they are shown as text. Fix them in the note.
```

Noteriv never rewrites a block it cannot read. To put it right, unfold the block in live mode or switch to source mode, and correct the YAML there.

### Headings

The outline panel, the table of contents and the **Bookmark the Heading Under the Cursor** command skip the properties block. A line such as `# written by hand` in the YAML is a comment, not a heading of the note.

## Note Properties Panel

The Note properties panel shows the properties of the open note in a panel on the right side of the window, instead of above the note. Open it with the properties button in the ribbon, or run **Toggle Note Properties** from the command palette. The button or the command closes it again. Each vault remembers whether it was open, and shows it again when you switch back to that vault and at the next start. Up to 3.4.0 it was open or closed for every vault at once. See [Each Vault Opens the Way You Left It](../features/workspaces.md#each-vault-opens-the-way-you-left-it).

The panel holds the same editor as the one above the note: the type button, the name, the value and the X on each row, and **Add property** at the bottom. Everything in [Properties Editor](#properties-editor) applies, with these differences:

- **While the panel is open, the editor above the note is not shown.** The properties move to the panel. Close the panel to have them above the note again, or set [**Hide properties in notes**](#hiding-the-properties-in-notes) to **Never hide** to have them in both places.
- **It works in every mode**, Source mode too.
- **It is never folded.** It has no header to click.
- **It shows Add property for a note with no properties**, so you can start a properties block from the panel.
- **Add Property to the Open Note** opens the name box in the panel, and leaves Source mode as it is.

The panel follows the note in front, or the left pane of a split. For an [HTML file](../views/html-files.md#title-and-meta-tags) it shows the page's meta tags, to read only (since 4.7.0). For a board, a canvas, a PDF or another file that is not a note, it says why it has nothing to show. A note whose YAML is not valid gets the same message as above the note.

An edit in the panel is an ordinary edit of the note: `Ctrl+Z` in the note undoes it.

## All Properties Panel

The All properties panel lists every property used in the vault, with its type and the number of notes that have it. Run **Toggle All Properties** from the command palette to open it, and run it again to close it. The command has no default shortcut. You can give it one in Settings > Shortcuts.

The panel is on the right side of the window. Its header shows the label "All properties", the number of different properties, and a close button.

| Control | What it does |
|---|---|
| **Sorted by name** / **Sorted by use** | Switches the order of the list: by name, or the most used property first. The panel opens sorted by name |
| **Refresh** | Reads the vault again |
| Type menu on a row | Sets the type of that property for the vault |
| Name on a row | Opens [Vault Search](./search.md#vault-search) with a search for the notes that have the property |

Things to know:

- **The list is read when the panel opens.** After you add or remove properties, click **Refresh** to see the change.
- **The type menu changes the type, not the notes.** No value is rewritten. Values that do not fit are marked when you open their notes. The menu is switched off for `tags`, `aliases` and `cssclasses`.
- **A type nobody chose is a guess.** For a property with no chosen type, the panel shows the type that its value in one of the notes looks like.
- **Clicking a name searches for `[name]`.** For `status` the search is `[status]`. The search does not look at upper and lower case in the name, so the number of notes it finds can differ from the number on the row. See [Search Queries](./search.md#search-queries).
- **Only top-level properties are listed.** A property nested inside another is not a row of its own. Notes whose properties block cannot be read add nothing to the list.

While the vault is being read, the panel says `Reading the vault…`. If no note has properties, it says so and points to the **Add Property to the Open Note** command.

## Created and Updated {#created-and-modified}

Noteriv can fill in two properties for you: `created`, the date and time a note was made, and `updated`, the date and time it was last saved with changes. Go to Settings > General and switch on **Fill in created and updated**. It is off by default. The setting was added in 3.4.0. Up to 4.8.0 it was called **Fill in created and modified**, and the second property was always `modified`: see [The Name of the Second Property](#the-name-of-the-second-property).

With the setting on:

- **A new note gets both.** This covers the new-note button and `Ctrl+N`, **Create New Unique Note**, **New File** in a folder's menu in the file list, daily notes, a note made from a section by the [Note Composer](./note-composer.md), a web page saved from the [reader](./web-reader.md) and a note made by `noteriv new` on the [command line](../reference/command-line.md). A value the note already has, for example a `created` that a template wrote, is kept.
- **Saving a note with changes sets `updated`.** This covers `Ctrl+S`, auto-save, **Save** in the [close dialog](../getting-started/interface.md#closing-tabs-with-unsaved-changes) and a [pop-out window](./pop-out-windows.md). A note that has no properties block gets one at the top, holding `updated`.

The values are a date and a time to the minute, in your computer's time zone, in the form the properties editor uses for **Date and time**:

```yaml
created: 2026-12-16T09:35
updated: 2026-12-16T14:02
```

How it behaves:

- **Only a save that changes the note sets `updated`.** Saving a note that has no changes leaves it as it is, so opening and reading notes changes nothing.
- **The rest of the block stays as written.** The `updated` line is changed as the properties editor would change it, so comments, the order of the properties and Windows line endings are kept. See [What an Edit Keeps](#what-an-edit-keeps).
- **What you are typing is not disturbed.** The new date is put into the note in the editor as well, without moving the cursor. `Ctrl+Z` undoes your typing, not the date. In live mode, a properties block that a save adds to a note is left out or folded, as it is when a note is loaded.
- **A new note opens with the cursor at the end of its text**, below its properties, so text you type at once goes into the note, not into the block. This also holds with the setting off, for a note made from a template that has properties.
- **Some files are left alone:** boards, files that are not Markdown (such as `.txt`), notes whose properties block is not valid YAML (see [Invalid YAML](#invalid-yaml)), and notes whose block holds something other than named values, such as a list or a line of text between two `---` lines.
- **Only saves of the text you edit count.** Changes Noteriv makes by itself, such as links updated when another note is renamed, and changes that sync brings in, do not set `updated`. Neither do `noteriv append` and `noteriv create`, which write the file without the app, so a note made by `noteriv create` gets no `created` either. Notes you never save keep the properties they have: the setting does not add them to every note at once.

### The Name of the Second Property

With the setting on, **Property for the last change** below it sets the name of the second property: `updated` or `modified` (since 4.9.0). `updated` is the name Noteriv's own [importers](../getting-started/importing.md) use, and one that Quartz and Obsidian plugins know.

- **It starts as `updated`.** If you had the dates filled in before 4.9.0, it starts as `modified`, so nothing changes in your notes until you pick the other name.
- **A note that says `modified` keeps it.** With `updated` picked, a note that has `modified` and no `updated` does not get a second date: saves go on setting its `modified`. A template that has `modified` works the same way.
- **To move an old note to the new name**, rename its `modified` property to `updated` in the properties editor. From then on saves set `updated`.
- **With `modified` picked, `updated` is left alone.** A note that has only `updated` gets a `modified` beside it when you save it.
- **In a note that has both**, only the one you picked is set.

`created` always has that name.

## Properties Elsewhere

- **Search.** `[status]` finds notes that have a property, and `[status:done]` finds notes where it has a value. See [Search Queries](./search.md#search-queries).
- **Bases.** A base lists notes together with their properties. See [Bases](../views/bases.md).
- **Dataview.** A `dataview` block can show and filter by simple `name: value` properties. See [Dataview](./dataview.md).
- **Links and tags.** `aliases` gives a note other names for links, and `tags` adds tags. See [Note Aliases](./wiki-links.md#note-aliases) and [Tags](./tags.md).
- **Slides, PDF and published pages.** The properties are left out there (since 4.8.0). Up to 4.7.0 they stood at the top as text, and a presentation showed them as slides.
- **Text direction.** `direction: rtl` shows a note from right to left. See [Text Direction](../editor/text-direction.md).
- **Font.** `font: "Vazirmatn"` shows a note in a font of its own (since 4.14.0). See [Fonts](../themes/fonts.md#a-font-for-one-note).
- **The file list.** With **Show titles in the file list** on, a note with a `title` property is listed under its title, and so is a folder whose [folder note](./file-list.md#folder-notes) has one. See [Titles in the File List](./file-list.md#titles-in-the-file-list).

## Tips

- **Choose types for the names you use everywhere.** A chosen type keeps `due` a date and `rating` a number in every note, and a value that is something else is marked when you open its note.
- **Use the suggestions.** Picking a name the vault already uses avoids having both `status` and `Status`.
- **Fix marked values instead of removing them.** A marked value is still in the note. Type the corrected value into the box.
- **Keep nested YAML for source mode.** The editor shows nested values but does not edit them.
