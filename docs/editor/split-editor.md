---
title: Split Editor
order: 5
---

# Split Editor

The split editor shows two notes side by side in one window, so you can read one while you write the other. Both panes can be edited.

To see one note's text and the finished note beside each other, use the [Split view](./split-view.md).

The left pane is the note in front: the one whose tab is selected, with its title, formatting toolbar and properties above it. The right pane shows one other open note, with its file name and a close button at the top.

## Opening a Split

| How | What opens on the right |
|---|---|
| Right-click a note in the file list and choose **Open to the Side** (since 4.5.0) | That note. The note in front stays where it is |
| Right-click a tab and choose **Open in Split** | That tab's note |
| `Ctrl+\`, the **Split Editor** command, or **Open in Split** in a note's own [right-click menu](./context-menu.md) | The note in front, so both panes show it |

A split has one note on the right. Opening another to the side takes its place; the first keeps its tab.

**Open to the Side** gives the note a tab if it has none. When no note is in front, because nothing is open or a drawing, a canvas, a PDF or the [web reader](../features/web-reader.md) is, it opens the note in a tab of its own instead.

### What Can Be Shown

Notes, [boards](../views/board-view.md) and other text files. A drawing, a canvas, a PDF, a picture, a recording, a 3D model or a base has a view of its own that needs the whole area, so the menus do not offer a split for them. Up to 4.4.0 **Open in Split** was there for them too, and showed an empty note.

While such a file is in front, the split is hidden. It is back when you go to a note's tab.

## Working in Two Panes

- **Typing** goes to the pane you clicked in. When both panes show the same note, a change in one shows in the other as you type.
- **Saving**: `Ctrl+S` saves the note in the pane you are typing in. Up to 4.4.0 it always saved the left one. Auto-save saves both.
- **The right-click menu** acts on the note you right-clicked.
- **Scrolling** is separate in each pane.
- **The view mode** is one for both panes. Live, Source and Preview switch them together. In the [Split view](./split-view.md) the left note is shown as text and the right one finished (since 4.10.0).
- **Opening a note**, from the file list, a link or a search, opens it on the left, also when you click a link on the right.
- **The side panels and the status bar**, such as the outline, the links panel and the word count, go by the note on the left. The properties editor is shown only there too.

## The Divider

Drag the line between the panes to change how the room is shared. Neither pane gets narrower than 200 pixels. Double-click the line to give both the same width again.

## Closing the Split

Press `Ctrl+Shift+\`, run the **Close Split** command, or click the X at the top of the right pane. Up to 4.9.0 the shortcut did nothing on most keyboards. The note keeps its tab. Closing that tab closes the split too.

## What Is Remembered

The split is not kept when Noteriv restarts. To get it back later, save it in a [workspace layout](../features/workspaces.md), which keeps the note on the right along with the open tabs.

## Limits

- There are two panes at most, side by side.
- A tab cannot be dragged into a pane.

To see a note in a window of its own, for example on another screen, use a [pop-out window](../features/pop-out-windows.md).

## Keyboard Reference

| Shortcut | Action |
|---|---|
| `Ctrl+\` | Show the note in front on the right as well |
| `Ctrl+Shift+\` | Close the split |
