---
title: Formatting Toolbar
order: 8
---

# Formatting Toolbar

The formatting toolbar provides one-click access to common Markdown actions. It appears below the document title and above the editor for Markdown notes in Live and Source modes.

The toolbar is hidden in Preview mode, Zen mode, and board notes.

## Where It Is

**Formatting toolbar** in Settings > Editor sets where the buttons are (since 4.13.0):

- **Above the note** (the default) is the toolbar described here.
- **Beside selected text** shows a small toolbar next to the text you select, and nothing while nothing is selected.
- **Both** and **Off** are what they say. The shortcuts and commands work with every choice.

The toolbar beside the text has the buttons that act on selected text: bold, italic, underline, strikethrough, highlight, inline code and link, and spoiler when [spoilers](./live-mode.md#spoilers) are on. It shows when you let go of the mouse, or a moment after you select with the keys. It goes when you click elsewhere or press `Esc`. It works in Live and Source mode, in both notes of a [split editor](./split-editor.md) and in [pop-out windows](../features/pop-out-windows.md), where it has no link button. In code blocks and in the properties at the top of a note it does not show.

## Actions

| Action | Result |
| --- | --- |
| Bold | Wraps the selection in `**...**`, or inserts an empty bold pair. |
| Italic | Wraps the selection in `*...*`, or inserts an empty italic pair. |
| Strikethrough | Wraps the selection in `~~...~~`, or inserts an empty strikethrough pair. |
| Highlight | Opens the highlight colors: Default (yellow), Red, Orange, Yellow, Green, Blue and Purple. A color highlights the selection, or changes the color of the highlight the cursor is in. Inside a highlight, **Remove Highlight** takes it away. See [Live Mode](./live-mode#highlights). |
| Inline code | Wraps the selection in backticks, or inserts an empty backtick pair. |
| Link | Opens the [link dialog](#adding-a-link), which asks for the link's text and its address. |
| Image | Opens the [image dialog](#adding-an-image), which asks for an address or a file. |
| Quote | Inserts a blockquote prefix or quotes the selected text. |
| Code block | Inserts a fenced code block or wraps the selection in one. |
| Task | Inserts an unchecked task item. |
| Table | Inserts a three-column Markdown table. |
| Rule | Inserts a horizontal rule on its own line. |

Bold, italic, strikethrough, and inline code toggle off when the selection is already wrapped in the same delimiters. Spaces at the ends of the selection stay outside them (since 4.13.0), because `**word **` is not bold in Markdown.

## Adding a Link

The **Link** button, `Ctrl+K` and the command **Insert Link** open a small dialog with two fields (since 4.7.0):

- **Text** is what the note shows. Words you had selected are filled in. Leave it empty to show the address itself.
- **Link** is where it leads: a web address, a mail address, or the path of a note or file such as `Plans/Trip.md`. An address you had selected is filled in here.

Press `Enter` in either field, or click **Add link**. The link is written into the note as `[text](address)`, and the cursor goes after it. `Esc` closes the dialog and leaves the note as it was. `Ctrl+Z` in the note takes the link out again.

With the cursor inside a link that is already there, the dialog opens with its text and address, and **Change** writes them back. A title behind the address, as in `[text](address "title")`, is kept.

You can leave out `https://` for an address that starts with `www.` or ends in a common name such as `.com` or `.org`, and `mailto:` for a mail address: they are added. Spaces and other characters that would break the link are written in their encoded form, such as `%20`.

The dialog works in Live and Source mode. Up to 4.6.0, the button and `Ctrl+K` wrote `[text](url)` into the note for you to fill in.

## Adding an Image

The **Image** button and the command **Insert Image** open a dialog (since 4.10.0):

- **Alt text** says what the image shows, for people who cannot see it and for when it cannot be loaded. Words you had selected are filled in. End it with `|300` to show the image 300 pixels wide.
- **Link** is a web address, or the path of an image in your vault such as `pictures/tree.png`. **Select** picks a file from your computer instead. A file from outside the vault is copied into the [attachment folder](../features/file-settings.md#attachment-folder).
- **Store the image in the note (Base64)** puts the image itself into the note, not a link to it. The switch stays as you leave it.

Press `Enter` in a field, or click **Add image**. `Esc` closes the dialog and leaves the note as it was. If the image cannot be added, the dialog says why and stays open.

You can also paste an image or drop a file into the note, without the dialog.

### Images Stored in the Note

A note with its images in it is one file that you can move or send without losing them, and an image from the web stays when its page is gone. It is written as `![alt text](data:image/png;base64,…)`, which most Markdown apps can show.

- An image from a web address is downloaded once, when you add it. After that nothing is loaded from the web.
- The note grows by a third more than the size of the image. The dialog shows by how much. Up to 10 MB per image can be stored. For large images, and for ones you use in several notes, a file is better: every change to the note saves and syncs all of it again.
- Where the text of the note is shown, a small label with the size stands in for the image's data, which would fill many screens. The data is still there: it is copied, moved and deleted together with the text around it.
- The data is not counted as words, not searched, and not sent with a question to the [AI chat](../features/ai-chat.md).

## Keyboard Access

Toolbar buttons can be reached with `Tab` and activated with `Enter` or `Space`. Hover a button to see its action and any available shortcut. The toolbar keeps focus in the editor after an action, so you can immediately continue typing.
