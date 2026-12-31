---
title: Preview Mode
order: 4
---

# Preview Mode

Preview mode renders your note as a fully formatted, read-only document. All Markdown is converted to styled HTML, providing a clean reading experience that closely matches how the note would appear if exported or published. The editor itself is not editable in this mode -- it acts as a previewer -- but certain interactive elements remain functional.

Up to 4.12.0 this mode was called View.

## Rendered Output

In preview mode, every Markdown construct is rendered to its final visual form:

### Text Formatting

- **Bold** (`**text**`): Rendered with bold weight.
- *Italic* (`*text*`): Rendered with italic style.
- ~~Strikethrough~~ (`~~text~~`): Rendered with a line through the text.
- ==Highlight== (`==text==`): Rendered with a yellow background. `==🔴text==` and the other color emoji give it a color of its own ([Live Mode](./live-mode#highlights) lists them).
- Spoiler (`||text||`) and underline (`++text++`): Covered until you click it, and underlined. Both are off until you switch them on in Settings > Editor (since 4.8.0). See [Live Mode](./live-mode#spoilers).
- `Inline code` (`` `text` ``): Rendered in a monospaced font with a background tint.

### Headings

Headings (`#` through `######`) are rendered at their proper sizes and weights. A link can go to a heading of the note: `[link](#heading-name)` leads to the heading "Heading name" (since 4.10.0), and so do `[link](<#Heading name>)` and `[[#Heading name]]`. See [Links to a Heading](../features/wiki-links.md#links-to-a-heading).

### Links

- **Standard links** (`[text](url)`): Rendered as clickable hyperlinks. Clicking opens the URL in your default browser.
- **Wiki-links** (`[[note]]`): Rendered as internal links. Clicking navigates to the referenced note in the editor. If the note does not exist, the link is styled differently to indicate a broken reference.
- **Wiki-link aliases** (`[[note|display]]`): Only the display text is shown.
- **Autolinks**: Bare URLs in the text are automatically converted to clickable links.

### Images

Images (`![alt](url)`) are rendered inline at their natural size, constrained to the editor width. Alt text is used as a tooltip. Both local vault images and external URLs are supported. Local images are resolved relative to the vault root or the note's directory depending on your link format settings.

### Code Blocks

Fenced code blocks are rendered with syntax highlighting for the specified language. A language label appears in the top-right corner of the block. A copy button allows you to copy the block contents to the clipboard with one click.

### Math

- **Inline math** (`$...$`): Rendered inline using KaTeX.
- **Display math** (`$$...$$`): Rendered as a centered block using KaTeX.
- **Error handling**: If a math expression has a syntax error, the raw LaTeX source is shown with an error message instead of rendering broken output.

### Tables

Tables are rendered with borders, alternating row backgrounds, and header styling. Column alignment (`:---`, `:---:`, `---:`) is respected. Tables support horizontal scrolling if they exceed the editor width.

### Lists

- **Unordered lists** (`-`, `*`, `+`): Rendered with bullet points, with nested items indented.
- **Ordered lists** (`1.`, `2.`, etc.): Rendered with sequential numbers.
- **Task lists** (`- [ ]`, `- [x]`): Rendered as checkboxes (see Interactive Elements below).

### Blockquotes

Blockquotes are rendered with a left border and indented text. Nested blockquotes show progressively deeper indentation with distinct border colors.

### Horizontal Rules

`---`, `***`, and `___` are rendered as full-width horizontal dividers.

### Footnotes

Footnote references (`[^1]`) appear as superscript numbers that link to footnote definitions at the bottom of the document. Clicking a footnote reference scrolls to its definition, and the definition includes a back-link to return to the reference point.

An inline footnote, written as `^[text]`, is shown where it is written, small and raised, in square brackets. See [Footnotes](../features/footnotes.md).

### Embedded Content

If you use Noteriv's embed syntax (`![[note]]`), the embedded note's content is rendered inline within the parent document, visually distinguished with a border and background.

Sound and video files embedded with `![[file.mp3]]` or `![[clip.mp4]]` get a player, and an embedded PDF is a card that opens the file. See [Embedding](../features/wiki-links.md#embedding-with).

### Comments

Comments, written as `%%text%%` or as a block between two `%%` lines, are hidden in preview mode. See [Comments](./comments.md).

### Search Results

A fenced code block with the language `query` shows the results of that search. See [Search Results in a Note](../features/search.md#search-results-in-a-note).

### Folding

A heading or a list item with something under it shows an arrow to its left while the pointer is on the line. Click the arrow to fold or unfold it. See [Folding](./folding.md).

### Frontmatter

The YAML frontmatter block is hidden in preview mode. The properties it holds are shown above the note in the [properties editor](../features/properties.md), where you can read and change them. To see the YAML itself, switch to source mode.

## Interactive Elements

Although preview mode is read-only, certain elements remain interactive:

### Task List Checkboxes

Checkboxes in task lists (`- [ ]` and `- [x]`) are rendered as clickable checkbox inputs. Clicking a checkbox toggles its state, and the change is written back to the underlying Markdown file immediately. This means you can use view mode to review and check off tasks without switching to an editable mode.

### Table Checkboxes

If you use checkboxes inside table cells (`| [ ] Task |`), they are also interactive in preview mode. Clicking toggles the state and updates the file, just like standalone task list checkboxes.

### Links

All links -- standard Markdown links, wiki-links, and autolinks -- are clickable in preview mode. Internal links navigate within Noteriv; external links open in your default browser.

### Code Block Copy Button

Each code block has a copy button that copies the block content to the clipboard. This is useful for grabbing code snippets from your notes.

## Selecting and Copying

Select text with the mouse, or press `Ctrl+A` for the whole note, and copy it with `Ctrl+C` or from the [right-click menu](./context-menu.md#in-view-mode) (the menu items since 4.5.0). The copy is the note's Markdown. The text cannot be changed here: typing, pasting and cutting do nothing to the note.

## Scroll Position

Preview mode preserves your scroll position when you switch to it from live or source mode. If you were looking at a specific section, you will still be looking at that section after the mode switch. Similarly, switching away from view mode and back restores the position. (Since 4.10.0; before that a note went back to its top when you changed the mode.)

Each open tab keeps its own position too, in every mode: come back to a tab and you are at the line you left. Closing the tab forgets it.

## New Notes Open in Live Mode

Since 4.3.0 a note you make while in preview mode opens in [live mode](./live-mode.md), ready to type in: a note from **New File** in the file list or the app menu, the **New note** and **Unique note** ribbon buttons, **Create Folder Note**, and a daily note that did not exist yet. Opening a daily note that already exists does not change the mode. Source mode is a way of editing too, so a note made in source mode stays in source mode.

## Search in Preview Mode

You can use `Ctrl+F` to search within the rendered content. The search highlights matches in the rendered output and supports case-insensitive matching and regular expressions.

## Printing and Export

Preview mode's rendered output is the basis for Noteriv's print and PDF export features. When you print a note (`Ctrl+Shift+P` or File > Print), the Preview rendering is used, ensuring the printed output matches what you see on screen. Export to PDF uses the same rendering pipeline.

## When to Use Preview Mode

Preview mode is ideal for:

- **Reviewing completed notes**: Read through a finished note with all formatting rendered, without the distraction of Markdown syntax.
- **Checking off tasks**: Use interactive checkboxes to mark tasks complete without entering edit mode.
- **Presenting notes**: Share your screen or present a note that looks clean and formatted.
- **Verifying formatting**: Confirm that complex Markdown (tables, math, nested lists) renders as expected before sharing or exporting.
- **Reading reference material**: Open reference notes in preview mode while editing a different note in a split pane.

## Switching to Preview Mode

- **Status bar**: Click the mode indicator and select Preview.
- **Command palette**: Search for "Toggle View Mode".
- **Context menu**: Right-click in the editor and select Preview mode.
- **Per-file default**: Right-click and set Preview as the default mode for this file. This is especially useful for reference notes that you read often but rarely edit.

## Comparison with Live Mode

| Feature | Preview Mode | Live Mode |
|---|---|---|
| Editing | Not available | Full editing |
| Rendering | Entire document | Non-cursor lines only |
| Interactive checkboxes | Yes | Yes |
| Frontmatter | YAML hidden; properties editor above the note | YAML folded; properties editor above the note |
| Best for | Reading, reviewing | Writing, composing |
