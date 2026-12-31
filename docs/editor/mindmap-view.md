---
title: Mindmap View
order: 5.5
---

# Mindmap View

The Mindmap view draws a note's headings as a map (since 4.11.0). The note is in the middle of the left side, its headings branch off to the right, and each heading's own headings branch off from it. It is made from the note as it is: there is nothing to set up and nothing extra is saved in the note.

## Switching to the Mindmap View

| How | |
|---|---|
| **Mindmap** in the title bar | Beside Live, Preview, Source and Split |
| **Toggle Mindmap** in the command palette | Runs again to go back to Live. It has no default shortcut. You can give it one in Settings > Shortcuts |
| **Default Mode: Mindmap** in the note's right-click menu | This note always opens as a map |

`Ctrl+E` goes through Live, Preview and Source and leaves the Mindmap view out. From the map it goes to Live.

## Reading a Section

Click a heading to read the text under it in a pop-up. Click the note's own box to read what comes before the first heading. Links in the pop-up open.

The pop-up is for reading. To write, click **Open in note**: the note opens in Live mode at that heading.

## Moving Around

- **Drag** the map to move it.
- **Scroll the mouse wheel** to zoom in and out where the pointer is. The buttons in the corner zoom too, and **Fit** shows the whole map.
- **Fold a branch** with the round button at its heading. A folded branch shows how many headings are in it. **Fold All** and **Unfold All** in the command palette work on the whole map.
- **The outline** and search take you to a heading: the map moves to it and marks it.

A note's map is as you left it when you come back to it, until you close Noteriv.

## Beside the Text

To see the map while you write, open the same note [to the side](./split-editor.md). The map follows as you type.

## Limits

- The map shows headings only. Lists and other text are in the pop-up.
- A note without headings has no map to show. Add a heading with `#` first.
- A [board](../views/board-view.md) stays a board, and an [HTML file](../views/html-files.md) has only Preview and Source.
- The map is not an editor: headings cannot be moved or renamed in it.
