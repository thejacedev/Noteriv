---
title: Split View
order: 5
---

# Split View

The Split view shows one note twice, side by side: its text on the left, where you write, and the finished note on the right (since 4.10.0). The right half follows as you type.

To see two different notes beside each other, use the [split editor](./split-editor.md) instead.

## Switching to the Split View

| How | |
|---|---|
| **Split** in the title bar | Beside Live, Preview and Source |
| **Toggle Split View** in the command palette | Runs again to go back to Live. It has no default shortcut. You can give it one in Settings > Shortcuts |
| **Default Mode: Split** in the note's right-click menu | This note always opens in the Split view |

`Ctrl+E` goes through Live, Preview and Source and leaves the Split view out. From the Split view it goes to Live.

## The Two Halves

- **The left half** is [Source mode](./source-mode.md): the note's text with line numbers, search, folding and everything else you can do there.
- **The right half** is [Preview mode](./view-mode.md). It is not for typing, but links open and a checkbox can be ticked. The tick is made in the text on the left, so you can undo it there. The note's properties are shown above it, unless you have [hidden them](../features/properties.md).
- **They scroll together.** The half you scroll or type in leads, and the other one goes to the same place in the note.
- **The outline** and the other side panels take you to a place in the text, and the right half follows.

Drag the line between the halves to share the room differently, and double-click it to make them equal again.

## With Another Note to the Side

The right half shows one thing at a time. When you open another note to the side, that note takes the right half, shown finished, and the text of the first note stays on the left. Close it, and the finished first note is back. Clicking **Split** closes it too.

## Limits

- A [board](../views/board-view.md) stays a board. Switch to Source to see its text.
- An [HTML file](../views/html-files.md) has only Preview and Source.
- Pictures, PDFs, canvases and drawings have a view of their own and no text to show beside it.
