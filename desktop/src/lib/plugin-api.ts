// ─── Plugin System for Noteriv ───
// Plugins live in {vaultPath}/.noteriv/plugins/{plugin-id}/
// Each plugin has a manifest.json and a main.js entry file.
// Plugin config (enabled/disabled) stored in {vaultPath}/.noteriv/plugin-config.json

import { currentLanguage, LANGUAGES, subscribeLanguage, translate, type LanguageCode, type Table } from "./i18n";
import packageInfo from "../../package.json";
import {
  registerCodeBlockProcessor,
  unregisterCodeBlockProcessor,
  unregisterAllCodeBlockProcessorsForPlugin,
  type CodeBlockProcessor,
  type CodeBlockProcessorContext,
} from "./markdown-code-block-registry";
import { vaultRelative } from "./vault-links";
export type { CodeBlockProcessor, CodeBlockProcessorContext };

// ─── Types ───

export interface PluginManifest {
  id: string;           // unique plugin id (e.g., "daily-stats")
  name: string;         // display name
  version: string;      // semver
  description: string;  // what the plugin does
  author: string;
  minAppVersion?: string;
  /** Desktop translations in locales/<code>.json. English keys are the fallback. */
  locales?: LanguageCode[];
  main: string;         // entry JS file relative to plugin dir
  // Fenced code-block languages this plugin renders (e.g. ["chessboard"]).
  // Not read by desktop (which registers languages dynamically at runtime via
  // api.markdown.registerCodeBlockProcessor), but the Noteriv mobile app reads
  // it statically to know which plugin to load for a given fence language
  // without having to execute every installed plugin's code up front.
  codeBlockLanguages?: string[];
}

export interface PluginInstance {
  manifest: PluginManifest;
  enabled: boolean;
  loaded: boolean;
  error?: string;
  onLoad?: () => void | Promise<void>;
  onUnload?: () => void | Promise<void>;
}

export interface PluginAPI {
  i18n: {
    readonly language: LanguageCode;
    t: (text: string, values?: Record<string, string | number>) => string;
  };
  vault: {
    read: (path: string) => Promise<string | null>;
    write: (path: string, content: string) => Promise<boolean>;
    list: (dir?: string) => Promise<{ path: string; name: string; isDir: boolean }[]>;
    exists: (path: string) => Promise<boolean>;
    delete: (path: string) => Promise<boolean>;
  };
  ui: {
    addCommand: (cmd: PluginCommand) => void;
    removeCommand: (id: string) => void;
    addStatusBarItem: (item: StatusBarItem) => void;
    removeStatusBarItem: (id: string) => void;
    addSidebarPanel: (panel: SidebarPanel) => void;
    removeSidebarPanel: (id: string) => void;
    addSettingsTab: (tab: SettingsTab) => void;
    removeSettingsTab: (id: string) => void;
    showNotice: (message: string, duration?: number) => void;
  };
  events: {
    on: (event: PluginEvent, handler: (...args: any[]) => void) => void;
    off: (event: PluginEvent, handler: (...args: any[]) => void) => void;
    emit: (event: PluginEvent, ...args: any[]) => void;
  };
  editor: {
    getContent: () => string | null;
    setContent: (content: string) => void;
    insertAtCursor: (text: string) => void;
    /** The same as `insertAtCursor`, by the name some plugins look for. */
    insertText: (text: string) => void;
    getSelection: () => string;
    replaceSelection: (text: string) => void;
    getCursorPosition: () => { line: number; ch: number };
  };
  markdown: {
    registerCodeBlockProcessor: (language: string, processor: CodeBlockProcessor) => void;
    unregisterCodeBlockProcessor: (language: string) => void;
  };
  app: {
    version: string;
    vaultPath: string | null;
    currentFile: string | null;
  };
}

export interface PluginCommand {
  id: string;
  name: string;
  /** Not shown anywhere yet. */
  icon?: string;
  hotkey?: string;
  callback: () => void | Promise<void>;
}

export interface StatusBarItem {
  id: string;
  text: string;
  title?: string;
  onClick?: () => void;
}

export interface SidebarPanel {
  id: string;
  title: string;
  /** One or two characters, SVG text, or a `data:image/…` address. See `plugin-icon.ts`. */
  icon: string;
  render: (container: HTMLElement) => void | (() => void);
}

export interface SettingsTab {
  id: string;
  name: string;
  render: (container: HTMLElement) => void | (() => void);
}

export type PluginEvent =
  | "file-open"
  | "file-save"
  | "file-create"
  | "file-delete"
  | "editor-change"
  | "vault-change"
  | "layout-change"
  | "language-change"
  | "plugin-loaded"
  | "plugin-unloaded";

export interface EditorState {
  content: string | null;
  currentFile: string | null;
  insertAtCursor: (text: string) => void;
  getSelection: () => string;
  replaceSelection: (text: string) => void;
  getCursorPosition: () => { line: number; ch: number };
  setContent: (content: string) => void;
}

// ─── Plugin Config ───

interface PluginConfig {
  enabled: string[];
}

/**
 * What the api handed to a plugin still reaches. A plugin that is stopped can
 * leave a timer or a promise behind that goes on calling it: by then another
 * vault may be open, and its notes are not that plugin's to read or change.
 */
interface PluginReach {
  /** The window: the editor, the plugin's commands and panels, events and notices. */
  app: boolean;
  /** The vault's files. Kept a little longer, until `onUnload` is through, so that it can save. */
  files: boolean;
}

type PluginTables = Partial<Record<LanguageCode, Table>>;

/** Derive paths only from desktop's known languages, and read each at most once. */
function localeCodes(manifest: PluginManifest): LanguageCode[] {
  const wanted = manifest.locales;
  if (!Array.isArray(wanted)) return [];
  return LANGUAGES.map((l) => l.code).filter((code) => code !== "en" && wanted.includes(code));
}

async function readLocales(dir: string, manifest: PluginManifest): Promise<PluginTables> {
  const tables: PluginTables = {};
  await Promise.all(localeCodes(manifest).map(async (code) => {
    try {
      const text = await window.electronAPI.readFile(`${dir}/locales/${code}.json`);
      if (!text) return;
      const value: unknown = JSON.parse(text);
      if (value && typeof value === "object" && !Array.isArray(value)) tables[code] = value as Table;
    } catch {
      // An absent or malformed translation must not stop the plugin.
    }
  }));
  return tables;
}

/** Puts the translations a plugin declares beside its code. `read` gets one by its path in the plugin's folder. */
async function copyLocales(manifest: PluginManifest, pluginDir: string, read: (path: string) => Promise<string | null>): Promise<void> {
  const codes = localeCodes(manifest);
  if (!codes.length) return;
  await window.electronAPI.createDir(`${pluginDir}/locales`);
  await Promise.all(codes.map(async (code) => {
    const path = `locales/${code}.json`;
    const text = await read(path).catch(() => null);
    // An empty one in place of a missing one, so that none of an older version stays.
    await window.electronAPI.writeFile(`${pluginDir}/${path}`, text ?? "{}");
  }));
}

const APP_VERSION: string = packageInfo.version;

/** Whether a version such as "4.8" or "v5.0.0" is later than this app's. What is no version is not. */
export function needsLaterApp(minimum: unknown, app: string = APP_VERSION): boolean {
  const parts = (version: string) => /^v?(\d+(?:\.\d+)*)/.exec(version.trim())?.[1].split(".").map(Number);
  const wanted = typeof minimum === "string" ? parts(minimum) : undefined;
  const have = parts(app);
  if (!wanted || !have) return false;
  for (let i = 0; i < Math.max(wanted.length, have.length); i++) {
    const difference = (wanted[i] ?? 0) - (have[i] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

const PLUGINS_DIR = ".noteriv/plugins";
const CONFIG_FILE = ".noteriv/plugin-config.json";

// ─── Plugin Manager ───

/**
 * The plugins of one vault. When another vault is opened this manager is
 * closed and that vault gets one of its own (see PluginHost), so nothing a
 * plugin still has under way can end up in the wrong vault.
 */
export class PluginManager {
  private plugins: Map<string, PluginInstance> = new Map();
  private commands: Map<string, PluginCommand> = new Map();
  private statusBarItems: Map<string, StatusBarItem> = new Map();
  private sidebarPanels: Map<string, SidebarPanel> = new Map();
  private settingsTabs: Map<string, SettingsTab> = new Map();
  private eventHandlers: Map<string, Set<(...args: any[]) => void>> = new Map();
  private noticeHandler: ((msg: string, dur?: number) => void) | null = null;
  private uiChangeHandler: (() => void) | null = null;
  private closed = false;
  private stopLanguage?: () => void;
  /** Of each plugin whose code has run and that was not stopped since. */
  private reaches: Map<string, PluginReach> = new Map();
  /** How often each plugin was asked to load or to stop: a load that is still reading files sees that it is out of date. */
  private asked: Map<string, number> = new Map();

  constructor(
    readonly vaultPath: string,
    private getEditorState: () => EditorState | null
  ) {}

  setUIChangeHandler(handler: () => void): void {
    this.uiChangeHandler = handler;
  }

  private notifyUIChange(): void {
    if (this.uiChangeHandler) this.uiChangeHandler();
  }

  private ask(id: string): number {
    const count = (this.asked.get(id) ?? 0) + 1;
    this.asked.set(id, count);
    return count;
  }

  /** A file as plugins name it: from the vault's folder, with "/". One from outside the vault keeps its full path. */
  pluginPath(filePath: string): string {
    return vaultRelative(this.vaultPath, filePath) ?? filePath;
  }

  // ── Installed plugins ──

  async getInstalledPlugins(): Promise<PluginManifest[]> {
    if (!window.electronAPI) return [];
    const pluginsDir = `${this.vaultPath}/${PLUGINS_DIR}`;

    try {
      const entries = await window.electronAPI.readDir(pluginsDir);
      const manifests: PluginManifest[] = [];

      for (const entry of entries) {
        if (!entry.isDirectory) continue;
        try {
          const manifestPath = `${pluginsDir}/${entry.name}/manifest.json`;
          const raw = await window.electronAPI.readFile(manifestPath);
          if (raw) {
            const manifest: PluginManifest = JSON.parse(raw);
            // Ensure the ID matches the folder name for consistency
            manifest.id = entry.name;
            manifests.push(manifest);
          }
        } catch {
          // Skip plugins with invalid manifests
        }
      }

      return manifests;
    } catch {
      // plugins directory doesn't exist yet
      return [];
    }
  }

  // ── Enabled plugin IDs ──

  async getEnabledPluginIds(): Promise<string[]> {
    if (!window.electronAPI) return [];
    try {
      const configPath = `${this.vaultPath}/${CONFIG_FILE}`;
      const raw = await window.electronAPI.readFile(configPath);
      if (!raw) return [];
      const config: PluginConfig = JSON.parse(raw);
      return config.enabled || [];
    } catch {
      return [];
    }
  }

  private async saveEnabledPluginIds(ids: string[]): Promise<void> {
    if (!window.electronAPI) return;
    const configPath = `${this.vaultPath}/${CONFIG_FILE}`;
    const config: PluginConfig = { enabled: ids };
    // Ensure .noteriv directory exists
    await window.electronAPI.createDir(`${this.vaultPath}/.noteriv`);
    await window.electronAPI.writeFile(configPath, JSON.stringify(config, null, 2));
  }

  // ── Enable / Disable ──

  async setPluginEnabled(id: string, enabled: boolean): Promise<void> {
    const enabledIds = await this.getEnabledPluginIds();
    const idx = enabledIds.indexOf(id);

    if (enabled && idx === -1) {
      enabledIds.push(id);
    } else if (!enabled && idx !== -1) {
      enabledIds.splice(idx, 1);
    }

    await this.saveEnabledPluginIds(enabledIds);

    const plugin = this.plugins.get(id);
    if (plugin) {
      plugin.enabled = enabled;
    }

    if (enabled) {
      await this.loadPlugin(id);
    } else {
      await this.unloadPlugin(id);
    }
  }

  // ── Load plugin ──

  /** Runs a plugin. One that runs already is stopped first, so there is never a second copy of it. */
  async loadPlugin(id: string): Promise<void> {
    if (!window.electronAPI || this.closed) return;
    const pluginDir = `${this.vaultPath}/${PLUGINS_DIR}/${id}`;
    const ask = this.ask(id);
    const outdated = () => this.closed || this.asked.get(id) !== ask;
    let read: PluginManifest | null = null;

    try {
      // Read manifest
      const manifestRaw = await window.electronAPI.readFile(`${pluginDir}/manifest.json`);
      if (!manifestRaw) {
        throw new Error(`Manifest not found for plugin "${id}"`);
      }
      const manifest: PluginManifest = JSON.parse(manifestRaw);
      manifest.id = id;
      read = manifest;
      if (needsLaterApp(manifest.minAppVersion)) {
        throw new Error(`Needs Noteriv ${manifest.minAppVersion} or later. This is ${APP_VERSION}.`);
      }

      // Read main JS file
      const mainPath = `${pluginDir}/${manifest.main}`;
      const mainCode = await window.electronAPI.readFile(mainPath);
      if (!mainCode) {
        throw new Error(`Main file "${manifest.main}" not found for plugin "${id}"`);
      }

      if (outdated()) return;
      const tables = manifest.locales ? await readLocales(pluginDir, manifest) : {};
      if (outdated()) return;
      if (this.reaches.has(id)) await this.stopPlugin(id);
      if (outdated()) return;

      // Create the API for this plugin
      const reach: PluginReach = { app: true, files: true };
      const api = this.createAPI(id, reach, tables);

      // Execute in sandboxed context using Function constructor.
      // The plugin code should assign onLoad and onUnload to module.exports or exports.
      const wrappedCode = [
        '"use strict";',
        "var module = { exports: {} };",
        "var exports = module.exports;",
        mainCode,
        "return module.exports;",
      ].join("\n");

      let pluginExports: any;
      this.reaches.set(id, reach);
      try {
        const factory = new Function(wrappedCode);
        pluginExports = factory();
      } catch (execError: any) {
        throw new Error(`Failed to execute plugin "${id}": ${execError.message}`);
      }

      // Build plugin instance
      const instance: PluginInstance = {
        manifest,
        enabled: true,
        loaded: true,
        onLoad: pluginExports.onLoad ? () => pluginExports.onLoad(api) : undefined,
        onUnload: pluginExports.onUnload ? () => pluginExports.onUnload() : undefined,
      };

      this.plugins.set(id, instance);

      // Call onLoad
      if (instance.onLoad) {
        await instance.onLoad();
      }
      if (outdated()) return;

      this.notifyUIChange();
      this.emit("plugin-loaded", id);
    } catch (err: any) {
      if (outdated()) return;
      // Store a failed instance with the error
      const existing = this.plugins.get(id);
      const manifest = read ?? existing?.manifest ?? {
        id,
        name: id,
        version: "0.0.0",
        description: "",
        author: "",
        main: "main.js",
      };
      this.plugins.set(id, {
        manifest,
        enabled: true,
        loaded: false,
        error: err.message || "Unknown error loading plugin",
      });
      this.notifyUIChange();
    }
  }

  // ── Unload plugin ──

  async unloadPlugin(id: string): Promise<void> {
    this.ask(id);
    await this.stopPlugin(id);
  }

  /**
   * Everything the plugin put in the window is gone when this returns, before
   * the first await: only an `onUnload` that takes its time is waited for.
   */
  private async stopPlugin(id: string): Promise<void> {
    const plugin = this.plugins.get(id);
    if (!plugin) return;
    const reach = this.reaches.get(id);
    this.reaches.delete(id);

    let ending: void | Promise<void> = undefined;
    try {
      if (plugin.loaded) ending = plugin.onUnload?.();
    } catch {
      // Ignore errors during unload
    }
    if (reach) reach.app = false;

    // Remove all registrations from this plugin (prefixed with pluginId)
    const prefix = `${id}:`;
    for (const [cmdId] of this.commands) {
      if (cmdId.startsWith(prefix)) this.commands.delete(cmdId);
    }
    for (const [itemId] of this.statusBarItems) {
      if (itemId.startsWith(prefix)) this.statusBarItems.delete(itemId);
    }
    for (const [panelId] of this.sidebarPanels) {
      if (panelId.startsWith(prefix)) this.sidebarPanels.delete(panelId);
    }
    for (const [tabId] of this.settingsTabs) {
      if (tabId.startsWith(prefix)) this.settingsTabs.delete(tabId);
    }

    // Remove markdown code-block processors registered by this plugin
    unregisterAllCodeBlockProcessorsForPlugin(id);

    // Remove event handlers registered by this plugin (tracked under prefixed keys)
    for (const [eventKey, handlers] of this.eventHandlers) {
      if (eventKey.startsWith(prefix)) {
        // Also remove these handlers from the unprefixed event set
        const eventName = eventKey.slice(prefix.length);
        const mainSet = this.eventHandlers.get(eventName);
        if (mainSet) {
          for (const h of handlers) {
            mainSet.delete(h);
          }
        }
        this.eventHandlers.delete(eventKey);
      }
    }

    plugin.loaded = false;
    plugin.onLoad = undefined;
    plugin.onUnload = undefined;
    plugin.error = undefined;

    this.notifyUIChange();
    if (!reach) return;
    try {
      await ending;
    } catch {
      // Ignore errors during unload
    }
    reach.files = false;
    this.emit("plugin-unloaded", id);
  }

  // ── Install plugin ──

  async installPlugin(sourcePath: string): Promise<PluginManifest> {
    if (!window.electronAPI) {
      throw new Error("Electron API not available");
    }

    // Read manifest from source
    const manifestRaw = await window.electronAPI.readFile(`${sourcePath}/manifest.json`);
    if (!manifestRaw) {
      throw new Error("No manifest.json found in the selected folder");
    }
    const manifest: PluginManifest = JSON.parse(manifestRaw);
    if (!manifest.id || !manifest.name || !manifest.main) {
      throw new Error("Invalid manifest: missing required fields (id, name, main)");
    }

    const destDir = `${this.vaultPath}/${PLUGINS_DIR}/${manifest.id}`;

    // Ensure directories exist
    await window.electronAPI.createDir(`${this.vaultPath}/.noteriv`);
    await window.electronAPI.createDir(`${this.vaultPath}/${PLUGINS_DIR}`);
    await window.electronAPI.createDir(destDir);

    // Copy all files from source to dest
    const entries = await window.electronAPI.readDir(sourcePath);
    for (const entry of entries) {
      if (entry.isDirectory) continue; // Only copy top-level files
      const content = await window.electronAPI.readFile(`${sourcePath}/${entry.name}`);
      if (content !== null) {
        await window.electronAPI.writeFile(`${destDir}/${entry.name}`, content);
      }
    }

    // The install above copies top-level files only. Keep declared translations with the plugin.
    await copyLocales(manifest, destDir, (path) => window.electronAPI.readFile(`${sourcePath}/${path}`));

    // A newer version of a plugin that is running takes its place at once.
    if (this.plugins.get(manifest.id)?.loaded) await this.loadPlugin(manifest.id);
    return manifest;
  }

  // ── Uninstall plugin ──

  async uninstallPlugin(id: string): Promise<void> {
    // Unload first
    await this.unloadPlugin(id);

    // Remove from enabled list
    const enabledIds = await this.getEnabledPluginIds();
    const filtered = enabledIds.filter((eid) => eid !== id);
    await this.saveEnabledPluginIds(filtered);

    // Remove plugin directory
    if (window.electronAPI) {
      const pluginDir = `${this.vaultPath}/${PLUGINS_DIR}/${id}`;
      await window.electronAPI.deleteDir(pluginDir);
    }

    this.plugins.delete(id);
    this.notifyUIChange();
  }

  // ── Create Plugin API ──

  private createAPI(pluginId: string, reach: PluginReach, tables: PluginTables): PluginAPI {
    const manager = this;
    const prefix = `${pluginId}:`;
    const files = () => (reach.files ? window.electronAPI : undefined);
    const editorState = () => (reach.app ? manager.getEditorState() : null);
    const whileRunning = <A extends unknown[]>(call: (...args: A) => void) => (...args: A): void => {
      if (reach.app) call(...args);
    };

    return {
      i18n: {
        get language() { return currentLanguage(); },
        t: (text, values) => {
          const code = currentLanguage();
          return translate(code, text, values, tables[code]);
        },
      },
      vault: {
        read: async (path: string): Promise<string | null> => {
          const api = files();
          if (!api) return null;
          const fullPath = `${manager.vaultPath}/${path}`;
          return api.readFile(fullPath);
        },
        write: async (path: string, content: string): Promise<boolean> => {
          const api = files();
          if (!api) return false;
          const fullPath = `${manager.vaultPath}/${path}`;
          return api.writeFile(fullPath, content);
        },
        list: async (dir?: string): Promise<{ path: string; name: string; isDir: boolean }[]> => {
          const api = files();
          if (!api) return [];
          const fullPath = dir ? `${manager.vaultPath}/${dir}` : manager.vaultPath;
          try {
            const entries = await api.readDir(fullPath);
            return entries.map((e) => ({
              path: dir ? `${dir}/${e.name}` : e.name,
              name: e.name,
              isDir: e.isDirectory,
            }));
          } catch {
            return [];
          }
        },
        exists: async (path: string): Promise<boolean> => {
          const api = files();
          if (!api) return false;
          const fullPath = `${manager.vaultPath}/${path}`;
          const content = await api.readFile(fullPath);
          return content !== null;
        },
        delete: async (path: string): Promise<boolean> => {
          const api = files();
          if (!api) return false;
          const fullPath = `${manager.vaultPath}/${path}`;
          return api.deleteFile(fullPath);
        },
      },

      ui: {
        addCommand: whileRunning((cmd: PluginCommand) => {
          const fullId = `${prefix}${cmd.id}`;
          manager.commands.set(fullId, { ...cmd, id: fullId });
          manager.notifyUIChange();
        }),
        removeCommand: whileRunning((id: string) => {
          manager.commands.delete(`${prefix}${id}`);
          manager.notifyUIChange();
        }),
        addStatusBarItem: whileRunning((item: StatusBarItem) => {
          const fullId = `${prefix}${item.id}`;
          manager.statusBarItems.set(fullId, { ...item, id: fullId });
          manager.notifyUIChange();
        }),
        removeStatusBarItem: whileRunning((id: string) => {
          manager.statusBarItems.delete(`${prefix}${id}`);
          manager.notifyUIChange();
        }),
        addSidebarPanel: whileRunning((panel: SidebarPanel) => {
          const fullId = `${prefix}${panel.id}`;
          manager.sidebarPanels.set(fullId, { ...panel, id: fullId });
          manager.notifyUIChange();
        }),
        removeSidebarPanel: whileRunning((id: string) => {
          manager.sidebarPanels.delete(`${prefix}${id}`);
          manager.notifyUIChange();
        }),
        addSettingsTab: whileRunning((tab: SettingsTab) => {
          const fullId = `${prefix}${tab.id}`;
          manager.settingsTabs.set(fullId, { ...tab, id: fullId });
          manager.notifyUIChange();
        }),
        removeSettingsTab: whileRunning((id: string) => {
          manager.settingsTabs.delete(`${prefix}${id}`);
          manager.notifyUIChange();
        }),
        showNotice: whileRunning((message: string, duration?: number) => {
          if (manager.noticeHandler) {
            manager.noticeHandler(message, duration);
          }
        }),
      },

      events: {
        on: whileRunning((event: PluginEvent, handler: (...args: any[]) => void) => {
          if (event === "language-change" && !manager.stopLanguage) {
            manager.stopLanguage = subscribeLanguage(() => manager.emit("language-change", currentLanguage()));
          }
          const key = `${prefix}${event}`;
          if (!manager.eventHandlers.has(event)) {
            manager.eventHandlers.set(event, new Set());
          }
          manager.eventHandlers.get(event)!.add(handler);
          // Also track under prefixed key for cleanup on unload
          if (!manager.eventHandlers.has(key)) {
            manager.eventHandlers.set(key, new Set());
          }
          manager.eventHandlers.get(key)!.add(handler);
        }),
        off: whileRunning((event: PluginEvent, handler: (...args: any[]) => void) => {
          const key = `${prefix}${event}`;
          manager.eventHandlers.get(event)?.delete(handler);
          manager.eventHandlers.get(key)?.delete(handler);
        }),
        emit: whileRunning((event: PluginEvent, ...args: any[]) => {
          manager.emit(event, ...args);
        }),
      },

      editor: {
        getContent: (): string | null => {
          const state = editorState();
          return state?.content ?? null;
        },
        setContent: (content: string) => {
          const state = editorState();
          state?.setContent(content);
        },
        insertAtCursor: (text: string) => {
          const state = editorState();
          state?.insertAtCursor(text);
        },
        insertText: (text: string) => {
          const state = editorState();
          state?.insertAtCursor(text);
        },
        getSelection: (): string => {
          const state = editorState();
          return state?.getSelection() ?? "";
        },
        replaceSelection: (text: string) => {
          const state = editorState();
          state?.replaceSelection(text);
        },
        getCursorPosition: (): { line: number; ch: number } => {
          const state = editorState();
          return state?.getCursorPosition() ?? { line: 0, ch: 0 };
        },
      },

      markdown: {
        registerCodeBlockProcessor: whileRunning((language: string, processor: CodeBlockProcessor) => {
          registerCodeBlockProcessor(pluginId, language, processor);
        }),
        unregisterCodeBlockProcessor: whileRunning((language: string) => {
          unregisterCodeBlockProcessor(pluginId, language);
        }),
      },

      app: {
        version: APP_VERSION,
        vaultPath: manager.vaultPath,
        // Asked for each time: the plugin outlives the note that is open when it starts.
        get currentFile() {
          const open = editorState()?.currentFile;
          return open ? manager.pluginPath(open) : null;
        },
      },
    };
  }

  // ── Accessors for registered items ──

  getCommands(): PluginCommand[] {
    return Array.from(this.commands.values());
  }

  getStatusBarItems(): StatusBarItem[] {
    return Array.from(this.statusBarItems.values());
  }

  getSidebarPanels(): SidebarPanel[] {
    return Array.from(this.sidebarPanels.values());
  }

  getSettingsTabs(): SettingsTab[] {
    return Array.from(this.settingsTabs.values());
  }

  getPlugins(): PluginInstance[] {
    return Array.from(this.plugins.values());
  }

  getPlugin(id: string): PluginInstance | undefined {
    return this.plugins.get(id);
  }

  // ── Events ──

  emit(event: PluginEvent, ...args: any[]): void {
    const handlers = this.eventHandlers.get(event);
    if (!handlers) return;
    for (const handler of handlers) {
      try {
        handler(...args);
      } catch {
        // Don't let a plugin error crash the event bus
      }
    }
  }

  // ── Notice handler ──

  setNoticeHandler(handler: (msg: string, dur?: number) => void): void {
    this.noticeHandler = handler;
  }

  // ── Initialize all enabled plugins ──

  async loadAllEnabled(): Promise<void> {
    const manifests = await this.getInstalledPlugins();
    const enabledIds = await this.getEnabledPluginIds();

    // Pre-populate the plugins map with all installed plugins. One that runs
    // is left as it is: this is also how a plugin just installed gets listed.
    for (const manifest of manifests) {
      if (this.plugins.get(manifest.id)?.loaded) continue;
      const isEnabled = enabledIds.includes(manifest.id);
      this.plugins.set(manifest.id, {
        manifest,
        enabled: isEnabled,
        loaded: false,
      });
    }
    this.notifyUIChange();

    // Load enabled plugins
    for (const id of enabledIds) {
      if (manifests.some((m) => m.id === id) && !this.plugins.get(id)?.loaded) {
        await this.loadPlugin(id);
      }
    }
  }

  // ── Leave the vault ──

  /** Stops every plugin, for good: a closed manager loads nothing any more. */
  async close(): Promise<void> {
    this.closed = true;
    this.stopLanguage?.();
    this.uiChangeHandler = null;
    this.noticeHandler = null;
    await Promise.all(Array.from(this.plugins.keys(), (id) => this.unloadPlugin(id)));
  }
}

// ─── Plugin Host ───

/** What the window does for plugins. */
export interface PluginPage {
  editorState: () => EditorState | null;
  /** The open vault's plugins, or what they show in the window, changed. */
  changed: () => void;
  notice: (message: string, duration?: number) => void;
}

/** How long the plugins of a vault may take to stop before those of the next one start anyway. */
const STOP_WAIT = 2000;

/** Keeps the plugins of the open vault running, and no others. */
export class PluginHost {
  /** The open vault's plugins. Null while no vault is open. */
  manager: PluginManager | null = null;
  private page: PluginPage | null = null;
  private stopping: Promise<unknown> = Promise.resolve();
  private started: Promise<void> = Promise.resolve();

  connect(page: PluginPage): void {
    this.page = page;
  }

  /** Another vault is open, or none (null). Settles once that vault's plugins are loaded. */
  openVault(vaultPath: string | null): Promise<void> {
    if ((this.manager?.vaultPath ?? null) === vaultPath) return this.started;
    const left = this.manager?.close();
    if (left) this.stopping = Promise.all([this.stopping, left]);

    const next = vaultPath === null ? null : new PluginManager(vaultPath, () => this.page?.editorState() ?? null);
    this.manager = next;
    next?.setUIChangeHandler(() => this.page?.changed());
    next?.setNoticeHandler((message, duration) => this.page?.notice(message, duration));
    this.page?.changed();
    this.started = next ? this.start(next) : Promise.resolve();
    return this.started;
  }

  // The same plugin can be in both vaults, and tidy up something of the page
  // that its other copy uses as well: so the old one goes first.
  private async start(manager: PluginManager): Promise<void> {
    await Promise.race([this.stopping, new Promise((resolve) => setTimeout(resolve, STOP_WAIT))]);
    if (this.manager === manager) await manager.loadAllEnabled();
  }

  /** Tells the plugins about a file. `file-open` has null when the last tab was closed. */
  fileEvent(event: "file-open" | "file-save", filePath: string | null): void {
    this.manager?.emit(event, filePath === null ? null : this.manager.pluginPath(filePath));
  }
}

// ── Community plugins ──

const COMMUNITY_PLUGINS_BASE =
  "https://raw.githubusercontent.com/thejacedev/NoterivPlugins/master";

export interface CommunityPluginEntry {
  id: string;
  name: string;
  description: string;
  author: string;
  version: string;
  dir: string;
}

export interface CommunityPluginManifest {
  name: string;
  description: string;
  version: string;
  plugins: CommunityPluginEntry[];
}

export async function fetchCommunityPluginManifest(): Promise<CommunityPluginManifest | null> {
  try {
    const res = await fetch(`${COMMUNITY_PLUGINS_BASE}/manifest.json`);
    if (!res.ok) return null;
    return (await res.json()) as CommunityPluginManifest;
  } catch {
    return null;
  }
}

export async function fetchCommunityPluginFile(filePath: string): Promise<string | null> {
  try {
    const res = await fetch(`${COMMUNITY_PLUGINS_BASE}/${filePath}`);
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

export async function installCommunityPlugin(
  vaultPath: string,
  entry: CommunityPluginEntry
): Promise<boolean> {
  if (!window.electronAPI) return false;

  // Fetch manifest.json and main.js from the community repo
  const manifestContent = await fetchCommunityPluginFile(`${entry.dir}/manifest.json`);
  const mainContent = await fetchCommunityPluginFile(`${entry.dir}/main.js`);

  if (!manifestContent || !mainContent) return false;

  const pluginDir = `${vaultPath}/${PLUGINS_DIR}/${entry.id}`;
  await window.electronAPI.createDir(`${vaultPath}/.noteriv`);
  await window.electronAPI.createDir(`${vaultPath}/${PLUGINS_DIR}`);
  await window.electronAPI.createDir(pluginDir);

  await window.electronAPI.writeFile(`${pluginDir}/manifest.json`, manifestContent);
  await window.electronAPI.writeFile(`${pluginDir}/main.js`, mainContent);

  let manifest: PluginManifest;
  try {
    manifest = JSON.parse(manifestContent);
  } catch {
    return true; // Loading the plugin says what is wrong with it.
  }
  await copyLocales(manifest, pluginDir, (path) => fetchCommunityPluginFile(`${entry.dir}/${path}`));
  return true;
}
