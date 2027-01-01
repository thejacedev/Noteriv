---
title: Interface
order: 5
---

# Interface

Noteriv's desktop interface is designed around a keyboard-driven workflow with a clean, distraction-free layout. Every element has a purpose, and most can be hidden when you need to focus on writing. This guide explains each part of the UI.

## Layout overview

The interface is divided into five main areas, arranged from top to bottom and left to right:

```
┌──────────────────────────────────────────────────────────┐
│  Title Bar (vault name, tabs, view mode, window controls)│
├────────────┬─────────────────────────────────────────────┤
│            │                                             │
│  Sidebar   │              Editor Area                    │
│  (file     │         (markdown editor or                 │
│   tree,    │          special views)                     │
│   panels)  │                                             │
│            │                                             │
│            │                                             │
├────────────┴─────────────────────────────────────────────┤
│  Status Bar (word count, file info, sync status)         │
└──────────────────────────────────────────────────────────┘
```

## Title bar

The title bar runs across the top of the window and contains three functional areas: the vault switcher, the tab bar, and the control buttons.

### Vault switcher

In the top-left corner, the current vault name is displayed. Clicking it opens a dropdown that lists all your vaults. From here you can:

- Switch to a different vault by clicking its name.
- See the file path for each vault.
- Give a vault [an icon](./vaults.md#a-vault-s-icon) (click the smiley, since 4.13.0).
- Access git settings for vaults with a remote configured (click the git icon).
- Remove a vault from Noteriv (click the X button).
- Create a new vault (click "New vault" at the bottom).

### Tab bar

Open files appear as tabs in the title bar, similar to a web browser or code editor. Tabs show the filename and a dot indicator when the file has unsaved changes.

- **Click** a tab to switch to that file. A note you come back to is where you left it, with the cursor where it was, and a note you open for the first time starts at its top (since 4.10.0; before that a note opened as far down as the one before it).
- **Middle-click** or click the X to close a tab. On Linux, a middle click pastes the selected text only where you click: up to 3.4.0, middle-clicking a tab also pasted it into the note that had the cursor.
- **Drag** tabs to reorder them.
- **Right-click** a tab for a context menu with additional options:
  - Close tab, close other tabs, close all tabs, close tabs to the right.
  - Pin/unpin the tab (pinned tabs cannot be accidentally closed and appear first). `Ctrl+Shift+A` does the same for the tab in front; up to 4.3.0 that was `Ctrl+Shift+T`.
  - Open in split editor (side-by-side view).
  - Reveal in sidebar (highlights the file in the file tree).
  - Copy file path to clipboard.
- **Rest the pointer** on a tab to see what is in it, with [Preview on hover](../features/file-list.md#preview-on-hover) on (since 4.13.0).

Pinned tabs are visually distinguished and always stay at the left end of the tab bar. They persist across sessions and are protected from "Close All" and "Close Other" operations.

**Undo Close Tab** (`Ctrl+Shift+T`, since 4.4.0) brings back the tab you closed last, in the place it had, as a browser does. Press it again for the one before. It remembers the last 20 tabs closed in the vault you are in; a note that was deleted or moved since is passed over, and one you opened again yourself is skipped. Tabs closed together with **Close All** or **Close Others** come back one at a time, each in its place.

### Opening notes in the current tab

**Open notes in** (Settings > General, since 4.3.0) sets where a note opens when you click it in the file list, follow a link, pick it in Quick Open or a search, or make a new one:

- **A new tab** (the default) opens a tab for it, as before.
- **The current tab** opens it in place of the note in front, so you keep one tab as you move from note to note. This goes well with **Hide the tab bar with one tab**.

In the current tab, the note you leave is closed as closing its tab would close it. With auto-save on, its changes are saved first; with auto-save off, you are asked whether to save them, and **Cancel** keeps you on that note. A pinned tab is never replaced: the note opens in a new tab beside it. A note already open in a tab is switched to, not opened again.

Some things always open a new tab: a middle click on a file, a bookmark, a folder with a note or a day in the calendar, **Open in New Tab** in a note's right-click menu, the **+** button in the tab bar, and **Open copy** on a sync conflict, so the two versions sit side by side. **Open in Current Tab** in the same menu always opens the note in place of the one in front, even with **Open notes in** set to **A new tab** (since 4.4.0).

**Hide the tab bar with one tab** (Settings > Appearance, off by default, added in 4.2.0) leaves the tab bar out while fewer than two tabs are open, so the note gets the room, and shows it again as soon as a second tab opens. While it is hidden, `Ctrl+W` closes the note and `Ctrl+N` starts a new one; the tab's right-click menu, pinning and the **+** button come back with the tab bar.

### Closing tabs with unsaved changes

When you close a note that has unsaved changes, Noteriv asks what to do with them:

- **Save** saves the note, then closes the tab. It saves the way `Ctrl+S` does: a table of contents in the note is brought up to date, the version it replaces is kept in [File Recovery](../features/file-recovery.md), and "sync on save" runs if you have it on.
- **Discard Changes** closes the tab and drops the changes.
- **Cancel**, `Escape` or a click beside the dialog keeps the tab open.

Save has focus when the dialog opens, so `Enter` saves. `Tab` and `Shift+Tab` move between the buttons. The Save button is there from 3.3.1 on; before, the dialog had only Cancel and Discard Changes.

Closing several tabs at once (Close All Tabs, Close Other Tabs, Close Tabs to the Right) asks once, about every note among them with unsaved changes, and the button reads **Save All**.

If a note changed on disk after you opened it, Save first asks whether to overwrite the version on disk. If a note is not saved, because you said no there or because it could not be written, no tab is closed and the status bar names the note.

#### Closing the window

Closing the Noteriv window asks the same question about every open note with unsaved changes, pinned tabs included. This counts the close button in the title bar, closing the window from your desktop (for example `Alt+F4`, or the window's entry in the taskbar), **File > Exit** in the menu bar on Windows and **Quit Noteriv** (`Cmd+Q`) on macOS. Save saves them and then closes Noteriv; if "sync on save" is on, Noteriv waits for that sync to finish before it closes. Discard Changes closes Noteriv without saving them. Cancel keeps Noteriv open. With nothing unsaved, the window closes at once.

A note in a [window of its own](../features/pop-out-windows.md) saves what you typed before that window closes, also when it closes because the main window was closed. If that save is refused, because the note changed elsewhere or is gone, the window stays open and says why.

Installing an [update](./installation.md#auto-updater) from Settings asks the same question before Noteriv restarts. Up to 3.4.0 the window closed, and the update restarted Noteriv, straight away, and unsaved changes were lost.

### View mode buttons

To the right of the tabs, these buttons let you switch the editor view mode:

- **Live** -- Rendered preview as you type (the default).
- **Source** -- Raw markdown with syntax highlighting.
- **Preview** -- Read-only rendered output.
- **Split** -- The note's text on the left and the finished note on the right (since 4.10.0). See [Split View](../editor/split-view.md).
- **Mindmap** -- The note's headings as a map (since 4.11.0). See [Mindmap View](../editor/mindmap-view.md).

An HTML file has only Preview and Source. See [HTML Files](../views/html-files.md). The buttons are not there while no file is open, or while the file in front has no such modes, for example a canvas or a PDF (since 4.13.0).

The current mode is highlighted. Press `Ctrl+E` to cycle between Live, Preview and Source, or click the button directly. You can also right-click in the editor to set a per-file default mode that persists across restarts.

### Panel buttons in the title bar

The buttons for the Version history, Outline, Note properties, Tags, Bookmarks, Calendar, Trash and AI chat panels are in the ribbon on the left edge of the window. To have them at the right of the title bar, near the panels they open, switch on **Panel buttons in the title bar** in Settings > Appearance (off by default, since 4.6.0). The view mode buttons then move to the middle of the title bar. A lit button means its panel is open.

Version history, Outline and Note properties are about the file in front, so their buttons and panels are not there while no file is open (since 4.13.0).

### Window controls

On the far right of the title bar, you find the settings gear icon and the standard window controls (minimize, maximize/restore, close). On macOS, window controls appear on the left side following platform conventions.

### Window size and position

Since 4.8.0, the window opens with the size and place it had when you closed it, and maximized if it was. If the screen it was on is no longer connected, the window opens on one that is. Pop-out windows and full screen are not remembered. On Linux with Wayland, apps cannot choose their place, so there only the size and whether it was maximized come back. The AppImage runs through X11 and does get its place back.

### Tray icon

Switch on **Tray icon** in Settings > General (off by default, since 4.13.0) to have a Noteriv icon in the system tray. Its menu has:

- **Hide to Tray**, which takes the window off the screen and the taskbar while Noteriv keeps running, with sync going on. While it is hidden the row is **Open Noteriv**, which brings it back. Starting Noteriv again brings it back too.
- **New Note** and **Settings…**, which bring the window back first.
- **Quit Noteriv**. Closing the window with its own button quits as before, too.

On Windows a click on the icon opens Noteriv, and a right-click opens the menu.

On Linux the desktop decides whether there is a tray. KDE Plasma, Cinnamon, XFCE and others have one, GNOME only with an extension such as AppIndicator Support. The icon also needs the library `libayatana-appindicator`. The AppImage brings it along; if it is missing, Noteriv says so when you switch the icon on.

## Sidebar

The sidebar occupies the left side of the window. Drag its right edge to change its width (double-click the edge to go back to 250px). Toggle it with `Ctrl+B`. When collapsed, the full width is given to the editor area. The panels on the right of the note have a left edge to drag too (since 4.14.0): double-click it for the panel's first width, or press Tab to reach it and use the arrow keys. Each panel keeps its own width.

### File tree

The primary sidebar content is the file tree, which shows all files and folders in your vault. Files and folders are displayed in a hierarchical structure that mirrors the vault's folder layout on disk.

- **Click** a file to open it in a new tab (or switch to its existing tab). With **Open notes in** set to **The current tab**, it takes the place of the note in front instead: see [Opening notes in the current tab](#opening-notes-in-the-current-tab).
- **Middle-click** a file to open it in a new tab, whatever **Open notes in** says (since 4.3.0). On Linux this does not paste the selected text anywhere. A middle click on a folder that has a [folder note](../features/file-list.md#folder-notes) opens the note in a new tab (since 4.4.0).
- **Right-click** a note and choose **Open Note > Open in New Tab** or **Open Note > Open in Current Tab** to open it there whatever **Open notes in** says, **Open to the Side** to read it next to the note in front (since 4.5.0), or **Duplicate** to make a copy of it (since 4.4.0). See [Opening and Copying a Note](../features/file-list.md#opening-and-copying-a-note).
- **Double-click** the empty part of the list to make a new note (since 4.6.0).
- **Click** a folder to expand or collapse it.
- **Drag files** between folders to move them, or right-click one and pick **Move to Folder** (since 4.13.0).
- **Drag files** within a folder to reorder them. The custom sort order is saved per-vault.
- **Sort** the list by name, modified time or created time with the sort button in the sidebar header, and close every folder with the collapse button beside it. See [File List](../features/file-list.md).
- **Right-click** for a context menu with options to create, rename, delete, move to trash, copy path, [export as .zip](../features/export-zip.md), and more.
- **Ctrl+Click** to select multiple files. **Shift+Click** to select a range. With multiple files selected, right-click to merge them into one note, delete them, or move them in bulk.

The file tree automatically refreshes when files are changed externally, such as by the MCP server, a git sync, or another application editing files in the vault directory.

### Sidebar panels

Several panels can appear in the sidebar area, toggled via keyboard shortcuts or the command palette:

- **Bookmarks panel** -- Shows your bookmarked notes, folders, searches and headings, in groups if you make them. It is shown whenever the vault has a bookmark. `Ctrl+Shift+B` bookmarks the current note. See [Bookmarks](../features/bookmarks.md).
- **Version history panel** -- Lists the earlier versions of the current note: its saves, and its Git commits. Click one to see what has changed since, and to restore it. Open it with the clock button in the ribbon or the "Toggle Version History" command (since 4.8.0). See [Version History Panel](../features/note-history.md#version-history-panel).
- **Outline panel** -- Displays a table of contents generated from headings in the current note. Click a heading to jump to it, in every view mode (up to 4.5.0 not in preview mode). The heading you are at is marked as you move through the note (since 4.6.0). Toggle with the outline button in the ribbon (since 4.6.0) or `Ctrl+Shift+O`.
- **Links panel** -- Lists the notes that link to the current note, the notes that mention it without linking, the notes it links to, and possible links. Open it with the "Toggle Backlinks" command. See [Links Panel](../features/wiki-links.md#links-panel).
- **Footnotes panel** -- Lists the footnotes of the current note. Click one to jump to it. Open it with the "Toggle Footnotes" command. See [Footnotes](../features/footnotes.md).
- **Tag pane** -- Shows all tags used across your vault in a hierarchical tree. Click a tag to see all notes that use it.
- **All properties panel** -- Lists every property used in the vault, with its type and the number of notes that have it. Open it with the "Toggle All Properties" command. See [Properties](../features/properties.md#all-properties-panel).
- **Note properties panel** -- Shows the open note's properties beside it, in place of the editor above the note. Open it with the properties button in the ribbon or the "Toggle Note Properties" command. See [Properties](../features/properties.md#note-properties-panel).
- **Calendar** -- A month of the vault: daily notes and due tasks as dots, a click opens a day's daily note, and the day's notes and tasks are listed below. Open it with the calendar button in the ribbon or the "Toggle Calendar" command. See [Daily Notes](../features/daily-notes.md#calendar).
- **AI chat** -- A chat with an AI model of your own choice and key (since 4.7.0). Its button is in the ribbon once you have chosen a provider in Settings > AI. See [AI Chat](../features/ai-chat.md).
- **Trash panel** -- Lists what you deleted, newest first, with a button to put it back where it was and one to delete it for good. Files and folders deleted in Noteriv are kept for 30 days, in the vault's `.trash/` folder. Open it with the bin button in the ribbon or the "Toggle Trash" command (a panel since 4.13.0; before that it was a window in front of the note). See [Deleted Files](../features/file-settings.md#deleted-files).

## Editor area

The editor area is the central workspace where you write and read your notes. It uses CodeMirror 6 as the editing engine, providing fast, responsive text editing with full markdown support.

### Inline title

The name of the open note is shown above its text. Click it to rename the note.

To leave it out, switch off **Show inline title** in Settings > Appearance (on by default, since 4.6.0). The note then starts with its toolbar, or in Preview mode with its properties or its text. While the title is hidden:

- Rename a note with a right-click in the file list.
- The note's name is still in the title bar at the top of the window, on its tab and in the file list.
- With [note icons](../features/file-list.md#note-icons) on, the icon shows in the file list and on the tab only.

### Editor features

- **Syntax highlighting** in source mode for markdown elements, code blocks, frontmatter, and more.
- **Live rendering** in live mode, where markdown is rendered inline as you type.
- **Formatting toolbar** at the top of the editor with buttons for bold, italic, headings, links, lists, code, tables, and horizontal rules.
- **Auto-save** at configurable intervals (10 seconds, 30 seconds, 1 minute, or 5 minutes). Manual save with `Ctrl+S`.
- **Spell check** toggled on or off in settings.
- **[Vim mode](../editor/vim-mode.md)** for users who prefer Vim's keys (since 4.8.0). Switch it on in Settings > Editor.
- **[Text direction](../editor/text-direction.md)** from right to left, for one note or for all of them (since 4.8.0).
- **[Dragging blocks](../editor/live-mode.md#moving-blocks)** to put the parts of a note in another order, in live mode (since 4.8.0).
- **Focus mode** (`Ctrl+Shift+D`) dims all lines except the one you are currently editing, helping you concentrate on the active sentence or paragraph.
- **Slash commands** -- Type `/` at the start of a line to open a menu of quick insertions: headings, lists, code blocks, callouts, tables, and more.

### Split editor

The split editor shows two notes side by side, so you can read one while you write the other. Right-click a note in the file list and choose **Open to the Side** (since 4.5.0), or right-click a tab and choose **Open in Split**. See [Split Editor](../editor/split-editor.md).

Press `Ctrl+Shift+\` to close the split and return to a single pane.

### With no file open

When no file is open, the editor area lists where you can go next, each with its shortcut (since 4.8.0; up to 4.7.0 it only offered a new note):

- **New note** (`Ctrl+N`)
- **Search** (`Ctrl+P`), which opens [Quick Open](../features/search.md#quick-open)
- **Recent notes** (`Ctrl+J`), the files you last opened in this vault
- **Daily note** (`Ctrl+D`)

If you change one of these shortcuts in Settings > Shortcuts, the new one is shown. With no vault open, the list offers to open a file or a folder instead.

#### Pinned notes

The home screen can show notes you want to have at hand, as sticky notes (since 4.13.0). Switch on **Pinned notes on the home screen** in Settings > General (off by default). Then right-click a note in the file list, or its tab, and pick **Pin to Home Screen**. The command **Pin or Unpin Note on Home Screen** does the same for the open note, and switches the setting on.

On the home screen:

- **Drag** a sticky note by its top edge to move it, and by its lower right corner to change its size.
- **Double-click** it, or click the arrow, to open the note. A link in it opens as it does in a note.
- **Pick a color** with the dots that show at the bottom while the pointer is on it. The E-Ink themes have none.
- **Click the X** to take it off the home screen. The note itself stays.

The sticky notes show the notes as they are now, and follow a note you rename or move. New note, Search, Recent notes and Daily note are in a row below them. Which notes are pinned, and where, is kept in the vault, in `.noteriv/pinned-notes.json`.

This is not the same as [pinning a tab](#tab-bar), which keeps the tab from being closed.

### Special views

Some file types and features open specialized views in the editor area instead of the standard markdown editor:

- **Canvas / Whiteboard** -- `.canvas` files open an infinite canvas where you can place text nodes, sticky notes, images, drawings, and connect them with edges.
- **Board view** -- `.board.md` files (or notes with `board: true` frontmatter) open as a drag-and-drop task board with columns and cards.
- **Drawing editor** -- `.drawing` files open a drawing canvas with pencil, shapes, arrows, text, and eraser tools.
- **PDF viewer** -- PDF files open with inline annotation tools (highlight, underline, note).
- **3D viewer** -- 3D models and Roblox files open in a view you can turn and zoom (since 4.5.0). See [3D Viewer](../views/3d-viewer.md).
- **Graph view** (`Ctrl+G`) -- An interactive force-directed graph showing how notes connect through wiki-links.
- **Slide presentation** -- Present any note as slides, split by `---` horizontal rules.
- **Web page reader** -- The "Open the Web Page Reader" command shows the readable article of a web page in place of the tab in front, and can save it as a note. It is a reader, not a browser: the page is never run. See [Web Page Reader](../features/web-reader.md).

## Status bar

The status bar runs along the bottom of the window and shows contextual information:

- **View mode** -- Live, Preview, Source, Split or Mindmap.
- **Vault name and file path** of the current note.
- **Short messages**, such as how many links a rename updated.
- **Save state** -- Whether the current note is saved, has unsaved changes, or changed on disk.
- **Sync status** -- Shows whether the vault is synced, syncing, or has pending changes. Shown when sync is set up.
- **Vim mode** -- The mode Vim's keys are in, while [Vim mode](../editor/vim-mode.md) is on (since 4.8.0).
- **Text direction** -- **LTR** or **RTL**, for a note with right-to-left text. Click it to turn the note around (since 4.8.0). See [Text Direction](../editor/text-direction.md).
- **Word count, line count and character count** for the current note. See [Word Count](../editor/index.md#word-count).

## Overlays and modals

Several UI elements appear as overlays on top of the main interface:

- **Quick open** (`Ctrl+P`) -- A search dialog for fuzzy-finding files by name across the vault.
- **Recent notes** (`Ctrl+J`) -- The files you last opened in the vault, the newest first (since 4.8.0).
- **Command palette** (`Ctrl+Shift+P`) -- A searchable list of all available commands, grouped by category, with their keyboard shortcuts shown. Recently used commands appear at the top.
- **Settings modal** (`Ctrl+,`) -- A multi-section settings panel covering editor preferences, appearance, sync configuration, hotkey customization, and more.
- **Template picker** (`Ctrl+T`) -- Browse and insert note templates.
- **Vault search** (`Ctrl+Shift+F`) -- Full-text search across all notes in the vault.
- **Find in file** (`Ctrl+F`) -- Search and replace within the current note.

## Zen mode

Press `Ctrl+Shift+E` to enter zen mode. This hides the title bar, sidebar, and status bar, leaving only the editor in a centered, distraction-free layout. Press `Ctrl+Shift+E` again to exit zen mode.

Zen mode pairs well with focus mode (`Ctrl+Shift+D`) for a completely immersive writing experience.

## Fullscreen

Press `F11` to toggle fullscreen mode. This expands Noteriv to fill your entire screen, hiding the operating system's title bar and taskbar. Press `F11` again to return to windowed mode. `Esc` does not leave full screen.

Since 4.4.0, `F11` asks the window manager for full screen, as **View > Toggle Full Screen** does. Up to 4.3.0 it used the page's own full screen, and in the Linux AppImage that never went full screen and closed Noteriv about ten seconds later.

## Customizing the interface

You can adjust many aspects of the interface from Settings (`Ctrl+,`):

- **Language** (General) -- English (the default), German, Spanish, French, Japanese, Brazilian Portuguese, Simplified Chinese, or the system's. Only part of the app is translated so far; the rest stays in English. Plugins can have their own translations. Since 4.14.0. To help, see [Translate the desktop interface](../contributing.md#translate-the-desktop-interface).
- **Interface zoom** (Appearance) -- The size of the whole app: sidebar, tabs, notes and dialogs, from 50% to 300%. A pop-out window takes the zoom the app has when it opens. `Ctrl+=` (or `Ctrl++`) zooms in, `Ctrl+-` zooms out and `Ctrl+0` goes back to 100% (`Cmd` on macOS); the status bar shows the new level. The level is saved and comes back at the next start. Use it when the app is too small on a large or high-resolution screen. Since 4.0.0.
- **Hide the tab bar with one tab** (Appearance) -- Leave the tab bar out until a second tab opens. Off by default. See [Tab bar](#tab-bar).
- **Show inline title** (Appearance) -- The note's name above its text. On by default, since 4.6.0. See [Inline title](#inline-title).
- **Hide properties in notes** (Appearance) -- Whether the properties above a note's text are shown: hidden while the Note properties panel shows them (the default), always hidden, or never hidden. Since 4.7.0. See [Hiding the Properties in Notes](../features/properties.md#hiding-the-properties-in-notes).
- **Open notes in** (General) -- A new tab, or the current tab. A new tab by default. See [Opening notes in the current tab](#opening-notes-in-the-current-tab).
- **Font size** (Editor) -- The editor's font size from 11px to 24px. `Ctrl+Shift+.` makes it larger, `Ctrl+Shift+,` smaller and `Ctrl+Shift+0` goes back to 15px (`Cmd` on macOS, since 4.14.0), or set it here. Up to 3.4.0 `Ctrl++` and `Ctrl+-` changed this font size; since 4.0.0 they zoom the whole app instead.
- **Line height** -- From 1.2 to 2.0.
- **Interface font** -- The font of everything around the notes: Inter (the default), the system font, or a serif. Since 4.14.0.
- **Text font** -- The font for note text in Live and Preview: Inter (the default), the system font, a serif, or the code font if you prefer monospace throughout.
- **Code font** -- The monospace font for Source mode and for code inside notes: JetBrains Mono (the default), the system monospace, or Fira Code, Cascadia Code, Source Code Pro and SF Mono when your computer has them.
- **Emoji font** -- A color emoji font from the vault, in place of the computer's own. Since 4.14.0.

Since 4.14.0 these lists also show the fonts in the vault's own fonts folder, take the name of any font on your computer, and can have fallback fonts. A note can name its own font in its properties. See [Fonts](../themes/fonts.md).

Inter and JetBrains Mono come with the app since 3.0.7, so notes look the same on every computer. Up to 3.0.6 the app only named these fonts and note text was monospace everywhere; on a computer without them it fell back to the system's default monospace.

- **Tab size** -- 2, 4, or 8 spaces (4 by default). It sets how wide a tab is drawn and how far the `Tab` key indents a line. Up to 3.0.8 the setting had no effect: `Tab` always inserted two spaces.
- **Theme** -- 18 built-in themes (9 dark, 9 light) plus community themes and custom theme creation.
- **Accent color** -- 8 options: Blue, Lavender, Mauve, Pink, Peach, Yellow, Green, Teal.
- **CSS snippets** -- Fine-tune any visual element with custom CSS.

For a complete list of keyboard shortcuts, see the [Keyboard Shortcuts](keyboard-shortcuts.md) guide.
