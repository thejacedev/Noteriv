---
title: Creating Plugins
order: 2
---

# Creating Plugins

This guide walks you through creating a Noteriv plugin from scratch, covering the plugin structure, manifest format, API methods, event handling, and a complete example.

## Plugin Structure

A plugin is a folder inside `.noteriv/plugins/` containing at minimum two files:

```
.noteriv/plugins/my-plugin/
  manifest.json
  main.js
```

You can include additional files (utility modules, assets, etc.), but Noteriv only loads the entry file specified in the manifest.

## Manifest Format

The `manifest.json` file describes your plugin to Noteriv:

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "description": "A brief description of what this plugin does.",
  "author": "Your Name",
  "minAppVersion": "1.0.0",
  "main": "main.js"
}
```

### Manifest Fields

| Field | Type | Required | Description |
|---|---|---|---|
| `id` | string | Yes | Unique plugin identifier. Should match the folder name. Use lowercase with hyphens. |
| `name` | string | Yes | Human-readable display name shown in Settings. |
| `version` | string | Yes | Semantic version of your plugin (e.g., `1.0.0`). |
| `description` | string | Yes | Short description of what the plugin does. |
| `author` | string | Yes | Your name or handle. |
| `minAppVersion` | string | No | Minimum Noteriv version required. If set, the plugin is not started on an older version, and the Plugin Manager says why (since 4.8.0; ignored before). |
| `main` | string | Yes | Path to the entry JavaScript file, relative to the plugin folder. |
| `locales` | string[] | No | Desktop language codes for this plugin's translation files, e.g. `["fr", "de"]`. |

## Entry File

The entry file (`main.js`) must export two functions using CommonJS `module.exports`:

```javascript
module.exports.onLoad = function(api) {
  // Called when the plugin is enabled.
  // Use the api object to register commands, read files, etc.
};

module.exports.onUnload = function() {
  // Called when the plugin is disabled, and when another vault is opened.
  // Clean up any resources, intervals, or event listeners.
};
```

The `onLoad` function receives the Plugin API object as its only argument. The `onUnload` function receives no arguments and should clean up anything the plugin created.

Both functions can be synchronous or return a Promise (async).

A plugin belongs to one vault. When the user opens another vault, `onUnload` is called, and the plugin is started again if the other vault has it too, with an `api` for that vault. Once a plugin is stopped its old `api` does nothing any more, so a timer it forgot cannot change a file or a note of either vault. File calls work until the Promise of `onUnload` is done, so that is the place to save something. (Since 4.8.0; up to 4.7.0 plugins were not stopped on a switch.)

## Plugin API Reference

The API object passed to `onLoad` has six namespaces: `vault`, `ui`, `events`, `editor`, `markdown`, and `app`.

### api.i18n (desktop)

Since 4.14.0. The plugin follows **Settings → General → Language**. The read-only
`api.i18n.language` is the resolved code, even when **System** is selected.
List your supported codes in the manifest's `locales` array and put a UTF-8 JSON
file in `locales/<code>.json` beside `main.js`. For example, `locales/fr.json`
could contain the following entries.

```json
{
  "Say hello": "Dire bonjour",
  "Hello, {name}!": "Bonjour, {name} !"
}
```

Use `api.i18n.t("Hello, {name}!", { name: "Ada" })` to get the translated text.
A missing entry falls back to the desktop translation, then the original English.
Your strings are private to your plugin. Installing the plugin, from a folder or
from the Community list, brings the declared files for supported languages along. Reload the plugin after editing its files.

Register commands and settings tabs again with the same IDs on `language-change`
to update their labels. The example in `desktop/examples/plugins/local-greeting`
shows both. Enable it, switch to French, and search for **Dire bonjour** in the
command palette. Switching back to English restores **Say hello**.

### api.vault

File operations within the vault.

| Method | Signature | Description |
|---|---|---|
| `read` | `(path: string) => Promise<string \| null>` | Read a file's content by relative path. Returns `null` if not found. |
| `write` | `(path: string, content: string) => Promise<boolean>` | Write content to a file. Creates parent directories. Returns `true` on success. |
| `list` | `(dir?: string) => Promise<Array<{path, name, isDir}>>` | List entries in a directory. Omit `dir` to list vault root. |
| `exists` | `(path: string) => Promise<boolean>` | Check if a file exists. |
| `delete` | `(path: string) => Promise<boolean>` | Delete a file. Returns `true` on success. |

**Example -- read a file**:
```javascript
const content = await api.vault.read("Projects/roadmap.md");
if (content) {
  console.log("Roadmap has", content.split("\n").length, "lines");
}
```

### api.ui

Register UI elements and show notifications.

| Method | Signature | Description |
|---|---|---|
| `addCommand` | `(cmd: PluginCommand) => void` | Register a command in the command palette. |
| `removeCommand` | `(id: string) => void` | Remove a previously registered command. |
| `addStatusBarItem` | `(item: StatusBarItem) => void` | Add an item to the status bar. |
| `removeStatusBarItem` | `(id: string) => void` | Remove a status bar item. |
| `addSidebarPanel` | `(panel: SidebarPanel) => void` | Add a panel to the sidebar. |
| `removeSidebarPanel` | `(id: string) => void` | Remove a sidebar panel. |
| `addSettingsTab` | `(tab: SettingsTab) => void` | Add a tab to the settings modal. |
| `removeSettingsTab` | `(id: string) => void` | Remove a settings tab. |
| `showNotice` | `(message: string, duration?: number) => void` | Show a message in the status bar; line breaks in it become spaces. Duration is in milliseconds (default: 4000). Since 4.8.0; up to 4.7.0 nothing was shown. |

**PluginCommand object**:
```javascript
{
  id: "my-command",        // Unique within the plugin
  name: "Do Something",    // Shown in the command palette
  icon: "★",               // Optional, not shown anywhere yet
  hotkey: "Ctrl+Shift+X",  // Optional keyboard shortcut
  callback: () => { /* ... */ }
}
```

**StatusBarItem object**:
```javascript
{
  id: "my-status",
  text: "Ready",
  title: "Plugin status",    // Tooltip
  onClick: () => { /* ... */ }
}
```

**SidebarPanel object**:
```javascript
{
  id: "my-panel",
  title: "My Panel",
  icon: "☰",                 // Its button: see below
  render: (container) => {
    container.innerHTML = "<p>Panel content here.</p>";
    // Return a cleanup function (optional)
    return () => { container.innerHTML = ""; };
  }
}
```

The panel gets a button in the bar on the left edge of the window. `icon` is what the button shows:

- **One or two characters**, such as `"☰"` or `"📊"`.
- **An SVG image**, as its text: `` `<svg viewBox="0 0 24 24">…</svg>` `` (since 4.10.0). Draw it with `currentColor` and it takes the color of the other buttons, in every theme and when it is pointed at. With colors of its own, it keeps them.
- **Any other image**, as a `data:` address: `"data:image/png;base64,…"` (since 4.10.0). It is shown 18 pixels high, so 36 × 36 pixels is a good size.

```javascript
icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
  <path d="M4 20V10M12 20V4M20 20v-7"/>
</svg>`,
```

The image has to be in the plugin's code. A file name or a web address does not work: only `manifest.json` and `main.js` are installed with a community plugin, and a web address would be asked for each time the app starts. Without an icon that can be shown, the button has a general one.

**SettingsTab object**:
```javascript
{
  id: "my-settings",
  name: "My Plugin",
  render: (container) => {
    container.innerHTML = "<label>Setting: <input type='text' /></label>";
  }
}
```

### api.events

Subscribe to application events.

| Method | Signature | Description |
|---|---|---|
| `on` | `(event: string, handler: Function) => void` | Register an event listener. |
| `off` | `(event: string, handler: Function) => void` | Remove an event listener. |
| `emit` | `(event: string, ...args: any[]) => void` | Emit an event (for inter-plugin communication). |

**Available events**:

| Event | The handler is given |
|---|---|
| `file-open` | The file's path, or `null` when the last tab was closed |
| `file-save` | The file's path |
| `editor-change` | Nothing; ask `api.editor.getContent()`. It comes with every key pressed, so wait a moment before doing anything slow |
| `plugin-loaded`, `plugin-unloaded` | The plugin's ID |
| `language-change` | The new resolved desktop language code |

A plugin that has just started is not sent `file-open` for a note that is open already: read `api.app.currentFile` in `onLoad` for that one.

A path is given as `api.vault` takes it: from the vault's folder, with `/`. A file from outside the vault has its full path. [Plugin Events](./index.md#plugin-events) lists the versions and the events that are not sent yet.

**Example**:
```javascript
function onFileSave(filePath) {
  api.ui.showNotice(`Saved: ${filePath}`);
}
api.events.on("file-save", onFileSave);
```

### api.editor

Interact with the active editor.

| Method | Signature | Description |
|---|---|---|
| `getContent` | `() => string \| null` | Get the full content of the active editor. Returns `null` if no file is open. |
| `setContent` | `(content: string) => void` | Replace the entire editor content. |
| `insertAtCursor` | `(text: string) => void` | Insert text at the current cursor position. Since 4.8.0 `insertText` is the same. |
| `getSelection` | `() => string` | Get the currently selected text. Returns empty string if nothing is selected. |
| `replaceSelection` | `(text: string) => void` | Replace the current selection with new text. |
| `getCursorPosition` | `() => {line: number, ch: number}` | Get the cursor position. Lines are counted from 1, characters from 0. |

**Example -- insert a timestamp**:
```javascript
api.ui.addCommand({
  id: "insert-timestamp",
  name: "Insert Timestamp",
  callback: () => {
    const now = new Date().toISOString();
    api.editor.insertAtCursor(now);
  }
});
```

### api.markdown

Register a custom renderer for a fenced code-block language, so a block like ` ```my-lang ` renders as something other than plain code — a diagram, a chart, a chess board, etc.

| Method | Signature | Description |
|---|---|---|
| `registerCodeBlockProcessor` | `(language: string, processor: (source: string, el: HTMLElement, ctx) => void \| (() => void)) => void` | Render fenced code blocks of `language` by mutating `el`. Return a cleanup function if the processor sets up listeners or timers. |
| `unregisterCodeBlockProcessor` | `(language: string) => void` | Remove a processor your plugin registered. Also done automatically when the plugin is disabled. |

The `ctx` argument passed to the processor has `{ source, language, sourcePath }` — `source` duplicates the first argument (kept for symmetry with Obsidian's API), `language` is the fence language as registered (lowercased), and `sourcePath` is the vault-relative path of the note being rendered when known (may be `null`).

Notes:
- `dataview` and `mermaid` are reserved — Noteriv renders these natively and a plugin cannot override them.
- The processor can be called more than once for the same block (e.g. when it scrolls back into view or the block's content changes), so clean up and re-create any state each call rather than assuming it runs once.
- This only affects the editor's live-preview and reading-mode rendering. It does **not** run during export or publish (`markdown-to-html.ts` has its own, separate pipeline) — a code block rendered by your processor will export as plain `<pre><code>`.

**Example -- render block content uppercased**:
```javascript
api.markdown.registerCodeBlockProcessor("shout", (source, el) => {
  el.textContent = source.toUpperCase();
});
```

See the Chessboard plugin example (`desktop/examples/plugins/chessboard/` in this repository) for a complete example that parses FEN and draws an SVG chess diagram.

#### Mobile support

The Noteriv mobile app can run `registerCodeBlockProcessor` plugins too, but needs one extra manifest field since it can't execute every installed plugin's code just to discover which languages it handles the way desktop does at startup:

```json
{
  "codeBlockLanguages": ["my-lang"]
}
```

Add this array to your `manifest.json` listing every language your plugin registers a processor for. Without it, the mobile app has no way to know your plugin should run for a given fence language, even if it's installed and enabled.

Mobile also runs your `main.js` in a different sandbox than desktop: each code block gets its own disposable WebView (there's no `document`/DOM-safe eval inside the React Native app itself), your `onLoad` is called fresh for every block that needs it, and only a reduced API surface is available inside that WebView — `api.markdown`, a no-op `api.ui.showNotice`, and a static, read-only `api.app`. `api.vault`, `api.events`, and `api.editor` are **not** available on mobile.

### api.app

Read-only application state.

| Property | Type | Description |
|---|---|---|
| `version` | string | The current Noteriv app version. (Up to 4.7.0 it was always `1.3.0`.) |
| `vaultPath` | string \| null | Absolute path to the active vault. |
| `currentFile` | string \| null | Path of the open file, given as in the events. Read it from `api.app` each time you need it. (Up to 4.7.0 it was the full path of the file that was open when the plugin started.) |

## Complete Example: Word Count Plugin

Here is a full plugin that adds a word count to the status bar, updates it when the editor content changes, and adds a command to show a detailed word count notice.

**manifest.json**:
```json
{
  "id": "word-count",
  "name": "Word Count",
  "version": "1.0.0",
  "description": "Shows a live word count in the status bar.",
  "author": "Noteriv Community",
  "main": "main.js"
}
```

**main.js**:
```javascript
let api = null;
let changeHandler = null;

function countWords(text) {
  if (!text) return 0;
  return text.split(/\s+/).filter(Boolean).length;
}

function updateCount() {
  const content = api.editor.getContent();
  const words = countWords(content);
  api.ui.addStatusBarItem({
    id: "word-count",
    text: words === 1 ? "1 word" : words + " words",
    title: "Word count for current note",
    onClick: () => {
      const chars = (content || "").length;
      const lines = (content || "").split("\n").length;
      api.ui.showNotice(
        "Words: " + words + " | Characters: " + chars + " | Lines: " + lines,
        5000
      );
    }
  });
}

module.exports.onLoad = function(pluginApi) {
  api = pluginApi;

  // Initial count
  updateCount();

  // Update on editor changes
  changeHandler = () => updateCount();
  api.events.on("editor-change", changeHandler);
  api.events.on("file-open", changeHandler);

  // Add a command for detailed stats
  api.ui.addCommand({
    id: "show-word-count",
    name: "Show Word Count",
    callback: () => {
      const content = api.editor.getContent() || "";
      const words = countWords(content);
      const chars = content.length;
      const lines = content.split("\n").length;
      const readTime = Math.ceil(words / 200);
      api.ui.showNotice(
        "Words: " + words +
        "\nCharacters: " + chars +
        "\nLines: " + lines +
        "\nReading time: ~" + readTime + " min",
        6000
      );
    }
  });
};

module.exports.onUnload = function() {
  if (changeHandler && api) {
    api.events.off("editor-change", changeHandler);
    api.events.off("file-open", changeHandler);
  }
  api = null;
  changeHandler = null;
};
```

## Plugin ID Namespacing

When you register commands, status bar items, sidebar panels, or settings tabs, Noteriv automatically prefixes their IDs with your plugin ID. For example, if your plugin ID is `word-count` and you register a command with ID `show-stats`, the internal ID becomes `word-count:show-stats`. This prevents conflicts between plugins.

You do not need to include the prefix yourself. Use short, descriptive IDs in your plugin code.

## Testing Your Plugin

1. Create your plugin folder in `.noteriv/plugins/`.
2. Write your `manifest.json` and `main.js`.
3. Open Settings > Plugins and toggle your plugin on.
4. Check the browser developer console (F12 on desktop) for errors.
5. Make changes to `main.js`, then disable and re-enable the plugin to reload.

## Publishing to the Community Repository

To share your plugin with the Noteriv community:

1. Fork the [NoterivPlugins](https://github.com/thejacedev/NoterivPlugins) repository.
2. Create a folder for your plugin with `manifest.json` and `main.js`.
3. Add an entry for your plugin in the repository's root `manifest.json`.
4. Submit a pull request.

After review and approval, your plugin will be available to all Noteriv users through the community plugin browser.
