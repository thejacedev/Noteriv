---
title: Context Menu
order: 9
---

# Context Menu

Right-click inside a note to open its menu. The menu opens at the mouse. Click outside it or press `Escape` to close it; picking an item closes it too.

In two side-by-side notes (the [split editor](./split-editor.md)), the menu acts on the note you right-clicked.

## Cut, Copy, Paste, Delete and Select All

The top of the menu has the usual text items (since 4.0.0):

| Item | What it does |
|---|---|
| **Cut** | Copies the selected text and takes it out of the note (`Ctrl+X`) |
| **Copy** | Copies the selected text (`Ctrl+C`) |
| **Paste** | Pastes the text on the clipboard where the cursor is, over the selection if there is one (`Ctrl+V`) |
| **Delete** | Takes the selected text out of the note without copying it |
| **Select All** | Selects the whole note (`Ctrl+A`) |

On macOS the menu shows `Cmd` in place of `Ctrl`.

Things to know:

- Cut, Copy and Delete are greyed out when nothing is selected. Copy and Cut take the Markdown as it is written: a bold word is copied as `**word**`.
- Paste pastes text. If the clipboard holds only a picture, the status bar says so: press `Ctrl+V` to paste a picture.
- On Linux, Noteriv reads the clipboard for Paste only right after you pick it in the menu, the way it reads it for `Ctrl+V` only right after the keys. If Paste cannot read the clipboard, the status bar says to press `Ctrl+V`.

Up to 3.4.0 the menu had none of these items.

### In Preview Mode {#in-view-mode}

Preview mode is for reading, so of the items above its menu has only **Copy** and **Select All** (since 4.5.0; up to 4.4.0 it had neither). `Ctrl+C` and `Ctrl+A` do the same.

Copy gives the Markdown here too, not the formatted text you see. What Preview mode draws as one piece, such as bold text, a link or a table row, is selected and copied whole. In a code block you can pick out single words, and they are copied as shown. Select All takes the whole note, so what View mode hides is copied with it: the properties at the top and any [comments](./comments.md).

## Default Mode

| Item | What it does |
|---|---|
| **Default Mode: Live** | This note always opens in Live mode |
| **Default Mode: Source** | This note always opens in Source mode |
| **Default Mode: Preview** | This note always opens in Preview mode |
| **Default Mode: Split** | This note always opens in the [Split view](./split-view.md) (since 4.10.0) |
| **Default Mode: Mindmap** | This note always opens as a [map of its headings](./mindmap-view.md) (since 4.11.0) |
| **Clear Default Mode** | This note opens in whatever mode is in use, like any other |

The mode a note has as its default is marked with a check. Picking one also switches the note to that mode now. You can still switch modes after the note opens; the default only says how it opens.

Use it for notes you mostly read (Preview), or for templates whose Markdown you want to see as written (Source). The defaults are kept per vault, in the vault's `.noteriv/workspace.json`, and last across restarts.

## Open in Split

**Open in Split** shows the note in a second pane as well. See [Split Editor](./split-editor.md).

## Knowledge Base

**Analyze for Knowledge Base** sends the note to the [knowledge base](../features/intelligent-knowledge-base.md). With text selected, **Add Selection to Knowledge Base** sends only the selection.

## Focus Mode and Zen Mode

**Focus Mode** and **Zen Mode** turn those modes on. While one is on, its item reads **Exit Focus Mode** or **Exit Zen Mode**. See [Focus Mode](./focus-mode.md).
