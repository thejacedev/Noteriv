---
title: MCP Tools Reference
order: 3
---

# MCP Tools Reference

The Noteriv MCP server exposes 33 tools organized into ten categories. This page documents each tool with its parameters, behavior, and usage examples.

Since `noteriv-mcp` 1.1.0, the server does what the desktop app does with the same files: notes go to the app's trash, daily and unique notes follow your settings, and properties, bookmarks, tags and links are read and written with the app's own code. Version 1.0 had 22 tools; every one of them still takes the same parameters.

## Paths

Every `path` is a path inside the vault, such as `Projects/roadmap.md`. A full path that points inside the vault works too. Paths that leave the vault (`../notes.md`) or point into the app's own folders (`.git`, `.noteriv`, `.trash`) are refused.

## Your Settings

The server reads the desktop app's settings and never changes them. These count:

| Setting | Used by |
|---|---|
| Daily notes folder and Daily note template | `create_daily_note`, `get_recent_daily_notes` |
| New notes go | `create_note`, `create_unique_note` |
| Unique note name format, folder and template | `create_unique_note` |
| Fill in created and updated, and the name picked for the second one | Every tool that makes or changes a note |
| Keep note bookmarks in the notes | `list_bookmarks`, `add_bookmark`, `remove_bookmark` |
| Excluded files | `search_notes`, `get_backlinks`, `list_tasks` |

Without the app's settings file, as on a computer where the app was never opened, the app's defaults apply. The settings are read again for every call, so a change in the app counts at once.

---

## Vault Management

### list_vaults

List all Noteriv vaults configured on this machine.

**Parameters**: None

**Returns**: A list of vaults with their name, ID, path, and whether they are currently active.

**Example response**:
```
My Notes (abc123)
  Path: /home/user/notes
  [ACTIVE]

Work (def456)
  Path: /home/user/work-notes
```

### get_active_vault

Get the currently active vault name and path.

**Parameters**: None

**Returns**: The active vault's name, path, and ID. If a manual vault path was set via command-line argument or `set_vault_path`, that path is returned instead.

**Example response**:
```
My Notes
Path: /home/user/notes
ID: abc123
```

### switch_vault

Switch to a different vault by name or ID. All subsequent operations will target the new vault. This changes the server's vault only; the app keeps its own.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `name_or_id` | string | Yes | The vault name (case-insensitive) or vault ID |

**Example**: `switch_vault({ name_or_id: "Work" })`

**Returns**: Confirmation with the new vault name and path.

### set_vault_path

Set a custom vault path for vaults that are not in the Noteriv configuration. Useful for pointing the server at any directory containing markdown files.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Absolute path to the vault directory |

**Example**: `set_vault_path({ path: "/home/user/my-project/docs" })`

**Returns**: Confirmation of the new vault path. Returns an error if the path does not exist or is not a folder.

---

## Notes

### read_note

Read the full content of a note by its relative path within the vault.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Relative path from vault root (e.g., `Projects/roadmap.md`) |

**Example**: `read_note({ path: "Projects/roadmap.md" })`

**Returns**: The full markdown content of the note, or an error if the file does not exist.

### write_note

Create a new note or overwrite an existing one. Parent directories are created automatically if they do not exist.

With **Fill in created and updated** on, a new note gets `created` and `updated` properties, and a note whose text changes gets a new `updated`, as when you save in the app. Where `modified` is the name picked in the app, or the one the note already has, that is set instead. See [Properties](../features/properties.md#the-name-of-the-second-property). A note with Windows line endings keeps them.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Relative path for the note |
| `content` | string | Yes | Full markdown content to write |

**Example**: `write_note({ path: "Ideas/new-feature.md", content: "# New Feature\n\nDescription here." })`

**Returns**: `Created:` for a new note, `Written:` for one that was there.

### append_to_note

Append text to the end of an existing note. A newline is inserted between the existing content and the appended text if the file does not already end with one. `updated` and line endings are handled as in `write_note`.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Relative path to the existing note |
| `content` | string | Yes | Text to append |

**Example**: `append_to_note({ path: "Daily/2026-03-20.md", content: "\n## Evening\n\nWrapped up the documentation." })`

**Returns**: Confirmation that the text was appended. Returns an error if the note does not exist.

### create_note

Make a new note where the app's **New notes go** setting puts new notes: the vault's top folder or the folder you chose. ("The current note's folder" means the top folder here, because the server has no open note.) A name that is taken is refused, never overwritten.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `name` | string | Yes | Note name, without `.md` and without slashes |
| `content` | string | No | Text for the note; after the template's text when a template is given |
| `folder` | string | No | A folder inside the vault, instead of where new notes go |
| `template` | string | No | A template note, such as `Templates/Meeting` |

A template's `{{date}}`, `{{time}}`, `{{datetime}}`, `{{title}}`, `{{weekday}}`, `{{month}}` and `{{year}}` are filled in, as in the app. So are [offsets and formats](../features/templates.md#dates-and-times-before-or-after-now) such as `{{date+1}}`, in versions after 1.1.0.

**Example**: `create_note({ name: "Standup", folder: "Meetings", template: "Templates/Meeting" })`

**Returns**: `Created: Meetings/Standup.md`

### create_unique_note

Make a note named from the date and time, as the app's **New unique note** does: the name follows the unique note name format (`YYYYMMDDHHmm` unless you changed it), the note goes in the unique notes folder (or where new notes go, when that is not set), and the unique note template is used when one is set. The folder and the template are the vault's own, as in the app since 4.8.0. If the name is taken, `-2`, `-3` and so on are added.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `content` | string | No | Text for the note; after the template's text when there is a template |

**Example**: `create_unique_note({ content: "An idea about spaced repetition." })`

**Returns**: `Created: Zettelkasten/202612191045.md`

### delete_note

Move a note or any other file to Noteriv's trash, the vault's `.trash` folder. It stays there for 30 days, and you can restore it with `restore_from_trash` or from the app's Trash. Its bookmarks are removed. A folder is refused; use `delete_folder`.

If the app's **Deleted files** setting is the system trash, the server still uses Noteriv's trash and says so.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Relative path to the note to delete |

**Example**: `delete_note({ path: "Archive/old-draft.md" })`

**Returns**: Confirmation that the note was moved to the trash.

### rename_note

Rename or move a note or file to a new path. Parent directories for the new path are created automatically. A file at the new path is never overwritten. Bookmarks of the note move with it.

Links to the note in other notes are **not** rewritten; renaming in the app does that. The result lists the notes that still link to the old path, so they can be fixed.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `old_path` | string | Yes | Current relative path |
| `new_path` | string | Yes | New relative path |

**Example**: `rename_note({ old_path: "Inbox/idea.md", new_path: "Projects/idea.md" })`

**Example response**:
```
Renamed: Inbox/idea.md → Projects/idea.md
Links to it were not changed. These notes still link to the old path:
  Daily/2026-03-20.md (line 4)
```

---

## Browsing

### list_notes

List all markdown notes (`.md` and `.markdown` files) in the vault or a specific subfolder. Does not include directories or non-markdown files.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `folder` | string | No | Subfolder to list (omit for entire vault) |

**Example**: `list_notes({ folder: "Projects" })`

**Returns**: Newline-separated list of relative file paths.

### list_folders

List all folders in the vault, including nested subfolders. Hidden directories (starting with `.`) and `node_modules` are excluded.

**Parameters**: None

**Returns**: Newline-separated list of relative folder paths.

### list_all_files

List all files in the vault or a subfolder, including non-markdown files like images, PDFs, and other attachments.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `folder` | string | No | Subfolder to list (omit for entire vault) |

**Returns**: Newline-separated list of relative file paths.

### search_notes

Full-text search across all notes in the vault. Searches both file names and file content (case-insensitive). Returns up to 20 matching files with up to 5 matching lines per file. Files matched by the app's **Excluded files** setting are left out, as in the app's search.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `query` | string | Yes | Search text |

**Example**: `search_notes({ query: "API design" })`

**Returns**: Matching files with line numbers and matching line text:
```
Projects/api-spec.md
  L12: ## API Design Principles
  L45: The API design follows REST conventions.

Notes/meeting-2026-03-15.md
  L8: Discussed API design for the new endpoints.
```

---

## Folders

### create_folder

Create a new folder in the vault. Intermediate directories are created automatically.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Relative folder path to create |

**Example**: `create_folder({ path: "Projects/2026/Q1" })`

### delete_folder

Move a folder and everything in it to Noteriv's trash, where it can be restored like a note. Bookmarks of the folder and of anything in it are removed. The vault itself cannot be deleted, and a file is refused; use `delete_note`.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Relative folder path to delete |

**Example**: `delete_folder({ path: "Archive/2024" })`

Before `noteriv-mcp` 1.1.0 this deleted the folder for good.

---

## Trash

### list_trash

List what is in Noteriv's trash, newest first: an ID for each item, where it was, and when it was deleted. Items that the app deleted are listed as well as the server's, and so are items that older versions put in `.noteriv/trash`.

**Parameters**: None

**Example response**:
```
trash:old-draft.md
  Was: Archive/old-draft.md
  Deleted: 2026-12-19T13:06:40.235Z

trash:2024
  Was: Archive/2024 (folder)
  Deleted: 2026-12-18T09:12:03.511Z
```

### restore_from_trash

Put an item from the trash back where it was. If a file or folder of that name is there now, it is kept and the restored one gets a number, as in the app: `Plan.md` comes back as `Plan 1.md`.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `id` | string | Yes | The ID from `list_trash` |

**Example**: `restore_from_trash({ id: "trash:old-draft.md" })`

**Returns**: `Restored: Archive/old-draft.md`

---

## Properties

A note's properties are its YAML frontmatter, the block between `---` lines at the top, shown in the app's Properties panel.

### get_properties

Read a note's properties as JSON.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Relative path to the note |

**Example response**:
```json
{
  "status": "active",
  "tags": ["project", "work"],
  "due": "2026-04-01"
}
```

Returns an error if the properties are not valid YAML.

### set_property

Set one property. The value can be text, a number, `true` or `false`, a list, or `null`. The other properties and the note's text stay as they are, and a note without properties gets them. A note whose properties are not valid YAML is left alone and an error is returned.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Relative path to the note |
| `key` | string | Yes | Property name |
| `value` | any | Yes | The value, as JSON |

**Example**: `set_property({ path: "Projects/alpha.md", key: "tags", value: ["project", "q1"] })`

### delete_property

Remove one property from a note.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Relative path to the note |
| `key` | string | Yes | Property name |

**Example**: `delete_property({ path: "Projects/alpha.md", key: "due" })`

---

## Bookmarks

The server reads and writes the same bookmarks as the app's Bookmarks pane, kept in the vault's `.noteriv/bookmarks.json`. With **Keep note bookmarks in the notes** on, a note with `favorite: true` counts as bookmarked too, and adding or removing a note's bookmark writes its `favorite` property, as in the app.

::: warning Change bookmarks while the app is closed
The app reads the bookmarks when it starts. While it is open, a bookmark the server adds or removes does not show in the Bookmarks pane, and the app's next bookmark change writes its own list over it. Change bookmarks through the server while the app is closed, or restart the app before you change bookmarks in it.
:::

### list_bookmarks

List the vault's bookmarks, as the Bookmarks pane shows them.

**Parameters**: None

**Example response**:
```
file: Projects/roadmap.md
folder: Projects
heading: Projects/roadmap.md#Milestones
search: tag:#work
```

### add_bookmark

Bookmark a note, file or folder, a heading in a note, or a search. A bookmark that is there already is not added again.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | No | A note, file or folder |
| `heading` | string | No | A heading in that note |
| `query` | string | No | A search to bookmark, instead of a path |

**Examples**: `add_bookmark({ path: "Projects/roadmap.md" })`, `add_bookmark({ path: "Projects/roadmap.md", heading: "Milestones" })`, `add_bookmark({ query: "tag:#work" })`

### remove_bookmark

Remove a bookmark. It takes the same parameters as `add_bookmark`. With **Keep note bookmarks in the notes** on, a note that has `favorite: true` gets `favorite: false`.

---

## Knowledge Graph

### get_tags

List all `#tags` found across all notes in the vault, along with the notes that use each tag. Tags are sorted by frequency (most-used first). Up to 5 file paths are shown per tag. As in the app's Tags pane, a `#` in a heading, in code or in a link is not a tag.

**Parameters**: None

**Example response**:
```
#project (8): Projects/alpha.md, Projects/beta.md, Notes/planning.md, ...
#meeting (5): Daily/2026-03-15.md, Daily/2026-03-16.md, Notes/standup.md, ...
#idea (3): Inbox/feature-x.md, Inbox/research.md, Ideas/brainstorm.md
```

### get_backlinks

Find all notes that link to a given note. This is the inverse of `get_outgoing_links`: it answers "who links to this note?" Wiki links (`[[react-hooks]]`, `[[react-hooks|text]]`, `[[react-hooks#Heading]]`), embeds (`![[react-hooks]]`) and markdown links (`[text](react-hooks.md)`) all count, and they are resolved the way the app resolves them, so a link to a name that two notes share points at the same note as in the app. Links in code are not links. Files matched by **Excluded files** are left out.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Relative path to the target note |

**Example**: `get_backlinks({ path: "Concepts/react-hooks.md" })`

**Example response**:
```
Daily/2026-03-15.md (line 12)
Projects/frontend.md (line 3)
```

### get_outgoing_links

List the links in a note and the file each one points at, resolved the way the app resolves them. A link to a note that does not exist yet says so. Web links are not listed.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Relative path to the source note |

**Example**: `get_outgoing_links({ path: "Projects/roadmap.md" })`

**Example response**:
```
milestones → Projects/milestones.md
team → People/team.md
timeline (no such file yet)
```

### list_tasks

List the task checkboxes (`- [ ]` and `- [x]`) in the vault, in a folder, or in one note, with the note and line of each. Tasks in code blocks are left out. When the whole vault is listed, files matched by **Excluded files** are left out. At most 500 tasks are listed.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | No | A note or folder (omit for the entire vault) |
| `include_done` | boolean | No | Also list ticked tasks (default: false) |

**Example**: `list_tasks({ path: "Projects" })`

**Example response**:
```
Projects/alpha.md:4 [ ] Write tests
Projects/alpha.md:5   [ ] Cover the login page
Projects/beta.md:9 [ ] Fix login bug @due(2026-04-01)
```

---

## Stats & Meta

### get_vault_stats

Get aggregate statistics for the active vault.

**Parameters**: None

**Example response**:
```
Vault: /home/user/notes
Notes: 247
Words: 89,432
Characters: 512,876
```

### get_note_info

Get detailed metadata about a specific note: its properties, word count, line count, tags and the names it links to.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `path` | string | Yes | Relative path to the note |

**Example**: `get_note_info({ path: "Projects/roadmap.md" })`

**Example response**:
```
Path: Projects/roadmap.md
Words: 342
Lines: 48
Tags: #project, #roadmap
Links: milestones, team, timeline
Properties:
  title: Project Roadmap
  status: active
  due: 2026-06-30
```

---

## Daily Notes

### create_daily_note

Create a daily note, for today or another day, or return the one that is there. It goes in the app's daily notes folder (`Daily` unless you changed it) as `YYYY-MM-DD.md`, and it is made from the app's daily note template when one is set, including a template named by the day, such as `Templates/{{dddd}}` for a template per weekday. If the template is not found, the note is made without it and the result says so.

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `date` | string | No | The day, as `YYYY-MM-DD` (default: today) |
| `content` | string | No | Without a template, the whole note (default `# YYYY-MM-DD`); with one, text added after the template's |

**Example**: `create_daily_note({ content: "## Tasks\n\n- [ ] Write documentation\n- [ ] Review PRs" })`

**Returns**: Confirmation that the note was created, or the full content of the existing note if there is one for that day.

### get_recent_daily_notes

List the most recent daily notes. Looks for files matching the `YYYY-MM-DD.md` pattern in the app's daily notes folder, sorted by date (newest first).

**Parameters**:

| Parameter | Type | Required | Description |
|---|---|---|---|
| `count` | number | No | Number of notes to return (default: 7) |

**Example**: `get_recent_daily_notes({ count: 14 })`

**Returns**: Newline-separated list of daily note paths:
```
Daily/2026-03-20.md
Daily/2026-03-19.md
Daily/2026-03-18.md
Daily/2026-03-17.md
Daily/2026-03-16.md
Daily/2026-03-15.md
Daily/2026-03-14.md
```
