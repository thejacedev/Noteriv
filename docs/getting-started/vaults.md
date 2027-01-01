---
title: Vaults
order: 4
---

# Vaults

A vault is the fundamental organizational unit in Noteriv. Understanding how vaults work will help you structure your notes effectively, whether you keep everything in one place or spread your work across several focused workspaces.

## What is a vault?

A vault is a folder on your filesystem that Noteriv treats as a self-contained workspace. Everything inside that folder -- markdown files, subfolders, images, attachments, drawings, canvases -- belongs to that vault. When you open a vault in Noteriv, the sidebar shows its file tree, the search indexes its contents, the graph view maps its links, and sync operates on its files.

There is nothing special about the folder itself. It is a regular directory that you can browse in your file manager, open in a terminal, or process with other tools. Noteriv stores its own configuration (plugins, themes, CSS snippets, trash) in a `.noteriv/` subdirectory inside the vault, but your notes are plain `.md` files at the top level and in whatever subfolder structure you create.

## Vault configuration storage

Noteriv stores vault metadata in a JSON config file (`~/.config/Noteriv/config.json` on Linux, equivalent locations on macOS / Windows) on desktop, and `AsyncStorage` on mobile. This configuration includes:

- **Vault metadata** -- Each vault has an ID, a display name, and the absolute path to its folder on disk.
- **Git remote** -- If you connected GitHub sync, the remote URL is stored alongside the vault.
- **Auto-sync setting** -- Whether the vault should automatically sync changes.
- **Active vault** -- Which vault was last open, so Noteriv can restore it on launch.

This configuration is stored outside the vault folder itself, in the standard application data directory for your OS:

| Platform | Config location |
|---|---|
| Linux | `~/.config/noteriv/` |
| Windows | `%APPDATA%/noteriv/` |
| macOS | `~/Library/Application Support/noteriv/` |

The vault folder only contains your notes and the `.noteriv/` directory for vault-specific customization (plugins, themes, snippets, trash).

## Creating a vault

You can create a new vault in two ways:

### During first launch

The setup wizard walks you through creating your first vault. See the [Quickstart](quickstart.md) guide for a detailed walkthrough.

### From the vault switcher

After your first vault is set up, you can create additional vaults at any time:

1. Click the vault name in the top-left corner of the sidebar to open the vault switcher dropdown.
2. Click **New vault** at the bottom of the dropdown.
3. The setup wizard opens again, letting you name the new vault, pick its location, and optionally connect GitHub sync.

You can also create a vault from an existing folder that already contains markdown files. Choose "Open folder" in the wizard and point it to your existing notes directory. Noteriv indexes the folder and displays all your files immediately.

### A vault keeps its name

A vault's name is also saved in the vault, in `.noteriv/vault.json` (since 4.10.0). When you open the folder as a vault again, for example after you removed it from Noteriv, installed Noteriv anew or moved the folder to another computer, it has its name and the setup does not ask for one. Click **Change** beside the name to give it another.

A vault from before 4.10.0 gets this file the next time you open it. Noteriv's own sync leaves the file out, so the same vault can have another name on each of your computers.

### A vault's icon

A vault can have an emoji as its icon, to tell it from the others at a glance (since 4.13.0). When you create a new vault, click the smiley beside its name to pick an emoji (since 4.14.0). The icon doesn't change the name or the folder path. To change it later, open the vault switcher, point at the vault and click the smiley. **Remove** takes it away again. The icon is shown before the vault's name in the title bar and in the vault switcher.

It is saved beside the name in `.noteriv/vault.json`, so the vault has it again when you open the folder anew. Like the name, it is not synced: each of your computers can have its own.

## Switching between vaults

Click the vault name in the sidebar to open the vault switcher. It shows all your vaults with their names and file paths. Click any vault to switch to it. Noteriv saves the state of your current vault (the open tabs, the file list and, since the version after 3.4.0, the side panels) and restores the state of the vault you switch to. See [Each Vault Opens the Way You Left It](../features/workspaces.md#each-vault-opens-the-way-you-left-it).

You can also switch vaults from the command palette (`Ctrl+Shift+P`) with **Switch to Vault 1**, **Switch to Vault 2** and so on. The number is the vault's place in that list.

### From the app's icon

On Linux, your vaults can be listed when you right-click Noteriv's icon in the app launcher or the dock, so that you open the one you want with one click. Switch on **Vaults in the app icon's menu** in Settings > General (off by default, since 4.10.0). If Noteriv is running already, it switches to that vault.

The list is part of the app's menu entry, its `.desktop` file. Noteriv keeps it up to date when it starts and when you add or remove a vault, and takes it out again when you switch the setting off:

- **Installed from a package** (`.deb`, `.rpm`): a copy of the entry with your vaults goes into `~/.local/share/applications`, where it takes the place of the package's own. Switching the setting off removes the copy.
- **AppImage**: the vaults are added to the entry that an app such as AppManager or Gear Lever made for it. Nothing else in that file is changed. An AppImage without such an entry has no icon to right-click.
- **Flatpak**: not possible, because an app in a Flatpak cannot change its entry. The setting is not shown there.

Whether the list is shown is up to your desktop. GNOME and KDE Plasma are among those that can.

Each vault is independent. Switching vaults changes the entire workspace: the file tree, open tabs, search scope, graph view, sync configuration, and installed plugins all switch to the new vault's state.

## Multiple vaults for different projects

Using multiple vaults is a good way to keep different areas of your life separated:

- **Personal** -- Journal entries, reading notes, personal projects, life admin.
- **Work** -- Meeting notes, project documentation, task tracking, team knowledge base.
- **Research** -- Academic papers, literature reviews, experiment logs, thesis drafts.
- **Learning** -- Course notes, flashcards, study guides, tutorial walkthroughs.

Each vault can have its own sync setup. Your work vault might sync to a company GitHub repository, your personal vault might sync to a private repo, and your research vault might not sync at all.

Each vault can also have different plugins, themes, and CSS snippets enabled. Your work vault might have a clean, minimal theme while your personal vault uses a more colorful one.

## Vault contents

A typical vault might look like this on disk:

```
My Notes/
├── .noteriv/              Noteriv configuration (auto-created)
│   ├── plugins/           Installed plugins
│   ├── themes/            Custom themes
│   ├── snippets/          CSS snippets
│   ├── trash/             Soft-deleted notes (restorable)
│   ├── bookmarks.json     Bookmarks and bookmark groups
│   ├── pinned-notes.json  The notes pinned to the home screen
│   ├── types.json         The types chosen for properties
│   ├── vault.json         The vault's name and icon
│   └── workspaces.json    Saved workspace layouts
├── Daily/                 Daily notes folder
│   ├── 2026-03-18.md
│   ├── 2026-03-19.md
│   └── 2026-03-20.md
├── Projects/              Project notes
│   ├── Project Alpha/
│   │   ├── overview.md
│   │   └── tasks.md
│   └── Project Beta/
│       └── notes.md
├── Templates/             Note templates
│   ├── meeting.md
│   └── journal.md
├── welcome.md
└── ideas.md
```

All of this is standard files and folders. You can create, rename, move, and delete them from within Noteriv or from your file manager. If you modify files externally (from another editor, from the MCP server, or from a git pull), Noteriv's vault file watcher detects the changes and automatically refreshes the sidebar and any open files.

## Managing vault files

Inside a vault, you can organize your notes however you like:

- **Create files** with `Ctrl+N` or by right-clicking in the sidebar. Where `Ctrl+N` puts the note is a setting: see [File Settings](../features/file-settings.md#where-new-notes-go).
- **Create folders** with `Ctrl+Shift+N` or by right-clicking in the sidebar.
- **Rename** files and folders by right-clicking and selecting "Rename" or by pressing F2.
- **Move** files by dragging them in the sidebar from one folder to another.
- **Reorder** files within a folder by dragging them up or down. The custom order is saved per-vault. You can also sort the list by name or date: see [File List](../features/file-list.md#sort-order).
- **Delete** files by right-clicking and selecting "Delete" or "Move to Trash". Deleted files and folders go to the vault's `.trash/` folder and can be restored from the Trash panel. To send deleted files to your computer's own trash instead, see [Deleted Files](../features/file-settings.md#deleted-files).
- **Multi-select** files with `Ctrl+Click` (toggle individual files) or `Shift+Click` (select a range). Then right-click to merge, delete, or move the selection in bulk.

## Deleting a vault

To remove a vault from Noteriv:

1. Open the vault switcher by clicking the vault name.
2. Hover over the vault you want to remove and click the X button.
3. Confirm the deletion.

Deleting a vault from Noteriv removes it from the app's configuration only. **Your files are not deleted.** The folder and all its contents remain on disk. You can re-add the folder as a vault at any time by creating a new vault and choosing "Open folder".

You need at least one vault, so you cannot delete the last remaining vault. If you want to start over, create a new vault first, then delete the old one.

## Git sync per vault

Each vault can have its own GitHub sync configuration:

- **Git remote** -- The GitHub repository URL for this vault.
- **Auto-sync** -- Whether to automatically push changes at a regular interval.
- **Sync on save** -- Whether to push immediately after every manual save.
- **Pull on open** -- Whether to pull the latest changes when opening the vault.

You can manage a vault's git settings from the vault switcher by clicking the git icon next to a vault that has a remote configured.

## Vault-specific customization

Each vault stores its own customizations in the `.noteriv/` directory:

- **Plugins** -- Installed plugins live in `.noteriv/plugins/<plugin-id>/`. Each plugin has a `manifest.json` and a `main.js`. You can enable or disable plugins per vault.
- **Themes** -- Custom themes live in `.noteriv/themes/`. Install community themes from the Theme Picker or create your own.
- **CSS Snippets** -- Custom CSS files live in `.noteriv/snippets/`. Toggle them individually to fine-tune the editor and preview appearance.
- **Trash** -- Soft-deleted notes live in the vault's `.trash/` folder, the one Obsidian uses, and where each came from is noted in `.noteriv/trash-info/`. Open the Trash panel to browse and restore deleted notes. See [the vault's trash folder](../features/file-settings.md#the-vault-s-trash-folder).
- **Bookmarks, property types and layouts** -- Your [bookmarks](../features/bookmarks.md) are kept in `.noteriv/bookmarks.json`, the types you choose for [properties](../features/properties.md) in `.noteriv/types.json`, and saved [workspace layouts](../features/workspaces.md) in `.noteriv/workspaces.json` (after 2.4.13). Folder sync and WebDAV sync can carry these three files. When two devices have changed one of them, the newer file replaces the other whole and nothing is merged: see [Vault Settings](../sync/what-syncs.md#vault-settings).

## Tips for vault organization

- **Start simple.** Do not over-engineer your folder structure upfront. Start with a flat list of notes and organize into folders as patterns emerge.
- **Use wiki-links liberally.** Linking notes together with `[[double brackets]]` is more powerful than folder hierarchy for discovering connections. The graph view and backlinks panel help you navigate these connections.
- **Use tags for cross-cutting categories.** Folders enforce a single hierarchy. Tags like `#project/alpha` and `#status/in-progress` let you categorize notes along multiple dimensions.
- **Keep templates in a dedicated folder.** When you use `Ctrl+T` to insert a template, Noteriv looks for files in a Templates folder.
- **Let daily notes accumulate.** Daily notes in a `Daily/` folder serve as a chronological log. Use the calendar beside your notes to browse them by date.
