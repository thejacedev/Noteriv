---
title: Export as .zip
order: 24
---

# Export as .zip

Pack a note, a folder or the whole vault into one .zip file, to send it to someone, keep a copy, or move it to another app. This is in the desktop app since 4.5.0.

## How to Export

| To export | Do this |
|---|---|
| A note | Right-click it in the file list and choose **Export as .zip** |
| A folder | Right-click it in the file list and choose **Export as .zip** |
| The whole vault | Right-click the empty part of the file list and choose **Export Vault as .zip**, or run **Export Vault as .zip** from the [command palette](./command-palette.md) |

Choose a name and a place for the file. When it is done, the status bar says how many files it holds.

## What Is in the File

**A folder** is packed with everything in it: notes, pictures, PDFs, and folders inside it, empty ones too. Unpacking the .zip gives you the folder back. **The vault** is packed the same way, under the name of its folder.

**A note** is packed with the files it embeds, such as `![[photo.png]]` or `![](chart.svg)`, wherever in the vault they are. When it embeds another note, that note and what it embeds come along. Every file keeps its place in the vault, so the embeds still work when you unpack the .zip and open it as a vault. Files it only links to are not packed. A note that embeds nothing is the only file in the .zip.

Things to know:

- **Hidden files and folders are left out**, as they are in the file list. That covers everything whose name starts with a dot: `.git` (the history of a synced vault), `.trash` (deleted notes) and `.noteriv` (the vault's settings, themes, bookmarks and layouts).
- **A link on the disk** (a symbolic link) to a file is packed as that file, when Noteriv may read it. A link to a folder is not followed, and the status bar names it.
- **If something could not be read**, the rest is still exported and the status bar names what was left out.
- **An export that fails** leaves no half-finished file behind, and a .zip that was already there stays as it was.
- The notes themselves are not changed.

## Unsaved Changes

The .zip is made from the files on disk. With auto-save on, Noteriv saves your open notes first. With auto-save off, it asks when a note you are exporting has unsaved changes: **Save** saves it first, and **Export Without Saving** packs the version on disk.

## Related

- To bring a .zip from another app in, see [Importing](../getting-started/importing.md).
