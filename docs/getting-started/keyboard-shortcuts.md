---
title: Keyboard Shortcuts
order: 6
---

# Keyboard Shortcuts

Noteriv has over 70 keyboard shortcuts covering file management, navigation, editing, formatting, views, sync, and more. All shortcuts are customizable -- you can rebind any action to a different key combination in Settings.

On macOS, `Ctrl` is replaced by `Cmd` throughout.

## Customizing shortcuts

All shortcuts can be changed in Settings (`Ctrl+,`). Navigate to the Shortcuts section to see every action and its current binding. Click on a shortcut to record a new key combination. Changes take effect immediately and persist across sessions.

A shortcut can use the Space key, such as `Ctrl+Space` or `Shift+Space`. Up to 4.2.0 such a shortcut could be recorded but did nothing when pressed.

If you rebind a shortcut, the command palette and this documentation will reflect your custom binding. To reset a shortcut to its default, clear the binding in Settings.

## File

| Shortcut | Action |
|---|---|
| `Ctrl+S` | Save the current file |
| `Ctrl+Shift+S` | Save as (save to a new location) |
| `Ctrl+N` | Create a new file |
| `Ctrl+Shift+N` | Create a new folder |
| `Ctrl+O` | Open a file from disk |
| `Ctrl+W` | Close the current tab |
| `Ctrl+Shift+W` | Close all tabs |
| `Ctrl+Shift+B` | Toggle bookmark on the current note |
| `Ctrl+Shift+T` | Reopen the tab closed last (Undo Close Tab) |
| `Ctrl+Shift+A` | Pin or unpin the current tab |

### File management details

**Save** writes the current editor content to disk. If auto-save is enabled in Settings, files are saved automatically at the configured interval, but `Ctrl+S` lets you save immediately at any time. If GitHub sync with "sync on save" is enabled, saving also triggers a push to the remote repository. If the note changed on disk after you opened it, Save first asks whether to overwrite the version on disk; the version it replaces is kept in [File Recovery](../features/file-recovery.md). Up to 3.3.0 this question did not wait for the answer, and the note was saved at once.

**Undo Close Tab** (since 4.4.0) brings back the tab closed last, in its place; press it again for the one before. Up to 4.3.0 `Ctrl+Shift+T` pinned and unpinned the tab, which is now `Ctrl+Shift+A`. If you had given `Ctrl+Shift+T` or `Ctrl+Shift+A` to another action yourself, it keeps that action and the new one has no key until you set one in Settings.

**Close tab** closes the active tab. If the file has unsaved changes, you are asked whether to save them, discard them or keep the tab open: see [Closing tabs with unsaved changes](./interface.md#closing-tabs-with-unsaved-changes). Pinned tabs are protected from close operations -- you must unpin them first, or use `Ctrl+W` directly on the pinned tab.

**Bookmark** adds the current note to your bookmarks panel for quick access. Press the same shortcut again to remove the bookmark. Folders, searches and headings can be bookmarked too: see [Bookmarks](../features/bookmarks.md).

**Pin tab** prevents a tab from being closed by "Close All Tabs" or "Close Other Tabs". Pinned tabs are sorted to the left end of the tab bar and persist across sessions.

## Navigation

| Shortcut | Action |
|---|---|
| `Ctrl+P` | Quick open (fuzzy file search) |
| `Ctrl+J` | Recent notes (since 4.8.0) |
| `Ctrl+Shift+P` | Open the command palette |
| `Ctrl+Tab` | Switch to the next tab |
| `Ctrl+Shift+Tab` | Switch to the previous tab |
| `Ctrl+1` to `Ctrl+9` | Go to the first to ninth tab |
| `Ctrl+Alt+1` to `Ctrl+Alt+9` | Switch to the first to ninth vault |
| `Ctrl+D` | Open today's daily note |
| `Ctrl+Shift+R` | Open a random note |

### Navigation details

**Quick open** is a fuzzy file finder that searches across all notes in your vault. Start typing any part of a filename to filter results. It matches against the full file path, so you can type folder names to narrow results. Press Enter to open the selected file.

**Recent notes** lists the last 50 files you opened in this vault, the newest first, without the one that is open now. Type to filter the list. It is kept on this computer and is not synced. If you had already given `Ctrl+J` to another action, it stays with that action, and you can give Recent Notes a key of its own in Settings > Shortcuts.

**Command palette** lists every available action in Noteriv, organized by category (File, Navigation, Search, View, Edit, Formatting, Sync). Each entry shows its keyboard shortcut if one is assigned. Start typing to filter commands. Recently used commands appear at the top of the list when the search field is empty, putting your most frequent actions within easy reach. Commands you pin are listed above them.

**Daily note** opens (or creates) a note for today's date. The note is named with the current date (e.g., `2026-03-20.md`) and placed in the root of your vault or in a configured daily notes folder.

**Tabs by number** (since 4.3.0): `Ctrl+1` goes to the first tab, `Ctrl+2` to the second, and so on up to `Ctrl+9` for the ninth. Tabs are counted as the tab bar shows them, pinned tabs first. `Ctrl+Tab` and `Ctrl+Shift+Tab` go through them in the same order. On Linux `Ctrl+Shift+Tab` did nothing up to 4.2.0.

**Vaults by number** (since 4.3.0): `Ctrl+Alt+1` switches to the first vault in the vault menu, `Ctrl+Alt+2` to the second, and so on. On Windows, Ctrl+Alt is also how AltGr reaches the app, so a key that types a character with AltGr, such as `{` on a German keyboard, still types it. These keys are not given to a key you had already bound to another action; rebind them in Settings if you want them.

**Random note** opens a randomly selected note from your vault. This is useful for rediscovering forgotten ideas or reviewing old notes.

## Search

| Shortcut | Action |
|---|---|
| `Ctrl+F` | Find in the current file |
| `Ctrl+Shift+F` | Search across all notes in the vault |

**Find in file** opens a search bar within the editor for searching and replacing text in the current note. Supports case-sensitive and regex search.

**Find in vault** opens a full-text search dialog that searches across every note in your vault. Results show the matching line with context. Click a result to open the file and jump to the match.

## View

| Shortcut | Action |
|---|---|
| `Ctrl+E` | Toggle view mode (cycles: live, preview, source) |
| `Ctrl+B` | Toggle the sidebar |
| `Ctrl+G` | Open the graph view |
| `Ctrl+Shift+O` | Toggle the outline panel |
| `Ctrl+Shift+D` | Toggle focus mode |
| `Ctrl+Shift+E` | Toggle zen mode |
| `Ctrl+\` | Split editor (open second pane) |
| `Ctrl+Shift+\` | Close split editor |
| `Ctrl+Shift+L` | Toggle lint warnings |
| `F11` | Toggle fullscreen |
| `Ctrl+=` / `Ctrl+-` | Zoom the whole app in or out (since 4.0.0; up to 3.4.0 they changed the editor's font size) |
| `Ctrl+0` | Zoom back to 100% |
| `Ctrl+Shift+.` / `Ctrl+Shift+,` | Make the editor font larger or smaller (since 4.14.0) |
| `Ctrl+Shift+0` | Reset the editor font to 15px (since 4.14.0) |
| `Ctrl+,` | Open Settings |

### View mode details

**Toggle view mode** cycles through the three editor modes:

1. **Live** -- Markdown is rendered inline as you type. This is the default mode and gives you a WYSIWYG-like experience while still editing markdown.
2. **Source** -- Raw markdown with syntax highlighting. All markdown syntax characters are visible. Best for precise formatting control.
3. **Preview** -- Read-only rendered output. The editor cursor is hidden and the content cannot be edited. Best for reading and reviewing.

**Focus mode** dims all lines in the editor except the one containing your cursor. This creates a spotlight effect that helps you concentrate on the sentence you are currently writing. The surrounding context is still visible but at reduced opacity.

**Zen mode** hides the title bar, sidebar, and status bar, leaving only the editor in a centered column. Combined with focus mode, this provides a completely distraction-free writing environment.

**Graph view** opens an interactive force-directed graph that visualizes the connections between your notes through wiki-links. Notes appear as nodes, and links appear as edges. Click a node to open that note. The graph updates in real time as you add or remove links.

**Outline panel** shows a table of contents generated from the headings in the current note. Click any heading to scroll to it. The outline updates as you edit, and the heading you are at is marked (since 4.6.0).

**Split editor** shows the note in front in a second pane as well. To see another note there, right-click it in the file list and choose **Open to the Side**, or right-click its tab and choose **Open in Split**. See [Split Editor](../editor/split-editor.md).

**Lint warnings** shows or hides inline lint markers in the editor. Lint rules check for common markdown issues like broken wiki-links, inconsistent heading levels, and unclosed code blocks.

## Edit

| Shortcut | Action |
|---|---|
| `Ctrl+Z` | Undo |
| `Ctrl+Shift+Z` | Redo |
| `Ctrl+T` | Insert a template |

**Insert template** opens the template picker, which lists all template files in your vault. Select a template to insert its contents at the cursor position. Templates support variables like `{{date}}`, `{{time}}`, `{{title}}`, and more, which are replaced with actual values when inserted.

## Formatting

| Shortcut | Action |
|---|---|
| `Ctrl+I` | Toggle italic on selected text |
| `Ctrl+K` | Add a link, or change the one at the cursor |
| `Ctrl+`` ` | Toggle inline code on selected text |

### Formatting details

**Italic** wraps the selected text in `*asterisks*` (or removes them if already italic). If no text is selected, it inserts a pair of asterisks and places the cursor between them.

**Insert link** opens a dialog that asks for the link's text and its address, with the selected text filled in (since 4.7.0). Up to 4.6.0 it wrote `[text](url)` into the note for you to fill in. See [Adding a Link](../editor/formatting-toolbar.md#adding-a-link).

**Inline code** wraps the selected text in backticks (or removes them if already wrapped). Useful for marking up code references, variable names, or commands inline.

Additional formatting commands are available through the formatting toolbar at the top of the editor and through the command palette. These include bold, strikethrough, headings, images, horizontal rules, code blocks, blockquotes, task lists, and tables. You can bind keyboard shortcuts to any of these from Settings.

## Sync

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+G` | Sync now (push and pull with GitHub) |

**Sync now** triggers an immediate git sync operation. It pulls any remote changes first, then pushes your local changes. The sync status is shown in the status bar. If there are conflicts, Noteriv notifies you so you can resolve them.

Sync also happens automatically in the background if auto-sync is enabled in Settings. The default interval is every 5 minutes, but you can set it to 1, 5, 10, or 30 minutes, or disable it entirely.

## All shortcuts at a glance

Here is every default shortcut in a single table, sorted by category:

| Category | Action | Default Shortcut |
|---|---|---|
| File | Save | `Ctrl+S` |
| File | Save As | `Ctrl+Shift+S` |
| File | New File | `Ctrl+N` |
| File | New Folder | `Ctrl+Shift+N` |
| File | Open File | `Ctrl+O` |
| File | Close Tab | `Ctrl+W` |
| File | Close All Tabs | `Ctrl+Shift+W` |
| File | Toggle Bookmark | `Ctrl+Shift+B` |
| File | Undo Close Tab | `Ctrl+Shift+T` |
| File | Pin/Unpin Tab | `Ctrl+Shift+A` |
| Navigation | Quick Open | `Ctrl+P` |
| Navigation | Command Palette | `Ctrl+Shift+P` |
| Navigation | Next Tab | `Ctrl+Tab` |
| Navigation | Previous Tab | `Ctrl+Shift+Tab` |
| Navigation | Go to Tab 1 to Go to Tab 9 | `Ctrl+1` to `Ctrl+9` |
| Navigation | Switch to Vault 1 to Switch to Vault 9 | `Ctrl+Alt+1` to `Ctrl+Alt+9` |
| Navigation | Open Daily Note | `Ctrl+D` |
| Navigation | Open Random Note | `Ctrl+Shift+R` |
| Search | Find in File | `Ctrl+F` |
| Search | Find in Vault | `Ctrl+Shift+F` |
| View | Toggle View Mode | `Ctrl+E` |
| View | Toggle Split View | -- |
| View | Toggle Mindmap | -- |
| View | Toggle Sidebar | `Ctrl+B` |
| View | Graph View | `Ctrl+G` |
| View | Toggle Outline | `Ctrl+Shift+O` |
| View | Toggle Focus Mode | `Ctrl+Shift+D` |
| View | Zen Mode | `Ctrl+Shift+E` |
| View | Split Editor | `Ctrl+\` |
| View | Close Split | `Ctrl+Shift+\` |
| View | Toggle Lint | `Ctrl+Shift+L` |
| View | Toggle Fullscreen | `F11` |
| View | Zoom In / Zoom Out | `Ctrl+=` / `Ctrl+-` |
| View | Reset Zoom | `Ctrl+0` |
| View | Larger / Smaller Editor Font | `Ctrl+Shift+.` / `Ctrl+Shift+,` |
| View | Reset Editor Font | `Ctrl+Shift+0` |
| View | Settings | `Ctrl+,` |
| Edit | Undo | `Ctrl+Z` |
| Edit | Redo | `Ctrl+Shift+Z` |
| Edit | Insert Template | `Ctrl+T` |
| Formatting | Italic | `Ctrl+I` |
| Formatting | Inline Code | `Ctrl+`` ` |
| Formatting | Insert Link | `Ctrl+K` |
| Sync | Sync Now | `Ctrl+Shift+G` |

## Commands without default shortcuts

Many commands do not have a default keyboard shortcut but can be accessed through the command palette (`Ctrl+Shift+P`) or assigned a shortcut in Settings:

| Action | Description |
|---|---|
| Close Other Tabs | Close all tabs except the active one |
| Delete File | Delete the current file |
| Change Note Icon | Pick an emoji as the [icon](../features/file-list.md#note-icons) of the open note (since 4.13.0) |
| Move File to Another Folder | Pick the [folder](../features/file-list.md#move-to-another-folder) the open file goes to (since 4.13.0) |
| Pin or Unpin Note on Home Screen | Show the open note on the [home screen](./interface.md#pinned-notes), or take it off (since 4.13.0) |
| Bold | Toggle bold formatting |
| Strikethrough | Toggle strikethrough formatting |
| Underline | Toggle underline: `++text++`, or `<u>text</u>` while the Underline setting is off (since 4.8.0) |
| Spoiler | Toggle a [spoiler](../editor/live-mode.md#spoilers), when they are switched on (since 4.8.0) |
| Insert Image | Add an image with the [image dialog](../editor/formatting-toolbar.md#adding-an-image) |
| Horizontal Rule | Insert a `---` separator |
| Code Block | Insert a fenced code block |
| Blockquote | Insert a blockquote |
| Task List | Insert a task list |
| Insert Table | Insert a markdown table |
| Toggle Backlinks | Show or hide the links panel (backlinks, unlinked mentions, outgoing links, possible links) |
| Toggle Tag Pane | Show or hide the tag pane |
| Toggle Bookmarks Pane | Show or hide the bookmarks panel (since 3.2.0) |
| Note Composer | Open the note merge/split tool |
| File Recovery | Browse and restore file snapshots |
| Export as PDF | Export the current note to PDF |
| Export Vault as .zip | Pack the whole vault into a .zip file (since 4.5.0) |
| Audio Recorder | Start the built-in audio recorder |
| Attachment Manager | Browse vault attachments |
| Start Presentation | Present the current note as slides |
| Plugin Manager | Browse and manage plugins |
| CSS Snippets | Manage CSS snippets |
| Toggle Calendar | Show or hide the calendar beside the notes (since 3.3.0; before, Calendar View opened it as a dialog) |
| Toggle AI Chat | Show or hide the AI chat beside the notes (since 4.7.0) |
| New Board | Create a new board file |
| New Drawing | Create a new drawing file |
| Insert TOC | Insert a table of contents |
| Update TOC | Refresh an existing table of contents |
| Insert Dataview | Insert a dataview query block |
| Publish as HTML | Export the note as a standalone web page |
| Flashcard Review | Start a spaced repetition review session |
| Live Collaboration | Start or join a co-editing session |
| New Canvas | Create a new canvas/whiteboard |
| Open PDF | Open a PDF file with annotation tools |
| Export PDF Annotations | Export annotations to markdown |
| Toggle Trash | Show or hide the [Trash panel](./interface.md#sidebar-panels), to restore deleted notes (called **Open Trash** before 4.13.0) |
| Note History | View the change history for the current note |
| Open Local Graph | Open the graph on the current note and the notes around it |
| Bookmark the Heading Under the Cursor | Add or remove a bookmark for the heading the cursor is under |
| Create New Unique Note | Create a note named by the date and time, such as `202611131045` |
| Toggle Footnotes | Show or hide the footnotes panel |
| Reveal the Open Note in the File List | Open the file list at the current note |
| Collapse All Folders | Close every folder in the file list |
| Fold All Headings and Lists | Fold the headings and lists of the current note |
| Unfold All Headings and Lists | Unfold everything that is folded in the current note |
| Add Property to the Open Note | Add a property in the properties editor above the note |
| Toggle All Properties | Show or hide the panel that lists every property in the vault |
| Toggle Note Properties | Show or hide the open note's properties in a side panel (since 3.3.0) |
| Toggle Version History | Show or hide the open note's earlier versions in a side panel (since 4.8.0) |
| Manage Workspace Layouts | Save, load, rename and delete workspace layouts |
| Save Workspace Layout | Save what is on screen over the current layout, or open the layouts window when there is none |
| Create New Base | Create a `.base` file that lists the notes of the vault |
| Import Notes from Another App | Bring in notes from Evernote, Notion, Google Keep and other apps |
| Open the Note in a New Window | Show the current note in a pop-out window |
| Move the Note to a New Window | Show the current note in a pop-out window and close its tab |
| Open the Web Page Reader | Show the web page reader in place of the tab in front |

To bind any of these to a keyboard shortcut, open Settings (`Ctrl+,`), go to the Shortcuts section, find the action, and press the key combination you want to assign.

## Mouse shortcuts in the editor

These are not commands and cannot be rebound:

| Action | Result |
|---|---|
| `Alt+Click` | Add a cursor. See [Multiple Cursors](../editor/multiple-cursors.md) |
| `Shift+Alt` and drag | Select a rectangle, with one selection on each line |
| Click the arrow beside a heading or list item | Fold or unfold it. See [Folding](../editor/folding.md) |
