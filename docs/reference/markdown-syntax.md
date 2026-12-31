---
title: Markdown Syntax
order: 2
---

# Markdown Syntax Reference

Noteriv supports standard markdown plus several extensions. This page documents every syntax element with examples.

---

## Headings

```markdown
# Heading 1
## Heading 2
### Heading 3
#### Heading 4
##### Heading 5
###### Heading 6
```

A space is required between the `#` characters and the heading text. You can have only one H1 per note (the markdown linter will warn about multiple H1 headings).

---

## Inline Formatting

### Bold

```markdown
**bold text**
```

Renders as: **bold text**

### Italic

```markdown
*italic text*
```

Renders as: *italic text*

### Bold and Italic

```markdown
***bold and italic***
```

### Strikethrough

```markdown
~~strikethrough text~~
```

Renders as: ~~strikethrough text~~

### Highlight

```markdown
==highlighted text==
```

Renders with a colored background (yellow by default). Highlighting is a Noteriv extension not found in standard markdown.

A color emoji right after the opening `==` gives the highlight that color, as in Obsidian (since 4.2.0):

```markdown
==🔴red== ==🟠orange== ==🟡yellow== ==🟢green== ==🔵blue== ==🟣purple==
==🟤brown== ==⚫black== ==⚪white==
```

Brown, black and white are Noteriv's own (since 4.8.0). Obsidian draws those three as a plain highlight with the emoji in it.

### Spoiler

```markdown
The butler did it: ||it was the gardener||.
```

Covered until you click it. Off until you switch on **Spoilers** in Settings > Editor (desktop, since 4.8.0). In a table each bar needs a backslash: `\|\|text\|\|`. See [Spoilers](/editor/live-mode#spoilers).

### Underline

```markdown
++underlined text++
```

Off until you switch on **Underline** in Settings > Editor (desktop, since 4.8.0). See [Underline](/editor/live-mode#underline).

The emoji is not shown where the highlight is drawn: in the editor, Preview mode, published pages, PDF exports, embedded notes, canvas cards and slides.

Links, bold text and other formatting work inside a highlight, as in `==🟠[[2026-12-20]]==`, and links work inside bold, italic and struck text (since 4.7.0). Up to 4.6.0 the brackets of such a link were shown as text in the desktop app.

### Inline Code

```markdown
Use the `console.log()` function.
```

Renders with a monospace font and a subtle background.

### Superscript

```markdown
E = mc^2^
```

Text between single carets is rendered as superscript.

### Subscript

```markdown
H~2~O
```

Text between single tildes is rendered as subscript. Note: this is different from strikethrough, which uses double tildes.

---

## Math

Noteriv renders math using KaTeX. Both inline and block math are supported.

### Inline Math

```markdown
The equation $E = mc^2$ describes mass-energy equivalence.
```

Wrap LaTeX in single dollar signs for inline math that flows with the surrounding text.

### Block Math

```markdown
$$
\int_0^\infty e^{-x^2} dx = \frac{\sqrt{\pi}}{2}
$$
```

Wrap LaTeX in double dollar signs on their own lines for centered, display-mode math.

### Supported LaTeX Commands

KaTeX supports a wide range of LaTeX commands including fractions (`\frac`), integrals (`\int`), summations (`\sum`), matrices (`\begin{bmatrix}`), Greek letters (`\alpha`, `\beta`, `\gamma`), operators (`\sin`, `\cos`, `\log`), and many more. See the [KaTeX documentation](https://katex.org/docs/supported.html) for the full list.

---

## Links

### External Links

```markdown
[Noteriv Website](https://www.noteriv.com)
```

### Markdown Links to Notes

```markdown
[the plan](Projects/Plan.md)
[its scope](Projects/Plan.md#Scope)
[a neighbour](./Other.md)
[further down](#next-steps)
```

In the desktop app (after 2.4.13), a markdown link whose address is a path opens that note or file. The path is looked for from the top of the vault and then from the folder of the note the link is in; `./` and `../` start at the note's folder, and `/` at the top of the vault. What follows `#` names a heading, by its text or as web pages write it: `#next-steps` for the heading "Next steps" (since 4.10.0). See [Markdown Links](/features/wiki-links#markdown-links).

### Wiki-Links

```markdown
[[Another Note]]
```

Wiki-links create internal links between notes. The link target is the note name without the file extension. Noteriv resolves wiki-links by searching all folders in the vault for a matching filename.

### Wiki-Links with Aliases

```markdown
[[actual-note-name|Display Text]]
```

The display text is shown in the preview, but the link points to `actual-note-name.md`.

### Embeds

```markdown
![[embedded-note]]
```

An embed on a line of its own shows the other note's content in a box at that place. You can also embed one section, one block, or an image: see [Wiki-links](/features/wiki-links).

```markdown
![[interview.mp3]]
![[demo.mp4]]
![[paper.pdf#page=3]]
```

In the desktop app, a sound or video file is shown as a player, and a PDF is shown as a card that opens the file, at the page given. See [Embedding](/features/wiki-links#embedding-with).

### Links to Files

```markdown
[[paper.pdf]]
[[paper.pdf#page=3]]
```

In the desktop app, a wiki-link with a file ending opens that file. For a PDF, `#page=` and a number opens it at that page. See [Links to Other Files](/features/wiki-links#links-to-other-files).

---

## Images

### Standard Images

```markdown
![Alt text](https://example.com/image.png)
```

### Images with Dimensions

```markdown
![Alt text|400x300](https://example.com/image.png)
```

Specify width and height in pixels using the `|WxH` syntax after the alt text. You can also specify just width:

```markdown
![Alt text|400](https://example.com/image.png)
```

### Local Images

```markdown
![Photo](attachments/photo.jpg)
```

Reference images stored in your vault using relative paths.

### Images That Are Links

```markdown
[![Alt text](attachments/photo.jpg)](https://example.com)
```

Click the picture to open the address. In the desktop app, since 4.8.0.

---

## Lists

### Unordered Lists

```markdown
- Item one
- Item two
  - Nested item
  - Another nested item
- Item three
```

You can also use `*` or `+` as list markers.

### Ordered Lists

```markdown
1. First item
2. Second item
3. Third item
```

### Task Lists

```markdown
- [ ] Unchecked task
- [x] Completed task
- [ ] Another task
```

In preview mode, checkboxes are interactive. Clicking them toggles the `[ ]`/`[x]` state in the underlying markdown file automatically.

---

## Blockquotes

```markdown
> This is a blockquote.
> It can span multiple lines.
```

Blockquotes are rendered with a colored left border and slightly indented text.

---

## Callouts

Callouts are special blockquotes with a type identifier. Noteriv supports 14 callout types:

```markdown
> [!note] Title
> Callout content goes here.
```

See [Callouts](./callouts.md) for all 14 types with their icons and colors.

### Collapsible Callouts

```markdown
> [!tip]- Collapsed by default
> This content is hidden until expanded.

> [!tip]+ Expanded by default
> This content is visible but can be collapsed.
```

Use `-` after the type for initially collapsed, `+` for initially expanded. The arrow in the callout's header folds and opens it (after 3.0.0). See [Collapsible Callouts](./callouts.md#collapsible-callouts).

---

## Code Blocks

### Fenced Code Blocks

````markdown
```javascript
function greet(name) {
  return `Hello, ${name}!`;
}
```
````

### Supported Languages

Noteriv provides syntax highlighting for the following languages:

| Language | Identifier |
|---|---|
| JavaScript | `javascript` or `js` |
| TypeScript | `typescript` or `ts` |
| Python | `python` or `py` |
| Rust | `rust` or `rs` |
| Go | `go` |
| Java | `java` |
| C | `c` |
| C++ | `cpp` or `c++` |
| HTML | `html` |
| CSS | `css` |
| JSON | `json` |
| YAML | `yaml` or `yml` |

Code blocks without a language identifier are rendered as plain monospace text.

---

## Tables

```markdown
| Name | Role | Status |
|---|---|---|
| Alice | Developer | Active |
| Bob | Designer | On leave |
| Carol | PM | Active |
```

Tables support alignment with colons in the separator row:

```markdown
| Left | Center | Right |
|:---|:---:|---:|
| text | text | text |
```

### Formatting in Cells

In Live and Preview mode, a cell can hold what a line of text can: bold and italic text, highlights, code, links, [footnotes](#footnotes) and pictures (in the desktop app, since 4.7.0). Up to 4.6.0 a cell showed them as they are written.

A `|` starts the next cell. To write one inside a cell, put a backslash in front of it, as in `[[Trip plan\|the plan]]`.

### Interactive Checkboxes in Tables

Tables can include checkboxes that are interactive in view/preview mode:

```markdown
| Task | Done |
|---|---|
| Write docs | [ ] |
| Review PR | [x] |
```

Clicking a checkbox in the rendered table toggles its state and updates the source file.

---

## Horizontal Rule

```markdown
---
```

Renders as a horizontal divider line. Three or more hyphens, asterisks, or underscores on their own line.

---

## Table of Contents

```markdown
[TOC]
```

Place `[TOC]` on its own line to generate an automatic table of contents from the note's headings. The TOC is rendered as a nested list of links that jump to each heading.

---

## Mermaid Diagrams

````markdown
```mermaid
graph TD
    A[Start] --> B{Decision}
    B -->|Yes| C[Do something]
    B -->|No| D[Do something else]
    C --> E[End]
    D --> E
```
````

Noteriv renders Mermaid diagrams inline in the preview. Supported diagram types include flowcharts, sequence diagrams, Gantt charts, class diagrams, state diagrams, entity-relationship diagrams, and pie charts. See the [Mermaid documentation](https://mermaid.js.org/) for the full syntax reference.

---

## Dataview

````markdown
```dataview
TABLE status, due FROM #project WHERE status != "done" SORT BY due
```
````

Dataview queries let you treat your notes as a database. The query engine supports three query types:

### TABLE

```
TABLE field1, field2 FROM source WHERE condition SORT BY field LIMIT n
```

Renders results as a table with the specified fields as columns.

### LIST

```
LIST FROM source WHERE condition SORT BY field
```

Renders a simple list of matching note names.

### TASK

```
TASK FROM source WHERE condition
```

Collects all task list items (`- [ ]` and `- [x]`) from matching notes.

### Source Filters

- `FROM #tag` -- Notes containing a specific tag
- `FROM "folder"` -- Notes in a specific folder
- Omit `FROM` to query all notes

### WHERE Conditions

- `field = "value"` -- Exact match
- `field != "value"` -- Not equal
- `field > "value"` -- Greater than (string comparison)
- `contains(field, "value")` -- Field contains substring
- Combine with `AND` and `OR`
- Negate with `!`

### Queryable Fields

- `file.name` -- Note filename (without extension)
- `file.path` -- Relative path from vault root
- `file.folder` -- Parent folder path
- `file.tags` -- List of tags in the note
- Any frontmatter field (e.g., `status`, `due`, `priority`)

---

## Flashcards

Noteriv extracts flashcards from your notes for spaced repetition review.

### Q:/A: Format

```markdown
Q: What is the capital of Japan?
A: Tokyo

Q: What year was the World Wide Web invented?
A: 1989
```

Each Q: line followed by an A: line on the next line creates one flashcard.

### Cloze Deletions

```markdown
The {{mitochondria}} is the powerhouse of the cell.

{{Paris}} is the capital of France.
```

Text wrapped in double curly braces becomes a cloze deletion. During review, the cloze text is hidden and you must recall it.

---

## Definition Lists

```markdown
Term
: Definition of the term.

Another Term
: First definition.
: Second definition.
```

A term on one line followed by `: Definition` on the next line creates a definition list. You can have multiple definitions per term.

---

## Footnotes

```markdown
This claim needs a source.[^1]

Another statement with a reference.[^note]

[^1]: Source: Smith et al., 2024.
[^note]: See the appendix for details.
```

Footnote references are rendered as superscript numbers that link to the footnote definition at the bottom of the note. Footnote IDs can be numbers or text.

### Inline Footnotes

```markdown
The meeting moved to Friday.^[Sam asked for the extra day.]
```

An inline footnote is written in place, between `^[` and `]`, with no separate definition. In the desktop app it is shown where it is written, small and raised. It has to fit on one line. See [Footnotes](/features/footnotes).

---

## Comments

```markdown
This sentence is shown. %%This comment is not.%%

%%
A comment can also be a block
of several lines.
%%
```

Text between `%%` marks is a comment. In the desktop app it is dimmed in live mode, hidden in preview mode, and left out of published pages and PDFs. A block comment starts and ends with a line that holds only `%%`. See [Comments](/editor/comments).

---

## Search Queries

````markdown
```query
tag:#work task-todo:call
```
````

In the desktop app, a code block with the language `query` runs its text as a vault search and shows the matching notes and lines in place. See [Search Results in a Note](/features/search#search-results-in-a-note) for what it shows and [Search Queries](/features/search#search-queries) for the query language.

---

## Escaping

To display a literal character that would otherwise be interpreted as markdown formatting, prefix it with a backslash:

```markdown
\*not italic\*
\#not a heading
\[\[not a wiki-link\]\]
```

---

## Frontmatter

```markdown
---
title: My Note
tags: [project, active]
status: in-progress
due: 2026-04-01
---
```

YAML frontmatter at the top of a note defines metadata. See [Frontmatter](./frontmatter.md) for all recognized fields.
