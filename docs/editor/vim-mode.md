---
title: Vim Mode
order: 7
---

# Vim Mode

Vim mode gives the desktop editor Vim's keys: Normal, Insert and Visual modes, motions, operators, text objects, registers, macros and commands such as `:w` (since 4.8.0). It works in Live and Source, in both panes of a split and in pop-out windows, and in the source of an [HTML file](../views/html-files.md). View mode is for reading and keeps its own keys.

This page was here before 4.8.0 too, but no version up to 4.7.0 had the setting it describes.

The keys come from the [`@replit/codemirror-vim`](https://github.com/replit/codemirror-vim) package, a Vim layer for the editor Noteriv uses.

## Enabling Vim Mode

Open **Settings > Editor** and switch on **Vim mode** (off by default), or run **Toggle Vim Mode** in the command palette (`Ctrl+Shift+P`). You can give that command a shortcut of its own in Settings > Shortcuts. The change counts at once for every open editor. The status bar shows the mode: `NORMAL`, `INSERT`, `VISUAL`, `V-LINE`, `V-BLOCK` or `REPLACE`.

## Modes

### Normal Mode

Normal mode is the default state when Vim mode is active. Keystrokes are interpreted as commands rather than text input. You can navigate, delete, copy, paste, and manipulate text without modifier keys. Press `Escape` from any other mode to return to Normal mode.

The cursor is a block on a character in Normal mode, and a thin line between characters in Insert mode.

### Insert Mode

Insert mode allows you to type text normally, just like the editor behaves without Vim mode. Enter Insert mode with any of the standard Vim insert commands:

| Key | Action |
|---|---|
| `i` | Insert before cursor |
| `I` | Insert at beginning of line |
| `a` | Append after cursor |
| `A` | Append at end of line |
| `o` | Open new line below |
| `O` | Open new line above |
| `s` | Substitute character (delete and enter insert) |
| `S` | Substitute line (delete line and enter insert) |
| `c{motion}` | Change (delete motion and enter insert) |
| `C` | Change to end of line |

Press `Escape` or `Ctrl+[` to return to Normal mode. One `u` then takes back everything you typed since you entered Insert mode, together with the command that began it, such as `cw`. If you moved the cursor with the arrow keys or the mouse in between, it takes back what you typed after that.

### Visual Mode

Visual mode lets you select text for operations. There are three variants:

| Key | Action |
|---|---|
| `v` | Character-wise visual mode |
| `V` | Line-wise visual mode |
| `Ctrl+V` | Block (column) visual mode |

In visual mode, the selection is highlighted and you can extend it with any motion command. Apply an operator (`d` to delete, `y` to yank, `c` to change, `>` to indent, `<` to unindent) to act on the selection.

### Command-Line Mode

Press `:` in Normal mode. A line for the command appears at the bottom of the editor. Commands include:

| Command | Action |
|---|---|
| `:w` | Save the current note |
| `:q` | Close the current tab, the right pane of a split when the cursor is in it, or a pop-out window. A tab that is not saved asks first |
| `:wq` | Save and close |
| `:x` | Save and close (same as `:wq`) |
| `:e {name}` | Open Quick Open with that name filled in |
| `:{number}` | Jump to line number |
| `:%s/old/new/g` | Find and replace across the document |
| `:s/old/new/g` | Find and replace on the current line |
| `:noh` | Clear search highlighting |

## Motion Commands

Standard Vim motion commands work as expected:

### Character and Word Motions

| Key | Action |
|---|---|
| `h` | Move left |
| `j` | Move down |
| `k` | Move up |
| `l` | Move right |
| `w` | Move to start of next word |
| `W` | Move to start of next WORD (whitespace-delimited) |
| `b` | Move to start of previous word |
| `B` | Move to start of previous WORD |
| `e` | Move to end of current/next word |
| `E` | Move to end of current/next WORD |
| `0` | Move to start of line |
| `^` | Move to first non-blank character of line |
| `$` | Move to end of line |

### Line and Document Motions

| Key | Action |
|---|---|
| `gg` | Go to first line |
| `G` | Go to last line |
| `{number}G` | Go to specific line number |
| `{` | Move to previous blank line (paragraph up) |
| `}` | Move to next blank line (paragraph down) |
| `H` | Move to top of visible screen |
| `M` | Move to middle of visible screen |
| `L` | Move to bottom of visible screen |
| `Ctrl+U` | Scroll up half page |
| `Ctrl+D` | Scroll down half page |
| `Ctrl+F` | Scroll down full page |
| `Ctrl+B` | Scroll up full page |

### Search Motions

| Key | Action |
|---|---|
| `f{char}` | Find next occurrence of character on line |
| `F{char}` | Find previous occurrence of character on line |
| `t{char}` | Move to just before next occurrence of character |
| `T{char}` | Move to just after previous occurrence of character |
| `;` | Repeat last `f`/`F`/`t`/`T` motion |
| `,` | Repeat last `f`/`F`/`t`/`T` motion in reverse |
| `/` | Search forward |
| `?` | Search backward |
| `n` | Next search match |
| `N` | Previous search match |
| `*` | Search forward for word under cursor |
| `#` | Search backward for word under cursor |

## Operators

Operators act on motions or selections:

| Key | Action |
|---|---|
| `d{motion}` | Delete |
| `dd` | Delete entire line |
| `D` | Delete to end of line |
| `c{motion}` | Change (delete and enter insert mode) |
| `cc` | Change entire line |
| `C` | Change to end of line |
| `y{motion}` | Yank (copy) |
| `yy` | Yank entire line |
| `Y` | Yank entire line |
| `p` | Paste after cursor |
| `P` | Paste before cursor |
| `x` | Delete the character under the cursor |
| `r{char}` | Replace the character under the cursor |
| `J` | Join the next line to this one |
| `>` | Indent |
| `<` | Unindent |
| `~` | Toggle case |
| `gu{motion}` | Lowercase |
| `gU{motion}` | Uppercase |
| `u` | Undo |
| `Ctrl+R` | Redo |
| `.` | Repeat the last change |

## Text Objects

Text objects can be used with operators in the form `{operator}{a/i}{object}`:

| Object | Description |
|---|---|
| `w` | Word |
| `W` | WORD |
| `s` | Sentence |
| `p` | Paragraph |
| `"`, `'`, `` ` `` | Quoted string |
| `(`, `)`, `b` | Parentheses |
| `[`, `]` | Square brackets |
| `{`, `}`, `B` | Curly braces |
| `<`, `>` | Angle brackets |
| `t` | HTML/XML tag |

For example, `ci"` changes the content inside double quotes, and `dap` deletes an entire paragraph including surrounding blank lines.

## Registers and Marks

- **Registers**: `"a` through `"z` for named registers, `"0` for the yank register, `""` for the default register. Use `"{register}{operator}` to specify a register.
- **System clipboard**: `"+` is the clipboard you share with other programs. `"+yy` copies a line to it, and `"+p` pastes from it.
- **Marks**: `m{a-z}` to set a mark, `` `{a-z} `` to jump to a mark's exact position, `'{a-z}` to jump to the beginning of the marked line.

## Macros

Record macros with `q{register}` and play them back with `@{register}`. Repeat the last macro with `@@`. Macros can include any sequence of Normal mode commands, motions, and Insert mode text entry.

## With Noteriv's Own Shortcuts

- **Noteriv's shortcuts work in every mode**, such as `Ctrl+P` for Quick Open, `Ctrl+Shift+P` for the command palette and `Ctrl+S` to save. The exception is `Ctrl` with one of `A B C D F I O Q R U V X Y [`: in Normal and Visual modes these are Vim's. `Ctrl+F` scrolls down a page there, for example, and searches the note in Insert mode.
- **Formatting shortcuts** such as `Ctrl+I` for italics work in Insert mode.
- **Links**: in Normal mode, `gd` on a wiki link or a Markdown link opens what it leads to.
- **Hidden properties**: while the [properties](../features/properties.md) are shown above the note instead of in it, Vim leaves them alone. `gg` goes to the first line of the text, and `:%s` and `/` do not reach into them. To edit the YAML with Vim's keys, use Source mode.
- **Live mode** draws the note as it always does. The line the cursor is on shows its Markdown.

## Limitations

The Vim emulation is extensive but not identical to full Vim:

- **Vimscript**: a `.vimrc` is not read.
- **Plugins**: Vim plugins such as surround and commentary are not available.
- **Commands**: only some of Vim's `:` commands are there.
- **Split commands**: `:sp` and `:vsp` are not supported. Use Noteriv's [split editor](./split-editor.md) instead.
- **Terminal**: `:terminal` is not available.
