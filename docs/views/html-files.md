---
title: HTML Files
order: 11
---

# HTML Files

Click an `.html` or `.htm` file in the file list to see it as a page (in the desktop app, since 4.6.0). Up to 4.5.0 it opened as plain text.

## Preview and Source

An HTML file has two modes, in the title bar where a note has three:

- **Preview** shows the page.
- **Source** shows the HTML with its tags, attributes and values in color, and is where you edit it. Save with `Ctrl+S`, as for a note.

`Ctrl+E` switches between them. HTML files open in Preview. The mode you pick counts for every HTML file until Noteriv closes, and does not change the mode of your notes. To give one file a mode of its own, right-click in its source and pick a **Default Mode**.

## What Preview Shows

Preview is for reading a page, not for running one:

- **Scripts do not run.** A page that builds itself with JavaScript stays empty or incomplete. Forms cannot be sent, and pages inside the page (`<iframe>`) are left out.
- **Pictures and style sheets from the vault are shown** when the page names them by a path from its own folder (`page_files/logo.png`), or from the top of the vault (`/images/logo.png`). Fonts, and pictures named inside a style sheet, are not.
- **Pictures and style sheets from the web are loaded**, as pictures in a note are.
- **Sound and video** show as a link to the file.
- **The page has its own colors**, not the theme's, unless you switch on [theme colors](#theme-colors). A page that sets none is black on white.

A link to a web page opens in your browser, or in the [web reader](../features/web-reader.md) if you have it set to open links. A link to a file in the vault opens that file in Noteriv, and a link to a place in the same page goes there. If the vault has no such file, the status bar says so.

Select text with the mouse and press `Ctrl+C` to copy it. The arrow keys, `Page Up`, `Page Down`, `Home`, `End` and the space bar scroll.

## Theme Colors

Switch on **Match HTML files to the theme** in Settings > Appearance to see every HTML file in the colors of your theme (off by default, since 4.8.0). A white page is then no longer bright in a dark theme. The page changes with the theme, also when the theme [follows the system](../themes/index.md#following-the-system).

- The background and the text take the theme's colors. Boxes, tables, lines and code blocks keep their contrast to the page in the theme's shades, and links without a color of their own take the accent color.
- Colors that stand out, such as a blue button or red words, stay that color. They are made lighter or darker where the text would be hard to read.
- Pictures stay as they are.
- Only what Preview shows is changed. The file keeps its own colors, for your browser and for anyone you send it to.

## Title and Meta Tags

Open the [Note properties panel](../features/properties.md#note-properties-panel) to see what a page says about itself (since 4.7.0). It lists the page's `<meta name="…" content="…">` tags, such as the description, the author, the keywords and the date, with dates written the way your system writes them. The values are only shown there. To change one, edit the page in Source.

The file list can show HTML files under their titles. See [Titles of HTML files](../features/file-list.md#titles-of-html-files).

## Beside a Note

An HTML file can also be shown in the right pane of a [split](../editor/split-editor.md), with its source or a note beside it.
