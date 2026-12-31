---
title: Text Direction
order: 13
---

# Text Direction

A note can run from right to left, for Persian, Arabic, Hebrew and other languages that do (in the desktop app, since 4.8.0). Each note can have its own direction, and a setting decides for the notes that have none.

## For One Note

The direction is a [property](../features/properties.md) of the note:

```yaml
---
direction: rtl
---
```

Write `rtl` for right to left, or `ltr` for left to right. The note turns as soon as the property is there, and it keeps its direction on every computer the vault is synced to.

You don't have to write it yourself:

- **Status bar.** Click **LTR** or **RTL** at the bottom of the window to turn the open note around. The button shows for a note with Persian, Arabic, Hebrew or similar letters in it, for a note that has the property, and for every note while the default is right to left.
- **Command palette.** Run **Toggle Text Direction** (`Ctrl+Shift+P`). It works for every note. You can give it a shortcut of its own in Settings > Shortcuts.

Both write the property into the note, and `Ctrl+Z` takes it back. If the note already uses a `direction` property for something else, such as `direction: north`, it is left as it is.

## For All Notes

**Text direction** in Settings > Editor sets the direction of the notes without a `direction` property: **Left to right** (the default) or **Right to left**.

## What Turns Around

In a note that runs right to left, the text starts at the right in Live, Source and Preview mode, and so do its lists, checkboxes, quotes, callouts, tables, the fold arrows and the note's name above the text. The same goes for the note where it is embedded in another one or on a canvas, in a slide show, in a PDF and as a published page.

These stay left to right in every note:

- Code blocks and `inline code`
- Math
- Web addresses
- The YAML of the properties

The rest of the window, such as the file list and the menus, does not turn around. The phone app shows the property but does not follow it yet.

`Home` and `End` go to the beginning and the end of the line's text, also in a line that mixes both directions, such as a Persian sentence that ends in an English word.
