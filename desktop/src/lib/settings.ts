import { setTabSize } from "./tab-size";
import type { AiProviderId } from "./ai-chat";
import { setCheckboxSync } from "./checkbox-sync";
import { setVimMode } from "./vim-store";
import { setBlockHandles } from "./block-handles";
import { setExtraMarks } from "./extra-marks";
import { setHoverPreviews } from "./hover-previews";
import { setToolbarPlace, toolbarPlaceOf, type ToolbarPlace } from "./toolbar-place";
import { setDefaultDirection, textDirectionOf, type TextDirection } from "./text-direction";
import { showZoom } from "@/lib/interface-zoom";
import { modifiedPropertyOf, type ModifiedProperty } from "./date-properties";
import { weekStartOf, type WeekStart } from "./week-start";

export interface AppSettings {
  autoSaveInterval: number; // seconds, 0 = disabled
  spellCheck: boolean;
  accentColor: string;
  fontSize: number;
  lineHeight: number;
  /** The monospace font: Source mode, and code inside notes. */
  editorFont: string;
  /** The font for note text in Live and View: one of TEXT_FONTS. */
  textFont: string;
  tabSize: number;
  /** The direction of a note that has no `direction` property (issue 145). */
  textDirection: TextDirection;
  /** Vim's keys in Live and Source (issue 146). */
  vimMode: boolean;
  /** Handles to drag the blocks of a note by, in Live (issue 156). */
  blockHandles: boolean;
  /** Where the formatting toolbar is (issue 180). */
  formattingToolbar: ToolbarPlace;
  /** `||text||` is a spoiler, covered until it is clicked (issue 158). Not Markdown, so off by default. */
  spoilers: boolean;
  /** `++text++` is underlined (issue 159). Not Markdown, so off by default. */
  underlineMarks: boolean;
  gitSyncInterval: number; // minutes, 0 = disabled
  syncOnSave: boolean;     // git sync after every manual save
  pullOnOpen: boolean;     // git pull when opening a vault
  commitMessageFormat: string; // template: {date}, {time}, {count}
  extraSyncProvider: import("./sync-providers").SyncProviderType;
  folderSync: { targetPath: string; direction: "push" | "pull" | "both" };
  webdavSync: { url: string; username: string; password: string; remotePath: string; encryptionPassword?: string };
  s3Sync: import("./sync-providers").S3SyncConfig;
  /** What the cloud folder, WebDAV and S3 sync carry. The same choice applies to both sides. */
  syncFilter: import("./sync-providers").SyncFilterSettings;
  theme: string; // theme ID
  /**
   * Show `lightTheme` while the system is set to light and `darkTheme` while
   * it is set to dark, in place of `theme`. `theme` is kept as it is, and is
   * what shows again when this is turned off.
   */
  followSystemTheme: boolean;
  lightTheme: string; // theme ID
  darkTheme: string; // theme ID
  autoUpdate: boolean; // check for and install updates automatically
  autoCollapseSidebar: boolean;
  sidebarCollapseWidth: number;
  /** Rewrite links across the vault when a note, attachment or folder is renamed or moved. */
  updateLinksOnRename: boolean;
  /** How the path in a link the app writes is chosen: see `link-format.ts`. */
  linkFormat: import("./link-format").LinkFormat;
  /** Write `[[Note]]` links. When off, `[Note](Note.md)`. */
  useWikilinks: boolean;
  /** Where a new note is created: the top of the vault, beside the open note, or in `newNoteFolder`. */
  newNoteLocation: "root" | "current" | "folder";
  newNoteFolder: string;
  /** The folder inside the vault for unique notes. Empty: where every new note goes. Each vault has its own (`vault-unique-notes.ts`). */
  uniqueNoteFolder: string;
  /** How a unique note is named from the time, in Moment.js form. Empty: `UNIQUE_NOTE_FORMAT`. */
  uniqueNoteFormat: string;
  /** A note inside the vault whose text a unique note starts with. Empty: an empty note. Each vault has its own. */
  uniqueNoteTemplate: string;
  /** The zoom of the whole app, in percent (see `interface-zoom.ts`). */
  interfaceZoom: number;
  /** Hide the tab bar until two or more tabs are open (issue 89). */
  hideSingleTabBar: boolean;
  /** Show the open note's name above its text (issue 114). */
  inlineTitle: boolean;
  /**
   * Whether a note's properties are left out above its text (issue 137):
   * "auto" while the Note properties panel shows them, "always", or "never".
   */
  hideProperties: "auto" | "always" | "never";
  /**
   * The buttons of the side panels at the right of the title bar instead of
   * in the ribbon, and Live, View and Source in its middle (issue 115).
   */
  panelButtonsInTitleBar: boolean;
  /**
   * Where a note opens from a click, a link or a search: in a tab of its
   * own, or in place of the open note (issue 90). A middle click and the
   * tab bar's + button always open a new tab.
   */
  openNotesIn: "newTab" | "currentTab";
  /**
   * A bookmarked note carries `favorite: true` in its properties, and the
   * Bookmarks pane lists the notes that do (issue 92). See `bookmarks-in-notes.ts`.
   */
  bookmarksInNotes: boolean;
  /** The folder inside the vault for daily notes. Empty: the top of the vault. */
  dailyNoteFolder: string;
  /** A note inside the vault whose text a new daily note starts with. Empty: a heading with the date. */
  dailyNoteTemplate: string;
  /** The folder inside the vault that new attachments are saved to. */
  attachmentFolder: string;
  /** Paths left out of search, the graph, link suggestions and Quick Open: one per line. */
  excludedFiles: string;
  /** Where a deleted file goes: the app's own trash (restorable in the app) or the system's. */
  deletedFiles: "noteriv" | "system";
  /** An icon in the system tray, to hide the window and bring it back (issue 189). */
  trayIcon: boolean;
  /** How the file list is ordered. */
  fileSort: import("./file-list").FileSort;
  /** Open the file list at the note that is opened. */
  autoRevealFile: boolean;
  /** A preview of the file the pointer rests on, in the file list and the tab bar (issue 179). */
  hoverPreviews: boolean;
  /** The notes pinned to the home screen, as sticky notes while no file is open (issue 181). */
  homeNotes: boolean;
  /** Show a note's `title` property in the file list in place of its file name (issue 68). */
  titleFromProperty: boolean;
  /** Show an HTML file's `<title>` in the file list in place of its file name (issue 128). */
  titleFromHtml: boolean;
  /** Show HTML files in the colors of the app's theme instead of their own (issue 142). */
  htmlMatchTheme: boolean;
  /** The AI provider the chat asks (issue 132), or "" while the chat is not set up. The keys are not among the settings. */
  aiProvider: "" | AiProviderId;
  /** The model picked for each AI provider. */
  aiModels: Partial<Record<AiProviderId, string>>;
  /** Cloudflare's account ID, which is part of its address. */
  aiCloudflareAccount: string;
  /** The address of a server of the user's own, for the provider "custom". */
  aiCustomAddress: string;
  /** Show the emoji in a note's `icon` property beside its name (issue 111). */
  noteIcons: boolean;
  /** Show a note's name in the colour of its `color` property (issue 116). */
  noteColors: boolean;
  /** Set `created` on a new note, and the date of the change on every save (issue 69). */
  dateProperties: boolean;
  /** The name of the property that holds the date of the last change (issue 162). */
  modifiedProperty: ModifiedProperty;
  /** Open web links from notes in the app's reader instead of the browser. */
  openLinksInReader: boolean;
  /** Tick a task when every task under it is ticked, and untick it when one is not (issue 83). */
  checkParentTasks: boolean;
  /** Ticking or unticking a task does the same to every task under it (issue 83). */
  checkChildTasks: boolean;
  /** A click on a folder's name opens the note inside it named after it (issue 82). */
  folderNotes: boolean;
  /** List the vaults in the menu of the app's icon, on Linux (issue 174). */
  vaultActions: boolean;
  /** Give each folder made in the file list its note at once. */
  folderNoteAutoCreate: boolean;
  /** A note inside the vault whose text a new folder note starts with. Empty: an empty note. */
  folderNoteTemplate: string;
  /** A second calendar shown in the calendar panel (issue 85): an Intl calendar name, or "" for none. */
  secondCalendar: string;
  /** The day the calendar panel's weeks start on (issue 161). */
  weekStart: WeekStart;
}

export const DEFAULT_SETTINGS: AppSettings = {
  autoSaveInterval: 30,
  spellCheck: false,
  accentColor: "#89b4fa",
  fontSize: 15,
  lineHeight: 1.75,
  editorFont: "JetBrains Mono",
  textFont: "Inter",
  tabSize: 4,
  textDirection: "ltr",
  vimMode: false,
  blockHandles: true,
  formattingToolbar: "top",
  spoilers: false,
  underlineMarks: false,
  gitSyncInterval: 5,
  syncOnSave: false,
  pullOnOpen: true,
  commitMessageFormat: "Sync {date} {time}",
  extraSyncProvider: "none",
  folderSync: { targetPath: "", direction: "both" },
  webdavSync: { url: "", username: "", password: "", remotePath: "/Noteriv", encryptionPassword: "" },
  s3Sync: { endpoint: "", bucket: "", region: "", accessKeyId: "", prefix: "Noteriv" },
  syncFilter: { images: true, pdfs: true, audio: false, video: false, settings: false, excludeFolders: "" },
  theme: "catppuccin-mocha",
  followSystemTheme: false,
  lightTheme: "catppuccin-latte",
  darkTheme: "catppuccin-mocha",
  autoUpdate: true,
  autoCollapseSidebar: true,
  sidebarCollapseWidth: 800,
  updateLinksOnRename: true,
  linkFormat: "shortest",
  useWikilinks: true,
  newNoteLocation: "root",
  newNoteFolder: "",
  uniqueNoteFolder: "",
  uniqueNoteFormat: "YYYYMMDDHHmm",
  uniqueNoteTemplate: "",
  interfaceZoom: 100,
  hideSingleTabBar: false,
  inlineTitle: true,
  hideProperties: "auto",
  panelButtonsInTitleBar: false,
  openNotesIn: "newTab",
  bookmarksInNotes: false,
  dailyNoteFolder: "Daily",
  dailyNoteTemplate: "",
  attachmentFolder: "attachments",
  excludedFiles: "",
  deletedFiles: "noteriv",
  trayIcon: false,
  fileSort: "manual",
  autoRevealFile: false,
  hoverPreviews: false,
  homeNotes: false,
  titleFromProperty: false,
  titleFromHtml: false,
  htmlMatchTheme: false,
  aiProvider: "",
  aiModels: {},
  aiCloudflareAccount: "",
  aiCustomAddress: "",
  noteIcons: false,
  noteColors: false,
  dateProperties: false,
  modifiedProperty: "updated",
  openLinksInReader: false,
  checkParentTasks: false,
  checkChildTasks: false,
  folderNotes: false,
  vaultActions: false,
  folderNoteAutoCreate: false,
  folderNoteTemplate: "",
  secondCalendar: "",
  weekStart: "sunday",
};

export const ACCENT_COLORS = [
  { name: "Blue", value: "#89b4fa" },
  { name: "Lavender", value: "#b4befe" },
  { name: "Mauve", value: "#cba6f7" },
  { name: "Pink", value: "#f38ba8" },
  { name: "Peach", value: "#fab387" },
  { name: "Yellow", value: "#f9e2af" },
  { name: "Green", value: "#a6e3a1" },
  { name: "Teal", value: "#94e2d5" },
];

/**
 * Monospace fonts, for Source mode and for code inside notes. JetBrains Mono
 * ships with the app (src/app/fonts.css). The others are only there when the
 * computer has them, and the list says so: until 3.0.6 it offered six names
 * and on a computer with none of them installed every one gave the same
 * system typewriter face (issue 56).
 */
export const EDITOR_FONTS = [
  { name: "JetBrains Mono", value: "JetBrains Mono" },
  { name: "Fira Code (if installed)", value: "Fira Code" },
  { name: "Cascadia Code (if installed)", value: "Cascadia Code" },
  { name: "Source Code Pro (if installed)", value: "Source Code Pro" },
  { name: "SF Mono (macOS)", value: "SF Mono" },
  { name: "System Mono", value: "monospace" },
];

/** Fonts for note text in Live and View. Inter ships with the app; the rest are the computer's own. */
export const TEXT_FONTS = [
  { name: "Inter", value: "Inter" },
  { name: "System", value: "system" },
  { name: "Serif", value: "serif" },
  { name: "Monospace (the code font)", value: "mono" },
];

/** The system's own monospace font: `ui-monospace` is how a web view reaches SF Mono on a Mac. */
const SYSTEM_MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace";

/** The font list for code. A font the computer lacks falls back to the one the app ships, never to a bare `monospace`. */
export function codeFontStack(font: string): string {
  if (font === "monospace") return SYSTEM_MONO;
  if (font === "SF Mono") return `ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, Consolas, monospace`;
  if (!font || font === "JetBrains Mono") return `'JetBrains Mono', ${SYSTEM_MONO}`;
  return `'${font.replace(/['"\\;{}]/g, "")}', 'JetBrains Mono', ${SYSTEM_MONO}`;
}

/** The font list for note text in Live and View. An unknown choice reads as the default. */
export function textFontStack(font: string, codeFont: string): string {
  switch (font) {
    case "mono":
      return codeFontStack(codeFont);
    case "serif":
      return "ui-serif, 'Iowan Old Style', 'Palatino Linotype', Georgia, 'Noto Serif', serif";
    case "system":
      return "system-ui, -apple-system, 'Segoe UI', sans-serif";
    default:
      return "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif";
  }
}

export const AUTO_SAVE_OPTIONS = [
  { label: "Off", value: 0 },
  { label: "10 seconds", value: 10 },
  { label: "30 seconds", value: 30 },
  { label: "1 minute", value: 60 },
  { label: "5 minutes", value: 300 },
];

export const SYNC_OPTIONS = [
  { label: "Off", value: 0 },
  { label: "1 minute", value: 1 },
  { label: "5 minutes", value: 5 },
  { label: "10 minutes", value: 10 },
  { label: "30 minutes", value: 30 },
];

export function applySettings(s: AppSettings) {
  const root = document.documentElement.style;
  root.setProperty("--accent", s.accentColor);
  root.setProperty("--editor-font-size", `${s.fontSize}px`);
  root.setProperty("--editor-line-height", String(s.lineHeight));
  root.setProperty("--editor-font", codeFontStack(s.editorFont));
  root.setProperty("--text-font", textFontStack(s.textFont, s.editorFont));
  setTabSize(s.tabSize);
  setVimMode(s.vimMode);
  setBlockHandles(s.blockHandles);
  setToolbarPlace(s.formattingToolbar);
  setHoverPreviews(s.hoverPreviews);
  setExtraMarks({ spoilers: s.spoilers, underline: s.underlineMarks });
  setDefaultDirection(s.textDirection);
  setCheckboxSync({ parents: s.checkParentTasks, children: s.checkChildTasks });
  showZoom(s.interfaceZoom);
}

export function mergeSettings(saved: Partial<AppSettings>): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    // A choice saved before a kind was added keeps the default for that kind.
    syncFilter: { ...DEFAULT_SETTINGS.syncFilter, ...(saved.syncFilter ?? {}) },
    textDirection: textDirectionOf(saved.textDirection),
    modifiedProperty: modifiedPropertyOf(saved),
    weekStart: weekStartOf(saved.weekStart),
    formattingToolbar: toolbarPlaceOf(saved.formattingToolbar),
    // A value this version does not know is as good as none.
    hideProperties: saved.hideProperties === "always" || saved.hideProperties === "never" ? saved.hideProperties : "auto",
  };
}

/** Whether a note's properties are shown above its text, with the Note properties panel open or not (issue 137). */
export function propertiesAboveNote(setting: AppSettings["hideProperties"], panelOpen: boolean): boolean {
  return setting === "never" || (setting === "auto" && !panelOpen);
}

/**
 * A sync's commit message. `{date}` is the local date, like `{time}`: up to
 * 3.4.0 it was the date in UTC, a day ahead in the evening in the Americas.
 */
export function formatCommitMessage(template: string, changeCount?: number, now = new Date()): string {
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return template
    .replace("{date}", date)
    .replace("{time}", now.toLocaleTimeString())
    .replace("{count}", String(changeCount ?? 0));
}
