---
title: Fonts
order: 4
---

# Fonts

Since 4.14.0 you can use your own fonts in the desktop app without installing them on the computer: copy the font files into the vault. The interface, note text and code each have a font of their own, with as many as eight fallbacks behind it, and a note can name its own font.

Noteriv comes with Inter and JetBrains Mono, which are used until you choose others.

## Add Fonts to a Vault

1. Open **Settings > Editor** and find **Fonts in this vault**.
2. Click **Open Folder**. This makes the vault's `.noteriv/fonts` folder when it is not there yet and shows it in your file manager. Its name starts with a dot, so file managers hide it otherwise.
3. Copy your font files into it. Folders inside it are fine too.
4. Go back to Noteriv. The fonts are listed there, and you can choose them right away.

TTF, OTF, WOFF and WOFF2 files work. A collection (`.ttc` or `.otc`) does not: take the font you need out of it first. A file that cannot be used is listed with the reason.

**Weights and styles are found by themselves.** Noteriv reads what each file is (light, regular, bold, italic and so on) from the file, puts the files of one font together, and uses the right one for bold and italic text. File names do not matter. A variable font works with all of its weights. When a download holds the same font in several forms, one of them is used.

Fonts belong to the vault they are in. The choice in Settings is the same for every vault: in a vault without that font, the next one in your list is used.

## Choose Fonts

These are in **Settings > Editor**:

| Setting | Where it is used |
|---|---|
| **Interface font** | Everything around the notes: the file list, tabs, menus and dialogs |
| **Text font** | Note text in Live and Preview, sticky notes, previews, cards on a canvas, mind maps and slides |
| **Code font** | Source mode, and code inside notes |
| **Emoji font** | The emoji in notes and in the app |

Each list shows the fonts of the vault first. **Another font…** takes the name of a font that is installed on your computer.

Diagrams (Mermaid) and drawings keep their own fonts.

### Fallback Fonts

A font rarely has every letter there is. Under each font you can **add a fallback**: a font for the letters the first one does not have. Use the arrows to change the order. For each letter, Noteriv uses the first font in the list that has it.

For Persian and English in the same notes, for example, choose Inter as the text font and Vazirmatn as its fallback: English is shown in Inter and Persian in Vazirmatn. The other way around, Vazirmatn is used for both, because it has Latin letters too.

### Color Emoji

Copy a color emoji font, such as Noto Color Emoji or Twemoji, into the fonts folder and choose it under **Emoji font**. Digits and other text still come from your text font. **The computer's own** goes back to the emoji of your system.

In the AppImage, an emoji font with color gradients is shown with flat colors, as the system's own is there.

## A Font for One Note

Name a font in the note's [properties](../features/properties.md):

```markdown
---
font: "Vazirmatn"
---
```

It takes the place of the text font wherever the note is shown: in Live and Preview, in a window of its own, embedded in another note, on a canvas and in slides. Code in the note keeps the code font, and so does Source mode.

You can name several, in the order they are tried. Letters that none of them has come from the fonts in Settings.

```markdown
---
font: [Vazirmatn, Noto Naskh Arabic]
---
```

The name can be a font in the vault's fonts folder or one that is installed on your computer. `serif`, `sans-serif`, `monospace` (your code font) and `system` work as well.

A PDF is made in the note's font too. Without one it has a serif font of its own, as before; your fallback fonts and your emoji font are used in it for the letters that font does not have. An exported HTML page names the font but does not contain it: whoever opens the page sees it when they have the font installed.

The phone app does not use fonts from the vault, and ignores the `font` property.

## Fonts in CSS Snippets

A [CSS snippet](./css-snippets.md) can use a font from the folder by its name, without an `@font-face` rule. This one sets headings in another font:

```css
.md-h1,
.md-h2,
.md-h3 {
  font-family: "Playfair Display", var(--text-font);
}
```

`var(--text-font)` stands for the fonts from Settings or from the note, for the letters the first one does not have. `var(--editor-font)` is the code font and `var(--font-sans)` the interface font.

A font in the vault with the name of one Noteriv has itself is called `Inter (vault)` or `JetBrains Mono (vault)`.

## Fonts and Sync

[Git sync](../sync/git-sync.md) takes the fonts folder along, so your other computers have the fonts as well. Folder sync, WebDAV, S3 and SelfHost do not carry it, like [the rest of `.noteriv`](../sync/what-syncs.md): copy the folder by hand there.

Check the license of a font before you share a vault with it in it.
