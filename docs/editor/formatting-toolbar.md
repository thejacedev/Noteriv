---
title: Formatting Toolbar
order: 8
---

# Formatting Toolbar

The formatting toolbar provides one-click access to common Markdown actions. It appears below the document title and above the editor for Markdown notes in Live and Source modes.

The toolbar is hidden in View mode, Zen mode, and board notes.

## Actions

| Action | Result |
| --- | --- |
| Bold | Wraps the selection in `**...**`, or inserts an empty bold pair. |
| Italic | Wraps the selection in `*...*`, or inserts an empty italic pair. |
| Strikethrough | Wraps the selection in `~~...~~`, or inserts an empty strikethrough pair. |
| Highlight | Opens the highlight colors: Default (the theme's color), Red, Orange, Yellow, Green, Blue and Purple. A color highlights the selection, or changes the color of the highlight the cursor is in. Inside a highlight, **Remove Highlight** takes it away. See [Live Mode](./live-mode#highlights). |
| Inline code | Wraps the selection in backticks, or inserts an empty backtick pair. |
| Link | Opens the [link dialog](#adding-a-link), which asks for the link's text and its address. |
| Image | Inserts Markdown image syntax, using the selection as alt text when present. |
| Quote | Inserts a blockquote prefix or quotes the selected text. |
| Code block | Inserts a fenced code block or wraps the selection in one. |
| Task | Inserts an unchecked task item. |
| Table | Inserts a three-column Markdown table. |
| Rule | Inserts a horizontal rule on its own line. |

Bold, italic, strikethrough, and inline code toggle off when the selection is already wrapped in the same delimiters.

## Adding a Link

The **Link** button, `Ctrl+K` and the command **Insert Link** open a small dialog with two fields (since 4.7.0):

- **Text** is what the note shows. Words you had selected are filled in. Leave it empty to show the address itself.
- **Link** is where it leads: a web address, a mail address, or the path of a note or file such as `Plans/Trip.md`. An address you had selected is filled in here.

Press `Enter` in either field, or click **Add link**. The link is written into the note as `[text](address)`, and the cursor goes after it. `Esc` closes the dialog and leaves the note as it was. `Ctrl+Z` in the note takes the link out again.

With the cursor inside a link that is already there, the dialog opens with its text and address, and **Change** writes them back. A title behind the address, as in `[text](address "title")`, is kept.

You can leave out `https://` for an address that starts with `www.` or ends in a common name such as `.com` or `.org`, and `mailto:` for a mail address: they are added. Spaces and other characters that would break the link are written in their encoded form, such as `%20`.

The dialog works in Live and Source mode. Up to 4.6.0, the button and `Ctrl+K` wrote `[text](url)` into the note for you to fill in.

## Keyboard Access

Toolbar buttons can be reached with `Tab` and activated with `Enter` or `Space`. Hover a button to see its action and any available shortcut. The toolbar keeps focus in the editor after an action, so you can immediately continue typing.
