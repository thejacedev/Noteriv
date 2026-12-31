---
title: Live Mode
order: 2
---

# Live Mode

Live mode is Noteriv's default editing experience. It combines the immediacy of a rich text editor with the precision of raw Markdown by rendering formatted output inline while you type, but revealing the underlying syntax on the line where your cursor sits.

## How It Works

When a document is open in live mode, every line that does not contain the cursor is rendered as styled output directly inside the editor. The moment you move your cursor to a line, it switches back to raw Markdown so you can edit the syntax. When you move away, the line is re-rendered.

This per-line toggling is handled by a custom CodeMirror 6 decoration plugin that watches the cursor position and rebuilds decorations on each state update. Because decorations are applied at the line level rather than the document level, the rendering cost is proportional to the visible viewport, not the total document length, which keeps performance smooth even in large notes.

## What Gets Rendered

Live mode renders the following Markdown constructs inline:

### Headings

Heading lines (`#` through `######`) are displayed with their corresponding font size and weight. The hash characters and the space after them are hidden on non-cursor lines, so you see styled heading text without the markup.

Bold, italics, code, links and the other inline constructs below are rendered inside a heading too (since 3.0.9).

### Bold and Italic

`**bold**` text is rendered as **bold** and `*italic*` text is rendered as *italic*. The delimiter characters (`**`, `*`, `__`, `_`) are hidden when the cursor is elsewhere. Nested formatting like `***bold italic***` is supported.

The underscore forms, `__bold__` and `_italic_`, are rendered since 3.0.9; up to 3.0.8 only the star forms were. An underscore inside a word is left alone, so `snake_case` and `file_name.md` stay as written.

### Strikethrough

`~~strikethrough~~` text is rendered with a line through it, with the tilde delimiters hidden.

### Highlights

`==highlighted==` text is rendered with a yellow background. The `==` delimiters are hidden on non-cursor lines.

A highlight can have a color, written as Obsidian writes it: a color emoji right after the opening `==`. Colors were added in 4.2.0.

| You write | Color |
| --- | --- |
| `==🔴text==` | Red |
| `==🟠text==` | Orange |
| `==🟡text==` | Yellow |
| `==🟢text==` | Green |
| `==🔵text==` | Blue |
| `==🟣text==` | Purple |
| `==🟤text==` | Brown (since 4.8.0) |
| `==⚫text==` | Black (since 4.8.0) |
| `==⚪text==` | White (since 4.8.0) |

The emoji stays in the note, so the color carries over to Obsidian and back, but it is not shown where the highlight is drawn. A highlight without one is yellow. The colors are the same in every theme, a little different on a light page and on a dark one. The first six are Obsidian's default colors (since 4.13.0; before that they were the theme's own). Black and white have a thin outline, so that they also show on a page of nearly the same color. Obsidian does not know brown, black and white and shows a plain highlight with the emoji in it. The [E-Ink themes](../themes/index.md) have no colors, and give each highlight a line of its own kind.

There are four ways to pick a color without typing an emoji:

- Typing `==` that starts a highlight lists the colors. Pick one with the arrow keys and `Enter`, or keep typing to skip it.
- With the cursor in a highlight, a round swatch in its color appears before it. Click the swatch to change the color, go back to the plain highlight, or remove the highlight.
- The **Highlight** button on the [formatting toolbar](./formatting-toolbar) and **Highlight…** in the editor's right-click menu open the same colors for the selection, or for the highlight the cursor is in.
- The **Highlight Color** command opens them at the cursor. The **Highlight** command turns a highlight on or off. Neither has a shortcut until you set one in **Settings > Shortcuts**.

### Spoilers

A spoiler hides text until you ask for it: `||hidden text||` is covered, and a click shows it (since 4.8.0). It is not part of Markdown, so it is off until you switch on **Spoilers** in Settings > Editor.

- A click on a covered spoiler only uncovers it. A link in it is not opened, and the cursor stays where it is. After that it is text like any other.
- It is covered again when you open the note again, and when the cursor has been in its line.
- Both marks stand on one line, with no space just inside them, so `a || b || c` stays as it is. In code and math the bars mean nothing.
- In a table, write each bar with a backslash: `\|\|hidden\|\|`.
- On a published page a click shows the text for as long as you do not click somewhere else. In a PDF it is printed as ordinary text on gray, because paper cannot be clicked.

A spoiler only covers the text on screen. It is in the file as you wrote it, and search, the outline and other apps show it.

### Underline

`++underlined text++` is underlined (since 4.8.0). This is not part of Markdown either: switch on **Underline** in Settings > Editor. With it on or off, `<u>text</u>` is underlined in live and preview mode, but not on a published page or in a PDF. `++text++` is.

There is no space just inside the marks, and a `++` right behind a Latin letter or a digit starts nothing, so `C++` and `i++` stay as they are.

The **Spoiler** and **Underline** commands put the marks around the selected text, or take them away again. They have no shortcut until you set one in **Settings > Shortcuts**. While the Underline setting is off, that command writes `<u>`.

### Inline Code

`` `inline code` `` is rendered with a monospaced font and a subtle background, matching the style you see in preview mode.

### Code Blocks

Fenced code blocks (`` ``` ``) are syntax-highlighted using the language specified after the opening fence. The fence markers and language identifier are dimmed but remain visible to maintain context. Supported languages include JavaScript, TypeScript, Python, Rust, Go, HTML, CSS, JSON, YAML, TOML, SQL, Bash, and many more via CodeMirror's language support packages.

### Math

Inline math (`$...$`) and display math (`$$...$$`) are rendered using KaTeX. Inline math appears in the flow of text, while display math is centered on its own block. The dollar sign delimiters are hidden on non-cursor lines. If a math expression contains a syntax error, the raw LaTeX source is displayed with an error indicator instead of a broken rendering.

### Images

Image syntax (`![alt](url)`) is replaced with the actual image, rendered inline in the document. The image is sized to fit the editor width with a maximum height constraint so that a single large image does not push the rest of your content out of view. When you place your cursor on the image line, the raw syntax is revealed for editing the alt text or URL.

A picture can also be a link: `[![alt](picture.png)](https://example.com)` shows the picture, and a click on it opens the address (since 4.8.0). Up to 4.7.0 the brackets and the address showed around the picture.

#### Pasting and Dropping Images

You can put a picture into a note without writing the link yourself (after 3.0.3):

- **Drop.** Drag image files from your file manager onto the note. Each one is copied into the [attachment folder](../features/file-settings.md#attachment-folder) and shown where you let go of it.
- **Paste.** Copy a picture, such as a screenshot or **Copy image** in a browser, and press `Ctrl+V` in the note. The picture is saved in the attachment folder under a name made of the date and time, such as `pasted-image-20261117-185230.png`, and it is shown at the cursor. `Shift+Insert` does the same.

To add an image from an address, to give it an alt text, or to store it in the note itself, use the [image dialog](./formatting-toolbar.md#adding-an-image).

Things to know:

- The picture is written as `![](attachments/photo.png)`. When it ends its line, the cursor moves to a new line below it, so that the picture shows at once.
- These kinds of file are taken: `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg` and `.bmp`. Since 3.2.0 a drop also takes sound files (`.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`, `.3gp`) and video files (`.mp4`, `.webm`, `.mov`, `.mkv`, `.ogv`), which get a [player](../features/wiki-links.md#embedding-with) in the note. Other files in a drop are left out.
- A dropped file keeps its name, with spaces turned into dashes and brackets removed so that the link works: `my cat (1).png` becomes `my-cat-1.png`. If the folder already has a file of that name, a number is added, as in `photo-1.png`. No file is written over.
- A file that is already in the vault is not copied. The link points to it where it is.
- If the clipboard holds text as well as a picture, as it does for cells copied from a spreadsheet, the text is pasted.
- On Linux, some versions of the system's web engine do not hand a pasted picture to Noteriv: WebKitGTK 2.50, which the AppImage carries and Ubuntu 22.04 has, is one. Noteriv then reads the clipboard itself (after 3.0.4). It does so only right after `Ctrl+V` or `Shift+Insert` is pressed in its own window, and once for each press. In 3.0.4 a paste does nothing on such a system: save the picture to a file and drag it in.
- A picture on the clipboard that is not a PNG, such as a bitmap or a JPEG, is saved as a PNG (after 3.0.4). With WebKitGTK 2.54, version 3.0.4 saves an empty file for it.
- An image file you copied in a file manager cannot be pasted on Linux. Drag the file onto the note instead.
- A drop on any other part of the window, such as the file list, adds nothing.
- In [Source Mode](./source-mode.md) the link is written and the cursor stays behind it. Preview mode is read-only.
- Versions up to 3.0.3 cannot paste a picture, and in 3.0.3 an image dropped onto the editor is not added.

### Links

`[text](url)` links are rendered as clickable styled text. The URL portion is hidden on non-cursor lines. Click a web link to open it in your default browser, or in the [web page reader](../features/web-reader.md) if you have turned that on. Click a link whose address is a path, such as `[the plan](Projects/Plan.md)`, to open that note or file (after 2.4.13). See [Markdown Links](../features/wiki-links.md#markdown-links).

### Wiki-Links

`[[note name]]` wiki-links are rendered as styled internal links. They are clickable and open the referenced note in the editor. Aliases (`[[note name|display text]]`) are supported -- only the display text is shown when rendered.

### Lists

Lines starting with `-`, `*` or `+` are rendered with a bullet, and lines starting with `1.`, `2.` and so on keep their number.

An item that is indented further than the one above it is drawn one level in (since 3.0.9). The indent can be tabs or spaces: a tab counts as wide as **Tab size** in Settings > Editor, so with the default of 4 a tab and four spaces give the same level, and two spaces give half a level. Press `Tab` on an item to indent it and `Shift+Tab` to bring it back.

When an item is too long for one line, the lines it wraps onto start under the item's text, not at the left margin (since 3.0.9). That holds on the line you are editing too.

An item can be a heading: `- ## Title` is drawn with a bullet and the heading's size, without the hashes (since 3.0.9).

Up to 3.0.8, nested items were drawn at almost the same depth as their parent, subtasks at the same depth, and wrapped lines went back to the left margin.

### Task Lists

Lines starting with `- [ ]` or `- [x]` are rendered as checkbox items. Subtasks are indented level by level, like any other list item. The checkbox is interactive: clicking it toggles the state between checked and unchecked, and the underlying Markdown is updated to match. This works even on non-cursor lines.

#### Nested Checkboxes

Two settings in Settings > Editor make nested tasks follow each other. Both are off by default and were added in 4.1.0.

- **Tick a task when its subtasks are done.** When you tick the last open task under another task, the task above is ticked too. Unticking one of them unticks it again, and every task above it.
- **Tick subtasks with their task.** Ticking or unticking a task does the same to every task nested under it.

```markdown
- [x] Trip
  - [x] Book
  - [x] Pack
```

How it works:

- **Only a box you change starts it.** A click on a box in Live or Preview, or typing in place of the `x` in Source, does. Opening a note, a sync or an outside change does not, so notes are never changed just by being opened.
- **One undo takes it all back.** The boxes that follow are changed in the same step as the one you clicked.
- **"Under" goes by indent.** A plain bullet between two tasks does not stop them belonging together. A task counts only for the nearest task above it.
- **Some boxes are left out.** Boxes that are not drawn as checkboxes are not counted or changed: `- [-]`, a numbered `1. [ ]`, and anything in a code block.

### Blockquotes

Lines starting with `>` are rendered with a left border and indentation matching the blockquote depth. Nested blockquotes (`>>`, `>>>`, etc.) are supported with progressively indented styling.

### Horizontal Rules

Lines containing only `---`, `***`, or `___` are rendered as a horizontal divider.

### Tables

Markdown tables are rendered with aligned columns, borders, and header styling. The table remains editable -- placing your cursor on any cell reveals the raw pipe-delimited syntax for that row. Links, footnotes, bold text and other formatting are drawn inside the cells (since 4.7.0).

### Footnotes

Footnote references (`[^1]`) are rendered as superscript links, and footnote definitions are rendered at the bottom of the viewport with a separator line.

An inline footnote, written as `^[text]`, is shown where it is written, small and raised, in square brackets. See [Footnotes](../features/footnotes.md).

### Comments

A comment, written as `%%text%%` or as a block between two `%%` lines, is shown as written, dimmed and in italics. Markdown inside a comment is not rendered. See [Comments](./comments.md).

### Properties

The YAML block at the top of a note is not rendered as Markdown. Its values are shown above the note in the properties editor, and since 4.6.0 the block itself is not shown. Switch to source mode to edit the YAML as text. See [Properties](../features/properties.md).

### Search Results

A fenced code block with the language `query` is replaced by the results of that search. Put the cursor inside the block to see and edit the query. See [Search Results in a Note](../features/search.md#search-results-in-a-note).

## Moving Blocks

In the desktop app you can drag the parts of a note into another order (since 4.8.0). Move the pointer over a paragraph, a heading, a list item, a table, a code block, a callout or any other block, and a handle of six dots appears in the margin beside it. Drag the handle: a line shows where the block will go, and it moves there when you let go. `Escape` stops the drag, and `Ctrl+Z` takes a move back.

- **A list item takes everything under it along.** Dropped in another list, it gets that list's bullet or number, and numbered lists count on. A task keeps its box.
- **Move the pointer left or right** while you drag a list item to choose how deep it goes: under the item above, or a level further out.
- **To move several blocks together**, select them and drag the handle of one of them. They stay selected, so you can move them on. A click on a handle selects its block, and `Shift`+click selects everything up to it.
- **A folded heading or item** moves with all that is folded into it, and stays folded.
- **Near the top or bottom edge** the note scrolls while you drag.
- The properties at the top of a note stay where they are.
- A code block without its closing fence runs to the end of the note. It stays where it is, and nothing can be dropped below it, because that would make it part of the code.

**The + beside the handle** adds an empty line below the block and puts the cursor on it (since 4.13.0). Below a list item it comes after everything nested in it, and below a folded heading after what is folded. An empty line has the + alone.

In a [right-to-left note](./text-direction.md) the handles and the + are on the right. If you do not want them, switch off **Drag handles beside blocks** in Settings > Editor. Source mode and preview mode have none.

## Cursor Behavior

The cursor line always displays raw Markdown. This is a deliberate design choice:

- It gives you immediate access to the syntax for editing without an extra interaction step.
- It avoids the jarring experience of the line layout shifting while you type.
- It means you never have to guess what Markdown syntax produced a particular rendering.

When the cursor moves to a new line, the previous line is re-rendered and the new line switches to raw mode. The transition is instantaneous and happens within a single CodeMirror state update, so there is no visible flicker.

## Multi-Cursor Support

Live mode works with CodeMirror's multi-cursor feature. Each cursor line shows raw Markdown, and all other lines are rendered. If you have multiple cursors on different lines, all of those lines show raw syntax simultaneously.

`Alt+Click` adds a cursor, and `Shift+Alt` with a drag selects a rectangle. See [Multiple Cursors](./multiple-cursors.md).

## Folding

A heading or a list item with something under it shows an arrow to its left while the pointer is on the line. Click the arrow to fold or unfold it. See [Folding](./folding.md).

## Performance

The decoration plugin is designed for large documents:

- Only visible lines are decorated. Off-screen lines are not processed until they scroll into view.
- Decoration rebuilds are batched within CodeMirror's update cycle, so rapid cursor movement does not cause redundant work.
- KaTeX rendering is cached per expression to avoid re-parsing unchanged math.
- Image elements are reused across decoration rebuilds to prevent unnecessary network requests and layout shifts.

## When to Use Live Mode

Live mode is the best choice for most writing tasks. Use it when:

- You want to see formatted output as you write.
- You are composing prose, lists, or mixed-content notes.
- You want interactive checkboxes and clickable links while editing.
- You need a quick visual check of heading hierarchy, emphasis, or math rendering without switching to a separate preview.

If you need to see all raw syntax at once -- for example, when debugging a complex table or adjusting nested list indentation -- switch to [Source Mode](./source-mode.md).
