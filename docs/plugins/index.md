---
title: Plugins
order: 1
---

# Plugins

Noteriv has a community plugin system that lets you extend the app with new commands, sidebar panels, status bar items, settings tabs, and custom behavior. Plugins are JavaScript files that run inside the app and interact with your notes through a sandboxed API.

## How Plugins Work

Each plugin is a folder inside your vault's `.noteriv/plugins/` directory. The folder contains a `manifest.json` that describes the plugin and a `main.js` (or other entry file) that contains the plugin code. When a plugin is enabled, Noteriv loads its entry file, executes it in a sandboxed environment, and calls the plugin's `onLoad` function with an API object.

Plugins can:

- Register new commands in the command palette
- Add items to the status bar
- Add panels to the sidebar
- Add tabs to the settings modal
- Read and write files in the vault
- Listen for events (file open, file save, editor change, etc.)
- Insert text into the editor
- Register custom renderers for fenced code blocks (e.g. diagrams, charts, chess boards)
- Show notification messages

## Installing Plugins

### From the Community Repository

The easiest way to install plugins is through the built-in community browser:

1. Open **Settings** > **Plugins**.
2. Click **Browse Community Plugins**.
3. Find a plugin you want and click **Install**.
4. Toggle the plugin **On** to enable it.

Community plugins are hosted in the [NoterivPlugins](https://github.com/thejacedev/NoterivPlugins) GitHub repository. The app downloads the plugin's `manifest.json` and `main.js` files and saves them to `.noteriv/plugins/{plugin-id}/` in your vault.

### From a Local Folder

If you have a plugin folder on your computer (from a developer or downloaded manually):

1. Open **Settings** > **Plugins**.
2. Click **Install from Folder**.
3. Select the folder containing the plugin's `manifest.json` and `main.js`.
4. The plugin is copied to `.noteriv/plugins/` and appears in the plugin list.

### Manual Installation

Copy the plugin folder directly into your vault:

```
your-vault/
  .noteriv/
    plugins/
      my-plugin/
        manifest.json
        main.js
```

The plugin will appear in Settings > Plugins the next time the vault is opened: after a restart, or after switching to another vault and back.

## Enabling and Disabling Plugins

Each plugin can be toggled on or off individually from **Settings** > **Plugins**. The enabled/disabled state is stored in `.noteriv/plugin-config.json`:

```json
{
  "enabled": ["daily-stats", "word-count"]
}
```

When a plugin is disabled, its `onUnload` function is called, and all of its registered commands, status bar items, sidebar panels, and event handlers are removed. The plugin files remain on disk.

## Plugin Isolation

Plugins are per-vault. Each vault has its own `.noteriv/plugins/` directory and its own `plugin-config.json`. A plugin installed in one vault is not visible in another vault. This means you can have different plugins enabled for different projects.

When you switch to another vault, the plugins of the vault you leave are stopped, as if they were disabled, and those of the vault you open are started. A plugin that is enabled in both is stopped and started again, so it never reads or writes in the vault you left.

This works since 4.8.0. Up to 4.7.0 the plugins of the vault that was open at the start kept running after a switch, and went on using that vault's files until the app was restarted.

## Uninstalling Plugins

To remove a plugin entirely:

1. Open **Settings** > **Plugins**.
2. Find the plugin and click **Uninstall**.
3. Confirm the removal.

This calls the plugin's `onUnload` function, removes it from the enabled list, and deletes the plugin's folder from `.noteriv/plugins/`.

## Plugin Events

Plugins can listen for the following events:

| Event | Fired When |
|---|---|
| `file-open` | A file comes to the front, by opening it or by choosing its tab (since 4.8.0) |
| `file-save` | A note or board is saved from the main window, by hand or by autosave (since 4.8.0) |
| `editor-change` | The text of the open note changes (since 4.8.0) |
| `plugin-loaded` | A plugin finishes loading |
| `plugin-unloaded` | A plugin is unloaded |

Up to 4.7.0 only the last two were sent. The names `file-create`, `file-delete`, `vault-change` and `layout-change` are reserved: a plugin can listen for them, but the app does not send them yet. A plugin does not need `vault-change` to follow a switch, because it is started again in the vault that is opened.

See [api.events](./creating-plugins.md#api-events) for what each event brings along.

## Security

Plugins run in the same WebView as the application. While they are sandboxed through the `Function` constructor (they cannot directly invoke Tauri commands or reach the Rust backend), they do have access to the Plugin API, which includes reading and writing vault files.

Only install plugins from sources you trust. Review a plugin's code before enabling it if you are unsure. The community repository is curated, but third-party plugins may not be reviewed.

## Creating Your Own Plugin

If you want to build a plugin, see [Creating Plugins](./creating-plugins.md) for the full API reference and a step-by-step tutorial.

## Troubleshooting

### Plugin fails to load

Check the plugin list in Settings for an error message. Common causes:

- **Missing manifest.json**: The plugin folder must contain a valid `manifest.json`.
- **Invalid main.js**: The entry file has a syntax error. Check the browser console for details.
- **Missing exports**: The entry file must export `onLoad` (and optionally `onUnload`).

### Plugin commands not appearing

Make sure the plugin is enabled (toggled on) in Settings. Commands are only registered when the plugin's `onLoad` function runs successfully.

### Plugin causes errors

Disable the plugin in Settings. If you cannot access Settings, edit `.noteriv/plugin-config.json` and remove the plugin ID from the `enabled` array, then restart the app.
