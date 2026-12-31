/** Hotkey action identifiers */
export type HotkeyAction =
  // File
  | "save"
  | "saveAs"
  | "newFile"
  | "newFolder"
  | "openFile"
  | "closeTab"
  | "closeAllTabs"
  | "closeOtherTabs"
  | "reopenClosedTab"
  | "deleteFile"
  | "changeNoteIcon"
  | "pinToHome"
  | "moveToFolder"
  // Navigation
  | "nextTab"
  | "prevTab"
  | "goToTab1"
  | "goToTab2"
  | "goToTab3"
  | "goToTab4"
  | "goToTab5"
  | "goToTab6"
  | "goToTab7"
  | "goToTab8"
  | "goToTab9"
  | "switchToVault1"
  | "switchToVault2"
  | "switchToVault3"
  | "switchToVault4"
  | "switchToVault5"
  | "switchToVault6"
  | "switchToVault7"
  | "switchToVault8"
  | "switchToVault9"
  | "quickOpen"
  | "recentNotes"
  | "commandPalette"
  // Search
  | "findInFile"
  | "findInVault"
  // View
  | "toggleSidebar"
  | "toggleViewMode"
  | "toggleSplitView"
  | "toggleMindmap"
  | "toggleFullscreen"
  | "zenMode"
  | "settings"
  // Edit
  | "undo"
  | "redo"
  // Formatting
  | "toggleBold"
  | "toggleItalic"
  | "toggleCode"
  | "toggleStrikethrough"
  | "toggleUnderline"
  | "toggleSpoiler"
  | "toggleHighlight"
  | "highlightColor"
  | "insertLink"
  | "insertImage"
  | "insertHorizontalRule"
  | "insertCodeBlock"
  | "insertBlockquote"
  | "insertTaskList"
  | "insertTable"
  // Sync
  | "gitSync"
  // Daily notes
  | "dailyNote"
  // Outline
  | "toggleOutline"
  // New features
  | "graphView"
  | "toggleBacklinks"
  | "toggleTags"
  | "toggleBookmarksPane"
  | "insertTemplate"
  | "toggleBookmark"
  | "randomNote"
  | "noteComposer"
  | "fileRecovery"
  | "exportPDF"
  | "exportVaultZip"
  | "audioRecorder"
  | "attachments"
  | "slidePresentation"
  | "pluginManager"
  | "cssSnippets"
  // New features
  | "calendarView"
  | "aiChat"
  | "newBoard"
  | "insertDrawing"
  | "insertToc"
  | "updateToc"
  | "insertDataview"
  | "focusMode"
  | "publishNote"
  | "flashcardReview"
  | "startCollab"
  | "newCanvas"
  | "openPdfViewer"
  | "exportPdfAnnotations"
  | "openTrash"
  | "togglePinTab"
  | "noteHistory"
  | "timeScrubber"
  | "toggleLint"
  | "splitEditor"
  | "closeSplit"
  | "vaultInsights"
  | "localGraph"
  | "bookmarkHeading"
  | "uniqueNote"
  | "toggleFootnotes"
  | "addProperty"
  | "toggleAllProperties"
  | "toggleNoteProperties"
  | "toggleVersionHistory"
  | "manageWorkspaces"
  | "newBase"
  | "importNotes"
  | "openInNewWindow"
  | "moveToNewWindow"
  | "openWebReader"
  | "saveWorkspaceLayout"
  | "revealActiveFile"
  | "collapseAllFolders"
  | "foldAll"
  | "unfoldAll"
  | "toggleVimMode"
  | "toggleTextDirection"
  // Knowledge
  | "knowledgeIngest";

export interface HotkeyBinding {
  action: HotkeyAction;
  label: string;
  keys: string; // e.g. "Ctrl+S", "Ctrl+Shift+F"
  category: string;
}

const NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/** Default keybindings */
export const DEFAULT_HOTKEYS: HotkeyBinding[] = [
  // File
  { action: "save", label: "Save", keys: "Ctrl+S", category: "File" },
  { action: "saveAs", label: "Save As", keys: "Ctrl+Shift+S", category: "File" },
  { action: "newFile", label: "New File", keys: "Ctrl+N", category: "File" },
  { action: "newFolder", label: "New Folder", keys: "Ctrl+Shift+N", category: "File" },
  { action: "openFile", label: "Open File", keys: "Ctrl+O", category: "File" },
  { action: "closeTab", label: "Close Tab", keys: "Ctrl+W", category: "File" },
  { action: "closeAllTabs", label: "Close All Tabs", keys: "Ctrl+Shift+W", category: "File" },
  { action: "closeOtherTabs", label: "Close Other Tabs", keys: "", category: "File" },
  // Ctrl+Shift+T as in browsers (issue 107); Pin/Unpin Tab had it up to 4.3.0.
  { action: "reopenClosedTab", label: "Undo Close Tab", keys: "Ctrl+Shift+T", category: "File" },
  { action: "deleteFile", label: "Delete File", keys: "", category: "File" },
  { action: "changeNoteIcon", label: "Change Note Icon", keys: "", category: "File" },
  { action: "pinToHome", label: "Pin or Unpin Note on Home Screen", keys: "", category: "File" },
  { action: "moveToFolder", label: "Move File to Another Folder", keys: "", category: "File" },

  // Navigation
  { action: "nextTab", label: "Next Tab", keys: "Ctrl+Tab", category: "Navigation" },
  { action: "prevTab", label: "Previous Tab", keys: "Ctrl+Shift+Tab", category: "Navigation" },
  { action: "quickOpen", label: "Quick Open", keys: "Ctrl+P", category: "Navigation" },
  { action: "recentNotes", label: "Recent Notes", keys: "Ctrl+J", category: "Navigation" },
  { action: "commandPalette", label: "Command Palette", keys: "Ctrl+Shift+P", category: "Navigation" },

  // Search
  { action: "findInFile", label: "Find in File", keys: "Ctrl+F", category: "Search" },
  { action: "findInVault", label: "Find in Vault", keys: "Ctrl+Shift+F", category: "Search" },

  // View
  { action: "toggleSidebar", label: "Toggle Sidebar", keys: "Ctrl+B", category: "View" },
  { action: "toggleViewMode", label: "Toggle View Mode", keys: "Ctrl+E", category: "View" },
  { action: "toggleSplitView", label: "Toggle Split View", keys: "", category: "View" },
  { action: "toggleMindmap", label: "Toggle Mindmap", keys: "", category: "View" },
  { action: "toggleFullscreen", label: "Toggle Fullscreen", keys: "F11", category: "View" },
  { action: "zenMode", label: "Zen Mode", keys: "Ctrl+Shift+E", category: "View" },
  { action: "settings", label: "Settings", keys: "Ctrl+,", category: "View" },

  // Edit
  { action: "undo", label: "Undo", keys: "Ctrl+Z", category: "Edit" },
  { action: "redo", label: "Redo", keys: "Ctrl+Shift+Z", category: "Edit" },

  // Formatting
  { action: "toggleBold", label: "Bold", keys: "", category: "Formatting" },
  { action: "toggleItalic", label: "Italic", keys: "Ctrl+I", category: "Formatting" },
  { action: "toggleCode", label: "Inline Code", keys: "Ctrl+`", category: "Formatting" },
  { action: "toggleStrikethrough", label: "Strikethrough", keys: "", category: "Formatting" },
  { action: "toggleUnderline", label: "Underline", keys: "", category: "Formatting" },
  { action: "toggleSpoiler", label: "Spoiler", keys: "", category: "Formatting" },
  { action: "toggleHighlight", label: "Highlight", keys: "", category: "Formatting" },
  { action: "highlightColor", label: "Highlight Color", keys: "", category: "Formatting" },
  { action: "insertLink", label: "Insert Link", keys: "Ctrl+K", category: "Formatting" },
  { action: "insertImage", label: "Insert Image", keys: "", category: "Formatting" },
  { action: "insertHorizontalRule", label: "Horizontal Rule", keys: "", category: "Formatting" },
  { action: "insertCodeBlock", label: "Code Block", keys: "", category: "Formatting" },
  { action: "insertBlockquote", label: "Blockquote", keys: "", category: "Formatting" },
  { action: "insertTaskList", label: "Task List", keys: "", category: "Formatting" },
  { action: "insertTable", label: "Insert Table", keys: "", category: "Formatting" },

  // Sync
  { action: "gitSync", label: "Sync Now", keys: "Ctrl+Shift+G", category: "Sync" },

  // Daily notes
  { action: "dailyNote", label: "Open Daily Note", keys: "Ctrl+D", category: "Navigation" },

  // Outline
  { action: "toggleOutline", label: "Toggle Outline", keys: "Ctrl+Shift+O", category: "View" },

  // New features
  { action: "graphView", label: "Graph View", keys: "Ctrl+G", category: "View" },
  { action: "toggleBacklinks", label: "Toggle Backlinks", keys: "", category: "View" },
  { action: "toggleTags", label: "Toggle Tag Pane", keys: "", category: "View" },
  { action: "toggleBookmarksPane", label: "Toggle Bookmarks Pane", keys: "", category: "View" },
  { action: "insertTemplate", label: "Insert Template", keys: "Ctrl+T", category: "Edit" },
  { action: "toggleBookmark", label: "Toggle Bookmark", keys: "Ctrl+Shift+B", category: "File" },
  { action: "randomNote", label: "Open Random Note", keys: "Ctrl+Shift+R", category: "Navigation" },
  { action: "noteComposer", label: "Note Composer", keys: "", category: "Edit" },
  { action: "fileRecovery", label: "File Recovery", keys: "", category: "File" },
  { action: "exportPDF", label: "Export as PDF", keys: "", category: "File" },
  { action: "exportVaultZip", label: "Export Vault as .zip", keys: "", category: "File" },
  { action: "audioRecorder", label: "Audio Recorder", keys: "", category: "Edit" },
  { action: "attachments", label: "Attachment Manager", keys: "", category: "Edit" },
  { action: "slidePresentation", label: "Start Presentation", keys: "", category: "View" },
  // Ecosystem
  { action: "pluginManager", label: "Plugin Manager", keys: "", category: "View" },
  { action: "cssSnippets", label: "CSS Snippets", keys: "", category: "View" },
  // New features
  { action: "calendarView", label: "Toggle Calendar", keys: "", category: "View" },
  { action: "aiChat", label: "Toggle AI Chat", keys: "", category: "View" },
  { action: "newBoard", label: "New Board", keys: "", category: "File" },
  { action: "insertDrawing", label: "New Drawing", keys: "", category: "Edit" },
  { action: "insertToc", label: "Insert Table of Contents", keys: "", category: "Edit" },
  { action: "updateToc", label: "Update Table of Contents", keys: "", category: "Edit" },
  { action: "insertDataview", label: "Insert Dataview Query", keys: "", category: "Edit" },
  { action: "focusMode", label: "Toggle Focus Mode", keys: "Ctrl+Shift+D", category: "View" },
  { action: "publishNote", label: "Publish Note as HTML", keys: "", category: "File" },
  { action: "flashcardReview", label: "Flashcard Review", keys: "", category: "Navigation" },
  { action: "startCollab", label: "Live Collaboration", keys: "", category: "Edit" },
  { action: "newCanvas", label: "New Canvas / Whiteboard", keys: "", category: "File" },
  // PDF
  { action: "openPdfViewer", label: "Open PDF", keys: "", category: "File" },
  { action: "exportPdfAnnotations", label: "Export PDF Annotations", keys: "", category: "File" },
  // Trash
  { action: "openTrash", label: "Toggle Trash", keys: "", category: "View" },
  // Tab pinning
  { action: "togglePinTab", label: "Pin/Unpin Tab", keys: "Ctrl+Shift+A", category: "File" },
  // Note history & lint
  { action: "noteHistory", label: "Note History", keys: "", category: "View" },
  { action: "timeScrubber", label: "Time Scrubber", keys: "Ctrl+Shift+H", category: "View" },
  { action: "toggleLint", label: "Toggle Lint Warnings", keys: "Ctrl+Shift+L", category: "View" },
  { action: "splitEditor", label: "Split Editor", keys: "Ctrl+\\", category: "View" },
  { action: "closeSplit", label: "Close Split", keys: "Ctrl+Shift+\\", category: "View" },
  { action: "vaultInsights", label: "Vault Insights", keys: "", category: "View" },
  { action: "localGraph", label: "Open Local Graph", keys: "", category: "View" },
  { action: "bookmarkHeading", label: "Bookmark the Heading Under the Cursor", keys: "", category: "Navigation" },
  { action: "uniqueNote", label: "Create New Unique Note", keys: "", category: "File" },
  { action: "toggleFootnotes", label: "Toggle Footnotes", keys: "", category: "View" },
  { action: "addProperty", label: "Add Property to the Open Note", keys: "", category: "Edit" },
  { action: "toggleAllProperties", label: "Toggle All Properties", keys: "", category: "View" },
  { action: "toggleNoteProperties", label: "Toggle Note Properties", keys: "", category: "View" },
  { action: "toggleVersionHistory", label: "Toggle Version History", keys: "", category: "View" },
  { action: "manageWorkspaces", label: "Manage Workspace Layouts", keys: "", category: "View" },
  { action: "newBase", label: "Create New Base", keys: "", category: "File" },
  { action: "importNotes", label: "Import Notes from Another App", keys: "", category: "File" },
  { action: "openInNewWindow", label: "Open the Note in a New Window", keys: "", category: "View" },
  { action: "moveToNewWindow", label: "Move the Note to a New Window", keys: "", category: "View" },
  { action: "openWebReader", label: "Open the Web Page Reader", keys: "", category: "View" },
  { action: "saveWorkspaceLayout", label: "Save Workspace Layout", keys: "", category: "View" },
  { action: "revealActiveFile", label: "Reveal the Open Note in the File List", keys: "", category: "Navigation" },
  { action: "collapseAllFolders", label: "Collapse All Folders", keys: "", category: "View" },
  { action: "toggleVimMode", label: "Toggle Vim Mode", keys: "", category: "Edit" },
  { action: "toggleTextDirection", label: "Toggle Text Direction", keys: "", category: "Edit" },
  { action: "foldAll", label: "Fold All Headings and Lists", keys: "", category: "View" },
  { action: "unfoldAll", label: "Unfold All Headings and Lists", keys: "", category: "View" },
  // Knowledge
  { action: "knowledgeIngest", label: "Knowledge: Ingest Source", keys: "", category: "Knowledge" },
  // Tabs and vaults by number (issues 95, 96). They come last, so a key a
  // user had already given to another action keeps doing that.
  ...NUMBERS.map((n): HotkeyBinding => ({
    action: `goToTab${n}`,
    label: `Go to Tab ${n}`,
    keys: `Ctrl+${n}`,
    category: "Navigation",
  })),
  ...NUMBERS.map((n): HotkeyBinding => ({
    action: `switchToVault${n}`,
    label: `Switch to Vault ${n}`,
    keys: `Ctrl+Alt+${n}`,
    category: "Navigation",
  })),
];

/** The tab a "Go to Tab" action goes to, counted from 1; null for other actions. */
export function tabNumberOf(action: HotkeyAction): number | null {
  const match = /^goToTab([1-9])$/.exec(action);
  return match ? Number(match[1]) : null;
}

/** The vault a "Switch to Vault" action switches to, counted from 1; null for other actions. */
export function vaultNumberOf(action: HotkeyAction): number | null {
  const match = /^switchToVault([1-9])$/.exec(action);
  return match ? Number(match[1]) : null;
}

/**
 * Parse a key combo string like "Ctrl+Shift+F" and check if
 * a KeyboardEvent matches it.
 */
/**
 * Actions the editor handles itself. The app's key handler skips these, and the
 * editor keeps their keys.
 */
export const EDITOR_NATIVE_ACTIONS: ReadonlySet<HotkeyAction> = new Set<HotkeyAction>([
  "findInFile",
  "undo",
  "redo",
]);

// The bindings currently in effect, kept here so the editor can consult them
// without being re-created whenever a shortcut is rebound.
let activeHotkeys: HotkeyBinding[] = DEFAULT_HOTKEYS;

export function setActiveHotkeys(bindings: HotkeyBinding[]): void {
  activeHotkeys = bindings;
}

/**
 * True when a key press is one of the app's shortcuts. The editor uses this to
 * leave the key alone: otherwise Ctrl+G opens the graph and the editor's search
 * panel, and Ctrl+D opens the daily note and selects the next occurrence.
 */
export function isAppHotkey(e: KeyboardEvent): boolean {
  return activeHotkeys.some(
    (b) => b.keys && !EDITOR_NATIVE_ACTIONS.has(b.action) && matchesHotkey(e, b.keys)
  );
}

/**
 * The key of a key press, lower case, as a binding names it: "a", "1",
 * "tab", "space", "f11". `e.key` is what the key types, so a letter is the
 * one on the user's own keyboard layout. Some keys are also known by where
 * they are (`e.code`):
 *
 * - Space: `e.key` is " ", which a binding writes as "Space" (issue 91).
 * - Tab: WebKitGTK gives Ctrl+Shift+Tab an `e.key` of "Unidentified" on
 *   Linux (issue 97), which no binding can name.
 * - The digits: on a French keyboard the key marked 1 types "&", and on a
 *   Mac Option changes what it types. Not with Ctrl and Alt both held: on
 *   Windows that is how AltGr arrives, and AltGr+7 is how a German keyboard
 *   types "{". That press must type its character, not switch vaults; a
 *   Ctrl+Alt+7 that types nothing still has "7" as its `e.key`.
 * - The backslash: with Shift its key types "|", so Ctrl+Shift+\ came as
 *   Ctrl+Shift+|. Only where it does: on a German keyboard the key in that
 *   place types "#" and "'".
 */
function pressedKeys(e: KeyboardEvent): string[] {
  const key = e.key.toLowerCase();
  const keys = [key === " " ? "space" : key];
  const code = e.code ?? "";
  if (code === "Space") keys.push("space");
  else if (code === "Tab") keys.push("tab");
  else if (/^Digit[0-9]$/.test(code) && !(e.ctrlKey && e.altKey)) keys.push(code.slice(5));
  else if (e.shiftKey && key === "|" && (code === "Backslash" || code === "IntlBackslash")) keys.push("\\");
  return keys;
}

export function matchesHotkey(e: KeyboardEvent, keys: string): boolean {
  const parts = keys.toLowerCase().split("+").map((p) => p.trim());
  const needCtrl = parts.includes("ctrl") || parts.includes("cmd");
  const needShift = parts.includes("shift");
  const needAlt = parts.includes("alt");
  const key = parts.find(
    (p) => p !== "ctrl" && p !== "cmd" && p !== "shift" && p !== "alt"
  );
  if (!key) return false;

  const mod = e.metaKey || e.ctrlKey;
  if (needCtrl && !mod) return false;
  if (!needCtrl && mod) return false;
  if (needShift !== e.shiftKey) return false;
  if (needAlt !== e.altKey) return false;

  return pressedKeys(e).includes(key);
}

/**
 * Format a key combo for display — replaces Ctrl with Cmd on macOS.
 */
export function formatHotkey(keys: string, platform: string): string {
  if (platform === "darwin") {
    return keys
      .replace(/Ctrl/g, "\u2318")
      .replace(/Shift/g, "\u21E7")
      .replace(/Alt/g, "\u2325")
      .replace(/\+/g, "");
  }
  return keys;
}

/**
 * Convert a KeyboardEvent to a key combo string.
 * Used when recording a new binding.
 */
export function eventToKeyString(e: KeyboardEvent): string | null {
  const key = e.key;
  // Ignore standalone modifier presses
  if (["Control", "Shift", "Alt", "Meta"].includes(key)) return null;

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.shiftKey) parts.push("Shift");
  if (e.altKey) parts.push("Alt");

  // Normalize key name. A key with no name (Ctrl+Shift+Tab on Linux, issue
  // 97) is named by where it is, when that is a key a binding can name.
  let keyName = key;
  if (key === "Unidentified" || key === "Dead") {
    if (e.code === "Tab" || e.code === "Space") keyName = e.code;
    else if (/^Key[A-Z]$/.test(e.code)) keyName = e.code.slice(3);
    else if (/^Digit[0-9]$/.test(e.code)) keyName = e.code.slice(5);
    else return null;
  } else if (key === " ") keyName = "Space";
  else if (key.length === 1) keyName = key.toUpperCase();
  else if (key === "ArrowUp") keyName = "Up";
  else if (key === "ArrowDown") keyName = "Down";
  else if (key === "ArrowLeft") keyName = "Left";
  else if (key === "ArrowRight") keyName = "Right";

  parts.push(keyName);
  return parts.join("+");
}

/** Actions whose default key was given out after people had set their own keys. */
function givenOutLater(action: HotkeyAction): boolean {
  return !!(tabNumberOf(action) || vaultNumberOf(action)) || ["reopenClosedTab", "togglePinTab", "recentNotes"].includes(action);
}

/** Merge saved bindings (partial) over defaults */
export function mergeHotkeys(
  saved: Partial<Record<HotkeyAction, string>>
): HotkeyBinding[] {
  // The keys the user gave actions themselves. A key given out later (the
  // number keys in 4.3.0, then Undo Close Tab's, Pin/Unpin Tab's new one and
  // Recent Notes') that one of them already uses is left unbound, so it does not take
  // the key away from what it did before.
  const taken = new Set(
    Object.values(saved)
      .filter((keys): keys is string => !!keys)
      .map((keys) => keys.toLowerCase())
  );
  return DEFAULT_HOTKEYS.map((def) => {
    const own = saved[def.action];
    if (own !== undefined) return { ...def, keys: own };
    const yields = givenOutLater(def.action) && taken.has(def.keys.toLowerCase());
    return { ...def, keys: yields ? "" : def.keys };
  });
}

/** Extract just the action→keys map for saving */
export function hotkeysToPersist(
  bindings: HotkeyBinding[]
): Partial<Record<HotkeyAction, string>> {
  const result: Partial<Record<HotkeyAction, string>> = {};
  for (const b of bindings) {
    const def = DEFAULT_HOTKEYS.find((d) => d.action === b.action);
    if (def && b.keys !== def.keys) {
      result[b.action] = b.keys;
    }
  }
  return result;
}
