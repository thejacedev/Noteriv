---
title: Footnotes
order: 16
---

# Footnotes

A footnote keeps a source or an aside out of the sentence it belongs to. Noteriv reads two ways of writing one, shows a footnote's text beside its reference when you point at it, and has a panel that lists the footnotes of the open note.

## Numbered Footnotes

Put a reference where the footnote belongs, and the text on a line of its own:

```markdown
This claim needs a source.[^1]

[^1]: Smith et al., 2024.
```

The label between `[^` and `]` can be a number or a word, without spaces. See [Markdown Syntax](../reference/markdown-syntax.md#footnotes).

## Inline Footnotes

An inline footnote is written in place, with no separate line and no label:

```markdown
The meeting moved to Friday.^[Sam asked for the extra day.]
```

In live mode and preview mode the text is shown where it is written, small and raised, in square brackets. A published page and a PDF also show it raised, in square brackets.

An inline footnote has to start and end on one line, and its text cannot contain `]`. Inline footnotes are read by the desktop app. Versions up to 2.4.13 show `^[...]` as ordinary text.

## Footnote Popovers

Rest the pointer on a reference such as `[^1]` and the text of its footnote appears beside it, so you can read it without going to the end of the note and back. It works in live mode and in preview mode, for a reference in a paragraph, a heading, a list item, a quote or a table (in a table since 4.7.0). A reference inside an embedded note has no popover.

- The text is formatted the way the note is: bold, italics, code and links. A link in the popover opens when you click it.
- A footnote written in a right-to-left script, such as Persian, Arabic or Hebrew, reads from the right, whichever way the text around the reference runs.
- A long footnote scrolls inside the popover.
- Lines that follow the definition and are indented by four spaces or a tab are shown as further lines of the same footnote.
- A reference with no definition says so, and so does a definition with nothing after the colon.
- A `[^1]` inside inline code or a code block has no popover.
- The popover is for labels made of letters of the English alphabet, digits and `_`, the labels the editor shows raised. The footnote's text can be in any script.

The popover goes away when the pointer leaves both the reference and the popover, and when you type. In live mode a click on a reference still puts the cursor in it, so that you can edit it.

Popovers are in the desktop app, from 3.1.0 on.

## Footnotes Panel

The footnotes panel lists every footnote in the open note. Open the command palette (`Ctrl+Shift+P`) and run **Toggle Footnotes**. Run it again, or click the X in the panel's header, to close it. The command has no default shortcut; you can give it one in Settings > Shortcuts. The panel is in the desktop app, and was added after 2.4.13.

The header shows how many footnotes the note has. Below it, the footnotes are listed in the order of the lines they are on:

| Footnote | What its row shows |
|---|---|
| Numbered, with text | The label, the text, and how often it is referred to, such as `×2`. A footnote nothing refers to is marked `unused` |
| Inline | `in place` and the text |
| A reference with no definition | The label and a message that no line defines this footnote |

Click a row to jump to the footnote in the note:

- A numbered footnote takes you to the line that defines it.
- An inline footnote takes you to where it is written.
- A reference with no definition takes you to the first place the label is used.

The panel follows the editor, so it updates as you type. It is there for notes only: it does not show for a PDF, a canvas or a drawing.

A few details:

- Footnotes inside fenced code blocks and inline code are not listed.
- If two lines define the same label, the first one is used.
- A definition with nothing after the colon is listed as `(empty)`.
