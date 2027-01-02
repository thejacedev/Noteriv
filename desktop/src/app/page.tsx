"use client";

import { useState, useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Sidebar from "@/components/Sidebar";
import TitleBar from "@/components/TitleBar";
import SetupWizard from "@/components/SetupWizard";
import DocumentTitle from "@/components/DocumentTitle";
import FormattingToolbar from "@/components/FormattingToolbar";
import SplitPane from "@/components/SplitPane";
import ResizablePanel from "@/components/ResizablePanel";
import ContextMenu, { ContextMenuItem } from "@/components/ContextMenu";
import SettingsModal, { type Section as SettingsSection } from "@/components/SettingsModal";
import AiChatPanel from "@/components/AiChatPanel";
import HomeScreen from "@/components/HomeScreen";
import QuickOpen from "@/components/QuickOpen";
import FolderPicker from "@/components/FolderPicker";
import EmojiPicker from "@/components/EmojiPicker";
import { pathInVault, removePinned, renamePinned, togglePinned, type HomePins } from "@/lib/pinned-notes";
import { usePinnedNotes } from "@/lib/use-pinned-notes";
import { movedInto, movedMessage } from "@/lib/move-to-folder";
import VaultSearch from "@/components/VaultSearch";
import CommandPalette from "@/components/CommandPalette";
import { neighbourTab, tabsInShownOrder } from "@/lib/tab-order";
import { rememberClosedTabs, reopenIndex, takeClosedTab, type ClosedTab } from "@/lib/closed-tabs";
import OutlinePanel from "@/components/OutlinePanel";
import VimMode from "@/components/VimMode";
import TextDirectionButton from "@/components/TextDirectionButton";
import { DIRECTION_PROPERTY, noteDirection, textDirectionOf } from "@/lib/text-direction";
import PanelButton, { type PanelAboutFile, type PanelToggle, type PanelWithButton } from "@/components/PanelButton";
import BacklinksPanel from "@/components/BacklinksPanel";
import TagPane from "@/components/TagPane";
import TemplatePicker from "@/components/TemplatePicker";
import BookmarksPanel from "@/components/BookmarksPanel";
import LinkDialog from "@/components/LinkDialog";
import PropertiesEditor from "@/components/PropertiesEditor";
import AllPropertiesPanel from "@/components/AllPropertiesPanel";
import NotePropertiesPanel from "@/components/NotePropertiesPanel";
import WorkspacesModal from "@/components/WorkspacesModal";
import BaseView from "@/components/BaseView";
import { addText, fileNameFromTitle, freeNoteName, headingLine, linkWriteQuestion, type AppRequest } from "@/lib/app-requests";
import { nameKey } from "@/lib/name-key";
import { fromVaultRelative, toVaultRelative } from "@/lib/vault-paths";
import { recentFiles, rememberFile, renameRecentFiles } from "@/lib/recent-files";
import { ancestorFoldersOf, childPath, fileNameOf, isInsideFolder, listedPath, listedPaths, noteTitleOf, parentFolderOf, pathAfterRename, siblingPath } from "@/lib/file-path";
import ImportModal from "@/components/ImportModal";
import { NEW_BASE } from "@/lib/bases-data";
import {
  EMPTY_LAYOUTS,
  fromStoredLayout,
  openPanels,
  panelsToWorkspace,
  parseLayouts,
  putLayout,
  removeLayout,
  renameLayout,
  serializeLayouts,
  toStoredLayout,
  workspacePanels,
  type Layout,
  type LayoutStore,
} from "@/lib/workspaces";
import { deleteProperty, hasInvalidProperties, parsePropertyTypes, readProperties, serializePropertyTypes, setProperty, type PropertyType } from "@/lib/properties";
import {
  FAVORITE_PROPERTY,
  bookmarksWithFavorites,
  canHoldFavorite,
  favoriteKey,
  favoriteValue,
  listAfterPaneChange,
  type NoteFavorites,
} from "@/lib/bookmarks-in-notes";
import { frontmatterLineCount, hasProperties } from "@/lib/frontmatter-block";
import NoteComposer from "@/components/NoteComposer";
import FileRecovery from "@/components/FileRecovery";
import AudioRecorder from "@/components/AudioRecorder";
import AttachmentManager from "@/components/AttachmentManager";
import PluginManagerModal from "@/components/PluginManager";
import CSSSnippets from "@/components/CSSSnippets";
import CalendarPanel from "@/components/CalendarPanel";
import DataviewBlock from "@/components/DataviewBlock";
import { isBoardContent, isBoardFile, createBoardContent } from "@/lib/board-utils";
import { generateDrawingName, createEmptyDrawing, serializeDrawing } from "@/lib/drawing-utils";
import { isPdfFile } from "@/lib/pdf-annotation";
import { tabKindOf, type TabKind } from "@/lib/tab-kind";
import { ICON_PROPERTY, noteIcon, noteIconMap } from "@/lib/note-icon";
import { noteColorIn, noteColorMap } from "@/lib/note-color";
import { titleKey } from "@/lib/note-titles";
import PublishPreview from "@/components/PublishPreview";
import FlashcardReview from "@/components/FlashcardReview";
import CollabPanel from "@/components/CollabPanel";
import TrashPanel from "@/components/TrashPanel";
import NoteHistory from "@/components/NoteHistory";
import VersionHistoryPanel from "@/components/VersionHistoryPanel";
import TimeScrubber from "@/components/TimeScrubber";
import LintPanel from "@/components/LintPanel";
import ConfirmDialogHost, { choiceDialog, confirmDialog, type DialogChoice } from "@/components/ConfirmDialog";
import { trashFile, cleanupOldTrash } from "@/lib/trash-utils";
import { setVimCommands } from "@/lib/vim-store";
import { isExternalPath, parseDestination } from "@/lib/link-resolve";
import { insertTocPlaceholder, generateTocBlock, updateTocBlocks, hasTocBlock } from "@/lib/toc-utils";
import { splitWikiTarget, findAnchorLine, findLinkedFile, findLinkedNote, linkKey, type WikiAnchor } from "@/lib/wiki-link-utils";
import { pdfPage } from "@/lib/embed-utils";
import { linkUpdateMessage, updateOpenNote } from "@/lib/link-updates";
import { linkPlace } from "@/lib/link-open";
import { pageTakesOutsideDrops, refuseStrayDrops } from "@/lib/outside-drops";
import { noteContaining, notePathFacet } from "@/lib/note-path";
import { dateStampOf, takesDateProperties, withCreatedProperties, withModifiedProperty, type ModifiedProperty } from "@/lib/date-properties";
import { changeBetween } from "@/lib/replace-document";
import { countWords, plural } from "@/lib/text-stats";
import { newNoteFolder, nextUniqueName, templatePath, uniqueNoteFolder } from "@/lib/file-list";
import { folderNotePath } from "@/lib/folder-notes";
import { secondCalendarOf } from "@/lib/second-calendar";
import { weekStartDay } from "@/lib/week-start";
import { fillTemplate } from "@/lib/template-utils";
import { createLinePosition } from "@/lib/line-position";
import { createScrollLink } from "@/lib/scroll-link";
import { createReadingPlaces, type ReadingPlaces } from "@/lib/reading-place";
import { isHtmlFile } from "@/lib/html-page";
import { setLinkPrefs, setVaultPrefs } from "@/lib/vault-prefs";
import FootnotesPanel from "@/components/FootnotesPanel";
import { findNoteByAlias, invalidateVaultIndex, loadVaultIndex } from "@/lib/vault-index";
import { unfoldAll } from "@codemirror/language";
import { Transaction } from "@codemirror/state";
import { foldAllHeadingsAndLists, propertiesAdded } from "@/lib/editor-extensions";
import { insertAtCursor } from "@/lib/editor-commands";
import { showHighlightPalette, showHighlightPaletteAtCursor, toggleHighlight } from "@/components/markdown/highlight-palette";
import {
  HotkeyBinding,
  HotkeyAction,
  DEFAULT_HOTKEYS,
  matchesHotkey,
  tabNumberOf,
  vaultNumberOf,
  mergeHotkeys,
  hotkeysToPersist,
  isAppHotkey,
  EDITOR_NATIVE_ACTIONS,
  setActiveHotkeys,
} from "@/lib/hotkeys";
import {
  AppSettings,
  DEFAULT_SETTINGS,
  mergeSettings,
  applySettings,
  formatCommitMessage,
  propertiesAboveNote,
} from "@/lib/settings";
import { imagePlace, type ImagePlace } from "@/lib/image-text";
import { linkDraft, linkFor, type LinkDraft } from "@/lib/link-text";
import { autoSyncApplies, providerConfig } from "@/lib/sync-providers";
import { backgroundSelfHostVaults, selfHostError, selfHostSummary, type SelfHostStatus } from "@/lib/selfhost";
import {
  pickVaultSync,
  settingsToStore,
  vaultSyncFrom,
  withVaultSync,
  type VaultSyncSettings,
} from "@/lib/vault-sync-settings";
import { vaultRelative } from "@/lib/vault-links";
import { nameFromFolder } from "@/lib/vault-setup";
import { setLanguage } from "@/lib/i18n";
import { pickVaultTheme, vaultThemeFrom, withVaultTheme, type VaultThemeSettings } from "@/lib/vault-theme-settings";
import { pickVaultUniqueNotes, vaultUniqueNotesFrom, type VaultUniqueNotes } from "@/lib/vault-unique-notes";
import { takeSpoilerClicks } from "@/lib/spoiler-clicks";
import { extraMarks } from "@/lib/extra-marks";
import { toolbarOnTop } from "@/lib/toolbar-place";
import { setSelectionLinkDialog } from "@/components/markdown/selection-toolbar";
import { addConflicts, conflictsFor, dismissConflicts, removeConflictCopy, splitPath, type SyncConflict } from "@/lib/sync-conflicts";
import SyncConflictNotice from "@/components/SyncConflictNotice";
import {
  toggleUnderline,
  wrapSelection,
  insertHorizontalRule as editorInsertHR,
  insertCodeBlock as editorInsertCodeBlock,
  insertBlockquote as editorInsertBlockquote,
  insertTaskList as editorInsertTaskList,
  insertTable as editorInsertTable,
} from "@/lib/editor-commands";
import {
  EMPTY_BOOKMARKS,
  hasBookmark,
  parseBookmarks,
  removeBookmarkPaths,
  renameBookmarkPaths,
  serializeBookmarks,
  toggleBookmarkItem,
  type Bookmark,
  type BookmarkKind,
  type BookmarkStore,
} from "@/lib/bookmarks";
import { getRandomNote } from "@/lib/random-note";
import { exportToPDF } from "@/lib/pdf-export";
import { noteAutosaved, saveSnapshot, snapshotBeforeAutosave, snapshotBeforeRestore } from "@/lib/file-recovery";
import { PluginHost, type PluginInstance, type PluginCommand, type StatusBarItem, type SidebarPanel, type SettingsTab } from "@/lib/plugin-api";
import PluginSidebarPanel, { PluginPanelIcon } from "@/components/PluginSidebarPanel";
import { applyThemeById } from "@/lib/theme-utils";
import { followSystemScheme, onSystemSchemeChange, systemScheme, themeToShow } from "@/lib/system-theme";
import { loadSnippets, refreshSnippets, type CSSSnippet } from "@/lib/css-snippets";
import { useFontsOf, useNoteFont } from "@/lib/use-fonts";
import { readVaultFonts } from "@/lib/vault-fonts";
import { hashContent } from "@/lib/knowledge/knowledge-service";
import { sameText, withLineEndingsOf } from "@/lib/line-endings";
import { relativePathFromVault } from "@/lib/knowledge/path-safety";
import type { KnowledgeSourcePreset } from "@/components/KnowledgeIngest";
import type { MindmapHandle } from "@/components/MindmapView";
import type { EditorView } from "@codemirror/view";
import { guardMiddleClickPaste } from "@/lib/middle-click-paste";
import { copySelection, deleteSelection, pasteText, selectWholeNote, writeClipboard } from "@/lib/editor-clipboard";
import { readingSelection, type ReadingSelection } from "@/lib/reading-selection";
import { dailyNoteFolder, dailyNoteText, dailyTemplateName } from "@/lib/daily-note";
import { DEFAULT_ZOOM, showZoom, stepZoom, zoomKeyDirection } from "@/lib/interface-zoom";
import { fontSizeKeyDirection, showFontSize, stepFontSize } from "@/lib/font-size";

/** Where the app keeps whether the bookmarks pane was opened or closed by hand. */
const BOOKMARKS_PANE_KEY = "noteriv-bookmarks-pane";
/** Where the app keeps whether the open note's properties are shown in a side panel (issue 66). */
const NOTE_PROPERTIES_PANE_KEY = "noteriv-note-properties-pane";
/** Where the app keeps whether the calendar is shown beside the notes (issue 65). */
const CALENDAR_PANE_KEY = "noteriv-calendar-pane";

const Editor = dynamic(() => import("@/components/Editor"), { ssr: false });
const ImageDialog = dynamic(() => import("@/components/ImageDialog"), { ssr: false });
// The pop-out holds an editor, which cannot be loaded where there is no page to draw on.
const PopoutNote = dynamic(() => import("@/components/PopoutNote"), { ssr: false });
const WebViewer = dynamic(() => import("@/components/WebViewer"), { ssr: false });
const MindmapView = dynamic(() => import("@/components/MindmapView"), { ssr: false });
const SourceEditor = dynamic(() => import("@/components/SourceEditor"), { ssr: false });
const HtmlView = dynamic(() => import("@/components/HtmlView"), { ssr: false });
const ReadOnlyView = dynamic(() => import("@/components/ReadOnlyView"), { ssr: false });
const GraphView = dynamic(() => import("@/components/GraphView"), { ssr: false });
const Canvas = dynamic(() => import("@/components/Canvas"), { ssr: false });
const HoverPreview = dynamic(() => import("@/components/HoverPreview"), { ssr: false });
const PinnedNotes = dynamic(() => import("@/components/PinnedNotes"), { ssr: false });
const ImageViewer = dynamic(() => import("@/components/ImageViewer"), { ssr: false });
const MediaViewer = dynamic(() => import("@/components/MediaViewer"), { ssr: false });
const ModelViewer = dynamic(() => import("@/components/ModelViewer"), { ssr: false });
const SlidePresentation = dynamic(() => import("@/components/SlidePresentation"), { ssr: false });
const BoardView = dynamic(() => import("@/components/BoardView"), { ssr: false });
const DrawingEditor = dynamic(() => import("@/components/DrawingEditor"), { ssr: false });
const PDFViewer = dynamic(() => import("@/components/PDFViewer"), { ssr: false });
const VaultInsights = dynamic(() => import("@/components/VaultInsights"), { ssr: false });
const KnowledgeIngest = dynamic(() => import("@/components/KnowledgeIngest"), { ssr: false });

type ViewMode = "live" | "source" | "view" | "split" | "mindmap";
type HtmlMode = Exclude<ViewMode, "live" | "split" | "mindmap">;
const VIEW_MODE_NAMES: Record<ViewMode, string> = { live: "Live", view: "Preview", source: "Source", split: "Split", mindmap: "Mindmap" };
type AppState = "loading" | "setup" | "app";

interface TabState {
  filePath: string;
  content: string;
  savedContent: string;
  // Non-markdown tabs render a dedicated view instead of the text editor.
  // Absent = a normal markdown note.
  kind?: TabKind;
  externalConflict?: boolean;
}

function pathIdentity(filePath: string, platform: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  return platform === "win32" ? normalized.toLocaleLowerCase() : normalized;
}

/**
 * The text to write for a tab: `content` with the line endings its file has.
 * The editor holds every note with "\n", so a note that came with "\r\n"
 * is given those back, and only the lines that were edited change on disk.
 */
function textForDisk(tab: TabState, content: string): string {
  return withLineEndingsOf(content, tab.savedContent);
}

/** Whether a file is in the vault that is open. One opened by itself is not (issue 130). */
function inVault(vault: { path: string } | null, filePath: string): boolean {
  return vault !== null && vaultRelative(vault.path, filePath) !== null;
}

/**
 * The text a save writes for a tab, with the property `stamp` names set to
 * `when`; `stamp` is null while "Fill in created and updated" is off
 * (issues 69 and 162, see `dateStampOf`). Only a note
 * with changes gets it, so saving a note that has none changes nothing,
 * and only a Markdown note of the vault: not a board, not another kind of
 * file that opens as text, and not a file from outside the vault.
 */
function stampedForSave(tab: TabState, content: string, stamp: ModifiedProperty | null, when: Date, vault: { path: string } | null): string {
  if (!stamp || tab.kind || !inVault(vault, tab.filePath) || !takesDateProperties(tab.filePath) || isBoardContent(content)) return content;
  if (sameText(content, tab.savedContent)) return content;
  return withModifiedProperty(content, when, stamp);
}

/** A new note's text, with `created` and the property `stamp` names when "Fill in created and updated" is on. */
function newNoteText(filePath: string, text: string, stamp: ModifiedProperty | null): string {
  return stamp && takesDateProperties(filePath) && !isBoardContent(text) ? withCreatedProperties(text, new Date(), stamp) : text;
}

/** The plugins of the open vault. There is one main window, and pop-out windows have none. */
const plugins = new PluginHost();

/**
 * Write a tab's text, unless its file is no longer what the tab was loaded
 * from. `written` is what went to disk, which is what the tab is saved as.
 */
async function writeTabGuarded(tab: TabState, content: string) {
  const written = textForDisk(tab, content);
  const baseHash = await hashContent(tab.savedContent);
  const result = await window.electronAPI.writeFileGuarded(tab.filePath, written, baseHash);
  if (result.status === "written") plugins.fileEvent("file-save", tab.filePath);
  return { ...result, written };
}

/** Puts aside what autosave is about to write over, as a save does. A note is not left unsaved because that failed. */
async function keepBeforeAutosave(vault: { path: string } | null, tab: TabState): Promise<void> {
  if (!vault || !inVault(vault, tab.filePath)) return;
  try {
    await snapshotBeforeAutosave(vault.path, tab.filePath, tab.savedContent);
  } catch {}
}

/** Write a note's text over whatever its file holds: asked for by name, or after the user said so. */
async function writeNote(filePath: string, written: string): Promise<boolean> {
  const done = await window.electronAPI.writeFile(filePath, written);
  if (done) plugins.fileEvent("file-save", filePath);
  return done;
}

/**
 * True when a tab holds something its file does not. Line endings do not
 * count: `savedContent` is the file as it is on disk and `content` is the
 * editor's text, which has "\n" for every line break.
 */
/** How `openFile` opens a note. */
interface OpenHow {
  /** In a tab of its own, whatever "Open notes in" says: a middle click, the tab bar's + button. */
  newTab?: boolean;
  /** The note was just made, so it opens for editing (issue 100). */
  newNote?: boolean;
  /** In place of the open tab, whatever "Open notes in" says (issue 105). */
  currentTab?: boolean;
  /** For a new tab: its place in the strip, as a closed tab coming back has (issue 107). */
  at?: number;
}

/** Where a note about to open goes; `settled` is the tab whose changes were dealt with for it. */
type TabPlacement = { how: "add"; at?: number } | { how: "cancel" } | { how: "replace"; settled: string };

function isTabDirty(tab: TabState): boolean {
  return !sameText(tab.content, tab.savedContent);
}

function tabFileName(tab: TabState): string {
  return tab.filePath.split(/[\\/]/).pop() || tab.filePath;
}

// Before saving over a note that changed on disk. Asked in the app's own
// dialog: Tauri's dialog plugin makes window.confirm return a promise, which
// an if-test takes as yes before the user has answered.
function confirmOverwrite(tab: TabState): Promise<boolean> {
  return confirmDialog({
    title: `Overwrite "${tabFileName(tab)}"?`,
    message: "This note changed on disk after it was opened. Saving replaces the version on disk with yours.",
    confirmLabel: "Overwrite",
    danger: true,
  });
}

// Closing a tab drops its unsaved edits, so ask first (issue 67): save them,
// drop them ("confirm") or keep the tabs open.
function askAboutUnsaved(dirty: TabState[]): Promise<DialogChoice> {
  return choiceDialog(dirty.length === 1
    ? {
        title: `Save "${tabFileName(dirty[0])}" before closing?`,
        message: "If you close it without saving, your changes will be lost.",
        confirmLabel: "Discard Changes",
        extraLabel: "Save",
        danger: true,
      }
    : {
        title: `Save ${dirty.length} notes before closing?`,
        message: `If you close them without saving, the changes in ${dirty.map(tabFileName).join(", ")} will be lost.`,
        confirmLabel: "Discard Changes",
        extraLabel: "Save All",
        danger: true,
      });
}

const neverChanges = () => () => {};

/**
 * What each open note's `favorite` property said when its text was last
 * read, by path, so a note is parsed again only when its text changes
 * ("Keep note bookmarks in the notes", issue 92).
 */
const tabFavoriteCache = new Map<string, { content: string; favorite: boolean | undefined }>();
/** The same for each open note's icon and colour. */
const tabLookCache = new Map<string, { content: string; icon: string | null; color: string | null }>();

/**
 * The page is the whole app in the main window, and one note in a pop-out
 * window. Which it is cannot be known until the page is running, so nothing
 * is drawn before then.
 */
export default function Page() {
  const popout = useSyncExternalStore<string | null | undefined>(
    neverChanges,
    () => window.__NOTERIV_POPOUT__?.path ?? null,
    () => undefined
  );

  // Where the page is handed files dragged in from outside (Windows), one
  // let go where nothing takes it would be opened in place of the app.
  useEffect(() => {
    let stop = () => {};
    let gone = false;
    window.electronAPI?.getPlatform?.().then((platform) => {
      if (!gone && pageTakesOutsideDrops(platform)) stop = refuseStrayDrops();
    }).catch(() => {});
    return () => {
      gone = true;
      stop();
    };
  }, []);

  // A covered spoiler takes the click on it, in every kind of window (issue 158).
  useEffect(() => takeSpoilerClicks(window), []);

  if (popout === undefined) return null;
  return popout ? <PopoutNote initialPath={popout} /> : <Home />;
}

function Home() {
  const [appState, setAppState] = useState<AppState>("loading");
  const [showSetupWizard, setShowSetupWizard] = useState(false);

  // Vault
  const [vaultList, setVaults] = useState<Vault[]>([]);
  const [activeVault, setActiveVault] = useState<Vault | null>(null);
  // The open vault is read again as it opens, and may have another icon then.
  const vaults = useMemo(
    () => vaultList.map((vault) => (vault.id === activeVault?.id ? activeVault : vault)),
    [vaultList, activeVault]
  );

  // Tabs
  const [tabs, setTabs] = useState<TabState[]>([]);
  const tabsRef = useRef<TabState[]>([]);
  const [activeTab, setActiveTab] = useState<string | null>(null);

  useEffect(() => {
    tabsRef.current = tabs;
  }, [tabs]);

  // Split editor
  const [splitTab, setSplitTab] = useState<string | null>(null);
  const [splitRatio, setSplitRatio] = useState(0.5);
  const splitPaneRef = useRef<HTMLDivElement | null>(null);

  // UI
  const [viewMode, setViewMode] = useState<ViewMode>("live");
  const [fileViewModes, setFileViewModes] = useState<Record<string, ViewMode>>({});
  // How HTML files are shown (issue 119). Kept apart from the notes' mode:
  // they have no Live, and reading one is no reason to stop editing notes.
  const [htmlMode, setHtmlMode] = useState<HtmlMode>("view");
  const [editorContextMenu, setEditorContextMenu] = useState<{
    x: number;
    y: number;
    hasSelection: boolean;
    noteSource: KnowledgeSourcePreset | null;
    selectionSource: KnowledgeSourcePreset | null;
    /** The editor right-clicked in, for Cut, Copy, Paste, Delete and Select All. */
    view: EditorView | null;
    /** The reading view right-clicked in (View mode), for Copy and Select All. */
    readView: EditorView | null;
    /** What was highlighted in it at the click: the menu takes the focus, and with it the highlight. */
    readSelection: ReadingSelection | null;
  } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(250);
  const [sidebarRefresh, setSidebarRefresh] = useState(0);
  const [expandedFolders, setExpandedFolders] = useState<string[]>([]);
  const [fileOrder, setFileOrder] = useState<Record<string, string[]>>({});
  const [platform, setPlatform] = useState("linux");

  // Zen mode
  const [zenMode, setZenMode] = useState(false);

  // Modals / overlays
  const [showSettings, setShowSettings] = useState(false);
  const [showQuickOpen, setShowQuickOpen] = useState(false);
  /** What Quick Open starts with: the name typed after Vim's `:e`. */
  const [quickOpenQuery, setQuickOpenQuery] = useState("");
  /** The files last opened, while their list is shown. */
  const [recentNotes, setRecentNotes] = useState<string[] | null>(null);
  const [showVaultSearch, setShowVaultSearch] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [showOutline, setShowOutline] = useState(false);
  // Where in the note on the left the reader is, for the outline to follow.
  const [linePosition] = useState(createLinePosition);
  // The two halves of the Split view scroll together.
  const [scrollLink] = useState(createScrollLink);
  // Where the reader was in each open tab. The pane at the side can show the
  // same note at another place, and so can the finished half of the Split view.
  const [readingPlaces] = useState(() => ({ main: createReadingPlaces(), side: createReadingPlaces(), preview: createReadingPlaces() }));
  const [showFootnotes, setShowFootnotes] = useState(false);
  // A file the file list should scroll to.
  const [revealFile, setRevealFile] = useState<{ path: string; tick: number } | null>(null);
  const [showGraphView, setShowGraphView] = useState(false);
  // A page a link asked a PDF to open at.
  const [pdfPageRequest, setPdfPageRequest] = useState<{ filePath: string; page: number; tick: number } | null>(null);
  // Whether the graph opens on the current note's neighbourhood.
  const [graphStartsLocal, setGraphStartsLocal] = useState(false);
  const [showBacklinks, setShowBacklinks] = useState(false);
  const [showTagPane, setShowTagPane] = useState(false);
  // The tag a click in a note asks the tag pane to show. The tick lets the same tag be asked for again.
  const [tagToShow, setTagToShow] = useState<{ tag: string; tick: number } | null>(null);
  // The bookmarks pane, once it is opened or closed by hand. Until then (null) it shows itself when there are bookmarks.
  const [bookmarksPane, setBookmarksPane] = useState<boolean | null>(null);
  // Opening or closing it by hand is remembered, so a pane that was closed stays closed at the next start.
  const showBookmarksPane = useCallback((shown: boolean) => {
    setBookmarksPane(shown);
    try {
      localStorage.setItem(BOOKMARKS_PANE_KEY, shown ? "open" : "closed");
    } catch {}
  }, []);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const [showNoteComposer, setShowNoteComposer] = useState(false);
  const [showFileRecovery, setShowFileRecovery] = useState(false);
  const [showAudioRecorder, setShowAudioRecorder] = useState(false);
  const [showAttachments, setShowAttachments] = useState(false);
  const [showSlidePresentation, setShowSlidePresentation] = useState(false);
  const [bookmarks, setBookmarks] = useState<BookmarkStore>(EMPTY_BOOKMARKS);
  // The vault whose bookmarks are loaded: nothing is written back before then.
  const bookmarksLoadedFor = useRef<string | null>(null);
  // The bookmarks file as it is on disk (null when there is none yet).
  const bookmarksOnDisk = useRef<string | null>(null);
  // A search to open the search panel with, from a bookmarked search.
  const [vaultSearchQuery, setVaultSearchQuery] = useState("");
  const [propertiesCollapsed, setPropertiesCollapsed] = useState(false);
  // The types the vault has given its properties, from .noteriv/types.json.
  const [propertyTypes, setPropertyTypes] = useState<Record<string, PropertyType>>({});
  const propertyTypesLoadedFor = useRef<string | null>(null);
  // The Add Property command was run and no properties editor has opened its
  // field for it yet; the note it was last run on shows the editor even when empty.
  const [addPropertyIn, setAddPropertyIn] = useState<string | null>(null);
  const addPropertyStarted = useCallback(() => setAddPropertyIn(null), []);
  const [addPropertyFor, setAddPropertyFor] = useState<string | null>(null);
  const [showAllProperties, setShowAllProperties] = useState(false);
  // The open note's properties in a side panel instead of above the note (issue 66). Remembered between starts.
  const [showNoteProperties, setShowNoteProperties] = useState(false);
  const showNotePropertiesPane = useCallback((shown: boolean) => {
    setShowNoteProperties(shown);
    try {
      localStorage.setItem(NOTE_PROPERTIES_PANE_KEY, shown ? "open" : "closed");
    } catch {}
  }, []);
  // Saved layouts ("workspaces") of the vault, from .noteriv/workspaces.json.
  const [layoutStore, setLayoutStore] = useState<LayoutStore>(EMPTY_LAYOUTS);
  const layoutsLoadedFor = useRef<string | null>(null);
  const [showWorkspaces, setShowWorkspaces] = useState(false);
  const [showImport, setShowImport] = useState(false);
  // Counts up when the vault's own settings files may have changed on disk, so they are read again.
  const [vaultFilesTick, setVaultFilesTick] = useState(0);

  // Ecosystem
  const [showPluginManager, setShowPluginManager] = useState(false);
  const [showCSSSnippets, setShowCSSSnippets] = useState(false);

  // New features
  // The calendar beside the notes (issue 65). Remembered between starts.
  const [showCalendar, setShowCalendar] = useState(false);
  const showCalendarPane = useCallback((shown: boolean) => {
    setShowCalendar(shown);
    try {
      localStorage.setItem(CALENDAR_PANE_KEY, shown ? "open" : "closed");
    } catch {}
  }, []);
  // The AI chat beside the notes (issue 132).
  const [showAiChat, setShowAiChat] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general");
  const [focusMode, setFocusMode] = useState(false);
  const [showFlashcards, setShowFlashcards] = useState(false);
  const [showCollab, setShowCollab] = useState(false);
  const [showPublish, setShowPublish] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [pinnedTabs, setPinnedTabs] = useState<Set<string>>(new Set());
  const [showNoteHistory, setShowNoteHistory] = useState(false);
  const [showVersionHistory, setShowVersionHistory] = useState(false);
  const [showTimeScrubber, setShowTimeScrubber] = useState(false);
  const [showLintPanel, setShowLintPanel] = useState(false);
  const [showVaultInsights, setShowVaultInsights] = useState(false);
  const [showKnowledgeIngest, setShowKnowledgeIngest] = useState(false);
  const [knowledgeSource, setKnowledgeSource] = useState<KnowledgeSourcePreset | null>(null);
  const [recentCommands, setRecentCommands] = useState<HotkeyAction[]>([]);
  const [pluginInstances, setPluginInstances] = useState<PluginInstance[]>([]);
  const [cssSnippets, setCSSSnippets] = useState<CSSSnippet[]>([]);
  // UI registered by plugins, refreshed whenever a plugin adds or removes some
  const [pluginUI, setPluginUI] = useState<{
    commands: PluginCommand[];
    statusBarItems: StatusBarItem[];
    sidebarPanels: SidebarPanel[];
    settingsTabs: SettingsTab[];
  }>({ commands: [], statusBarItems: [], sidebarPanels: [], settingsTabs: [] });
  const [openPluginPanels, setOpenPluginPanels] = useState<string[]>([]);

  // Editor view ref (for formatting commands)
  const editorViewRef = useRef<EditorView | null>(null);
  const splitEditorViewRef = useRef<EditorView | null>(null);
  // The read-only view gets its own ref: formatting commands write through
  // editorViewRef and must never reach it.
  const readViewRef = useRef<EditorView | null>(null);
  const mindmapRef = useRef<MindmapHandle | null>(null);
  const splitReadViewRef = useRef<EditorView | null>(null);

  // A save set the date the note was last changed (issue 69): show it in the note.
  // An editor that has the note open takes it as an edit of that one line,
  // left out of undo, so the cursor stays put and Ctrl+Z still undoes the
  // typing. The date is set on the text as it is now, so what was typed
  // while the save was on its way stays. The editor passes the change on
  // to the tab, as it does with typing.
  const showModifiedStamp = useCallback((filePath: string, when: Date, stamp: ModifiedProperty | null) => {
    if (!stamp) return;
    for (const view of [editorViewRef.current, splitEditorViewRef.current]) {
      if (!view || !view.dom.isConnected || view.state.facet(notePathFacet) !== filePath) continue;
      const current = view.state.doc.toString();
      const change = changeBetween(current, withModifiedProperty(current, when, stamp));
      if (change) {
        view.dispatch({
          changes: change,
          annotations: [Transaction.addToHistory.of(false), propertiesAdded.of(!hasProperties(current))],
        });
      }
      return;
    }
    setTabs((prev) => prev.map((t) => (t.filePath === filePath ? { ...t, content: withModifiedProperty(t.content, when, stamp) } : t)));
  }, []);

  // A wiki link to a heading or block, waiting for its note to be on screen.
  const pendingJumpRef = useRef<{
    filePath: string;
    /** A heading or block to find, or a line number already known. */
    anchor?: WikiAnchor;
    line?: number;
    /** The end of the note's text instead: a new note, see `placeCursorInNewNote`. */
    end?: boolean;
    expires: number;
    appliedTo?: EditorView | MindmapHandle;
  } | null>(null);
  const [jumpTick, setJumpTick] = useState(0);
  // A new note that starts with properties (from "Fill in created and
  // updated", or a template) opens with the cursor at the end of its text.
  // The editor would put it at the very start, and what is typed at once
  // would land above the properties block and break it.
  const placeCursorInNewNote = useCallback((filePath: string, text: string) => {
    if (!hasProperties(text)) return;
    pendingJumpRef.current = { filePath, end: true, expires: Date.now() + 3000 };
    setJumpTick((t) => t + 1);
  }, []);
  const contentRef = useRef<string>("");
  const activeTabRef = useRef<string | null>(null);

  // Sync status
  const [providerLastSync, setLastSyncTime] = useState<Date | null>(null);
  const [providerStatus, setSyncStatus] = useState<"idle" | "syncing" | "error">("idle");
  const [providerError, setSyncError] = useState<string | null>(null);
  const [selfHostRuns, setSelfHostRuns] = useState<Record<string, SelfHostStatus>>({});
  const selfHostInFlight = useRef(new Set<string>());
  // A short message in the status bar, such as how many links a rename updated.
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const statusNoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showStatusNote = useCallback((message: string, duration = 8000) => {
    if (statusNoteTimerRef.current) clearTimeout(statusNoteTimerRef.current);
    setStatusNote(message);
    statusNoteTimerRef.current = setTimeout(() => setStatusNote(null), duration);
  }, []);
  // The dialog that asks for a link's text and address (issue 133), and the
  // place in the note the link goes to.
  const [linkDialog, setLinkDialog] = useState<
    { view: EditorView; notePath: string; line: string; draft: LinkDraft; replaced: string; cursor: number } | null
  >(null);
  const openLinkDialog = useCallback((view: EditorView) => {
    const { from, to } = view.state.selection.main;
    const line = view.state.doc.lineAt(from);
    const draft = linkDraft(line.text, line.from, from, to, view.state.sliceDoc(from, to));
    setLinkDialog({
      view,
      notePath: view.state.facet(notePathFacet),
      line: line.text,
      draft,
      replaced: view.state.sliceDoc(draft.from, draft.to),
      cursor: from,
    });
  }, []);
  useEffect(() => {
    setSelectionLinkDialog(openLinkDialog);
    return () => setSelectionLinkDialog(null);
  }, [openLinkDialog]);
  const closeLinkDialog = useCallback(() => {
    setLinkDialog(null);
    linkDialog?.view.focus();
  }, [linkDialog]);
  const submitLink = useCallback((text: string, address: string) => {
    if (!linkDialog) return;
    const { view, draft, notePath, line, replaced, cursor } = linkDialog;
    const insert = linkFor(draft, text, address, line);
    if (insert === null) return;
    setLinkDialog(null);
    // The note can have changed behind the dialog: a save sets its modified
    // date, a sync brings another version. The cursor moved along with that.
    const moved = view.state.selection.main.from - cursor;
    const from = draft.from + moved;
    const to = draft.to + moved;
    if (!view.dom.isConnected || view.state.facet(notePathFacet) !== notePath || view.state.sliceDoc(from, to) !== replaced) {
      showStatusNote("The note changed in the meantime, so the link was not added.");
      return;
    }
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      userEvent: "input",
      scrollIntoView: true,
    });
    view.focus();
  }, [linkDialog, showStatusNote]);
  // The dialog that adds an image (issue 169), and where in the note it goes.
  const [imageDialog, setImageDialog] = useState<{ view: EditorView; place: ImagePlace } | null>(null);
  const closeImageDialog = useCallback((message?: string) => {
    setImageDialog(null);
    if (message) showStatusNote(message);
    if (imageDialog?.view.dom.isConnected) imageDialog.view.focus();
  }, [imageDialog, showStatusNote]);
  // Bookmark something, or take its bookmark away; see `toggleBookmarkNow`
  // below, which knows what the notes say about theirs (issue 92).
  const toggleBookmarkRef = useRef<(kind: BookmarkKind, target: string) => void>(() => {});
  const toggleBookmark = useCallback((kind: BookmarkKind, target: string) => toggleBookmarkRef.current(kind, target), []);
  // Notes that sync kept two versions of, until the notice is dismissed.
  const [syncConflicts, setSyncConflicts] = useState<SyncConflict[]>([]);
  const [gitChanges, setGitChanges] = useState(0);
  const syncInFlightRef = useRef(false);

  // Hotkeys
  const [hotkeys, setHotkeys] = useState<HotkeyBinding[]>(DEFAULT_HOTKEYS.map((d) => ({ ...d })));

  // App settings, as the settings file has them. Where a vault syncs to is
  // kept for each vault, so `settings`, which is what everything reads, has
  // the open vault's sync settings in it, and "no sync" until those are read.
  // See `vault-sync-settings.ts`.
  const [appSettings, setSettings] = useState<AppSettings>({ ...DEFAULT_SETTINGS });
  useEffect(() => {
    if (appSettings.language !== "system") return;
    const followSystem = () => setLanguage("system");
    window.addEventListener("languagechange", followSystem);
    return () => window.removeEventListener("languagechange", followSystem);
  }, [appSettings.language]);
  // The open vault's own theme (issue 94) and unique note settings (issue 160)
  // are read with them, at the same time.
  const [vaultSync, setVaultSync] = useState<{
    vaultId: string;
    sync: VaultSyncSettings;
    theme: VaultThemeSettings;
    unique: VaultUniqueNotes;
  } | null>(null);
  const activeVaultId = activeVault?.id ?? null;
  // The vault whose sync settings are the ones in `settings`, when there is one.
  const syncVaultId = vaultSync && vaultSync.vaultId === activeVaultId ? activeVaultId : null;
  const settings = useMemo(() => {
    const own = vaultSync && vaultSync.vaultId === activeVaultId ? vaultSync : null;
    return { ...withVaultTheme(withVaultSync(appSettings, own?.sync ?? null), own?.theme ?? null), ...own?.unique };
  }, [appSettings, vaultSync, activeVaultId]);
  // The property a save dates (issues 69 and 162), or null while that is off.
  const dateStamp = dateStampOf(settings);
  const usingSelfHost = settings.extraSyncProvider === "selfhost";
  const selfHostStatus = activeVaultId ? selfHostRuns[activeVaultId] : undefined;
  const lastSyncTime = usingSelfHost ? selfHostStatus?.lastSync : providerLastSync;
  const syncStatus = usingSelfHost ? (selfHostStatus?.busy ? "syncing" : selfHostStatus?.error ? "error" : "idle") : providerStatus;
  const syncError = usingSelfHost ? selfHostStatus?.error : providerError;

  // Timers
  const autoSaveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const workspaceSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The vault whose workspace file has been read. Until then the window still
  // shows the vault before, so nothing is written to the new vault's file.
  const workspaceLoadedFor = useRef<string | null>(null);
  const settingsRef = useRef(settings);
  const syncVaultIdRef = useRef(syncVaultId);
  const sidebarCollapsedRef = useRef(sidebarCollapsed);
  const manualSidebarCollapsedRef = useRef(sidebarCollapsed);
  const responsiveSidebarRef = useRef(false);
  const fontSizeSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const favoritesVault = activeVault?.path ?? null;
  // "Keep note bookmarks in the notes" (issue 92): what each note's
  // `favorite` property says, read from every note, and from the open notes'
  // text as it is being edited. Nothing is read while the option is off.
  const [favoritesTick, setFavoritesTick] = useState(0);
  const [indexFavorites, setIndexFavorites] = useState<{ vaultPath: string; notes: NoteFavorites } | null>(null);
  useEffect(() => {
    if (!settings.bookmarksInNotes || !favoritesVault) return;
    let current = true;
    loadVaultIndex(favoritesVault, { fresh: true })
      .then((notes) => {
        if (!current) return;
        const found: NoteFavorites = new Map();
        for (const note of notes) {
          if (!canHoldFavorite(note.filePath)) continue;
          const favorite = favoriteValue(note.properties[FAVORITE_PROPERTY]);
          if (favorite !== undefined) found.set(favoriteKey(note.filePath), { path: note.filePath, favorite });
        }
        setIndexFavorites({ vaultPath: favoritesVault, notes: found });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [settings.bookmarksInNotes, favoritesVault, sidebarRefresh, vaultFilesTick, favoritesTick]);
  const noteFavorites = useMemo((): NoteFavorites | null => {
    if (!settings.bookmarksInNotes) return null;
    const found: NoteFavorites = new Map(indexFavorites && indexFavorites.vaultPath === favoritesVault ? indexFavorites.notes : []);
    const cache = tabFavoriteCache;
    for (const tab of tabs) {
      if (tab.kind || !canHoldFavorite(tab.filePath)) continue;
      let known = cache.get(tab.filePath);
      if (!known || known.content !== tab.content) {
        known = { content: tab.content, favorite: favoriteValue(readProperties(tab.content).find((p) => p.key === FAVORITE_PROPERTY)?.value) };
        cache.set(tab.filePath, known);
      }
      const key = favoriteKey(tab.filePath);
      if (known.favorite === undefined) found.delete(key);
      else found.set(key, { path: tab.filePath, favorite: known.favorite });
    }
    return found;
  }, [settings.bookmarksInNotes, indexFavorites, favoritesVault, tabs]);
  // "Show note icons" (issue 111) and "Show note colors" (issue 116): each
  // note's `icon` and `color` property, read from every note, and from the
  // open notes' text as it is edited. Nothing is read while both are off.
  const readsNoteLooks = settings.noteIcons || settings.noteColors;
  const [indexLooks, setIndexLooks] = useState<{ vaultPath: string; icons: Map<string, string>; colors: Map<string, string> } | null>(null);
  useEffect(() => {
    if (!readsNoteLooks || !favoritesVault) return;
    let current = true;
    loadVaultIndex(favoritesVault, { fresh: true })
      .then((notes) => {
        if (current) setIndexLooks({ vaultPath: favoritesVault, icons: noteIconMap(notes), colors: noteColorMap(notes) });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [readsNoteLooks, favoritesVault, sidebarRefresh, vaultFilesTick]);
  const { noteIcons, noteColors } = useMemo((): { noteIcons: Map<string, string> | null; noteColors: Map<string, string> | null } => {
    if (!readsNoteLooks) return { noteIcons: null, noteColors: null };
    const index = indexLooks && indexLooks.vaultPath === favoritesVault ? indexLooks : null;
    const icons = new Map(index?.icons);
    const colors = new Map(index?.colors);
    for (const tab of tabs) {
      if (tab.kind || !/\.(md|markdown)$/i.test(tab.filePath)) continue;
      let known = tabLookCache.get(tab.filePath);
      if (!known || known.content !== tab.content) {
        const properties = readProperties(tab.content);
        known = {
          content: tab.content,
          icon: noteIcon(properties.find((p) => p.key === ICON_PROPERTY)?.value),
          color: noteColorIn(tab.content, properties),
        };
        tabLookCache.set(tab.filePath, known);
      }
      const key = titleKey(tab.filePath);
      if (known.icon) icons.set(key, known.icon);
      else icons.delete(key);
      if (known.color) colors.set(key, known.color);
      else colors.delete(key);
    }
    return { noteIcons: settings.noteIcons ? icons : null, noteColors: settings.noteColors ? colors : null };
  }, [readsNoteLooks, settings.noteIcons, settings.noteColors, indexLooks, favoritesVault, tabs]);
  // What the Bookmarks pane shows, and what "is it bookmarked" is asked of.
  // Only `bookmarks`, the vault's list, is ever written to its file.
  const shownBookmarks = useMemo(
    () => (noteFavorites ? bookmarksWithFavorites(bookmarks, noteFavorites) : bookmarks),
    [bookmarks, noteFavorites]
  );
  const showBookmarks = bookmarksPane ?? (shownBookmarks.items.length > 0 || shownBookmarks.groups.length > 0);
  // The editor's way of changing the open note's text, set once it is made below.
  const applyTextEditRef = useRef<(next: string) => void>(() => {});

  useEffect(() => {
    syncVaultIdRef.current = syncVaultId;
  }, [syncVaultId]);

  // Read the open vault's sync settings. A vault that was just switched to
  // does not sync until its own are in hand: the last vault's are not used.
  useEffect(() => {
    if (!activeVaultId || !window.electronAPI) return;
    let cancelled = false;
    window.electronAPI
      .loadSettings()
      .then((stored) => {
        if (!cancelled) {
          setVaultSync({
            vaultId: activeVaultId,
            sync: vaultSyncFrom(stored, activeVaultId),
            theme: vaultThemeFrom(stored, activeVaultId),
            unique: vaultUniqueNotesFrom(stored, activeVaultId),
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeVaultId]);

  useEffect(() => {
    sidebarCollapsedRef.current = sidebarCollapsed;
  }, [sidebarCollapsed]);

  useEffect(() => () => {
    if (fontSizeSaveRef.current) clearTimeout(fontSizeSaveRef.current);
  }, []);

  // Current tab helpers
  const currentTab = tabs.find((t) => t.filePath === activeTab) || null;
  // Dedicated views are driven by the active tab's kind, so they live in the
  // tab strip and own the title bar / export the same way notes do.
  const drawingFile = currentTab?.kind === "drawing" ? currentTab.filePath : null;
  const pdfFile = currentTab?.kind === "pdf" ? currentTab.filePath : null;
  const content = currentTab?.content || "";
  const htmlTab = !!currentTab && !currentTab.kind && isHtmlFile(currentTab.filePath);
  // The mode the tab in front is shown in, and the way to change it.
  const boardTab = !!currentTab && !currentTab.kind && !htmlTab && (isBoardFile(currentTab.filePath) || isBoardContent(content));
  // A board is not split, and is no map: it is edited as a board, or as its source.
  const shownMode: ViewMode = htmlTab ? htmlMode : boardTab && (viewMode === "split" || viewMode === "mindmap") ? "live" : viewMode;
  const changeShownMode = useCallback((mode: ViewMode) => {
    if (htmlTab) {
      if (mode === "source" || mode === "view") setHtmlMode(mode);
      return;
    }
    setViewMode(mode);
    // A place just gone to in the text is not one to go to in the map as well.
    if (mode === "mindmap") pendingJumpRef.current = null;
    // The right half is for one thing at a time, and this note was asked for last.
    if (mode === "split") {
      splitEditorViewRef.current = null;
      setSplitTab(null);
    }
  }, [htmlTab]);
  const isDirty = currentTab ? isTabDirty(currentTab) : false;

  useEffect(() => {
    const title = activeTab ? `${activeTab} - Noteriv` : activeVault ? `${activeVault.path} - Noteriv` : "Noteriv";
    document.title = title;
    window.electronAPI?.windowSetTitle(title);
  }, [activeTab, activeVault]);

  const handleToggleSidebar = useCallback(() => {
    responsiveSidebarRef.current = false;
    const collapsed = !sidebarCollapsedRef.current;
    manualSidebarCollapsedRef.current = collapsed;
    sidebarCollapsedRef.current = collapsed;
    setSidebarCollapsed(collapsed);
  }, []);

  useEffect(() => {
    if (appState !== "app") return;

    const updateResponsiveSidebar = () => {
      if (!settings.autoCollapseSidebar) {
        if (responsiveSidebarRef.current) {
          responsiveSidebarRef.current = false;
          sidebarCollapsedRef.current = manualSidebarCollapsedRef.current;
          setSidebarCollapsed(manualSidebarCollapsedRef.current);
        }
        return;
      }

      if (window.innerWidth < settings.sidebarCollapseWidth) {
        if (!sidebarCollapsedRef.current) {
          responsiveSidebarRef.current = true;
          sidebarCollapsedRef.current = true;
          setSidebarCollapsed(true);
        }
      } else if (responsiveSidebarRef.current) {
        responsiveSidebarRef.current = false;
        sidebarCollapsedRef.current = manualSidebarCollapsedRef.current;
        setSidebarCollapsed(manualSidebarCollapsedRef.current);
      }
    };

    updateResponsiveSidebar();
    window.addEventListener("resize", updateResponsiveSidebar);
    return () => window.removeEventListener("resize", updateResponsiveSidebar);
  }, [appState, settings.autoCollapseSidebar, settings.sidebarCollapseWidth]);

  // Apply per-file view mode when switching tabs
  useEffect(() => {
    const mode = activeTab ? fileViewModes[activeTab] : undefined;
    if (!activeTab || !mode) return;
    if (!isHtmlFile(activeTab)) setViewMode(mode);
    else if (mode === "source" || mode === "view") setHtmlMode(mode);
  }, [activeTab]);

  // Split tab helpers
  // The split pane holds text. A drawing, a PDF and the like have views of
  // their own and no text in their tab: up to 4.4.0 one put there showed as an
  // empty note.
  const splitTabState = splitTab ? tabs.find((t) => t.filePath === splitTab && !t.kind) || null : null;
  const splitContent = splitTabState?.content || "";
  // The Split view (issue 171): the finished note beside its text. Another
  // note that is open to the side keeps its place there. It is shown finished
  // too, so that the left half is the text and the right one is not.
  const previewShown = shownMode === "split" && !!currentTab && !currentTab.kind && (!splitTabState || splitTabState === currentTab);
  const sideTabState = previewShown ? null : splitTabState;
  // The font each half is in, when its note names one (issue 191).
  const mainFont = useNoteFont(content);
  const sideFont = useNoteFont(previewShown ? content : splitContent);
  // Beside a map there is text to write in: the same note's, or another one's.
  const sideMode: ViewMode = viewMode === "split" ? "view" : viewMode === "mindmap" ? "live" : viewMode;

  // A map has no editor. The one that was there before is gone, and takes
  // what it is told without passing it on to anyone.
  useEffect(() => {
    if (shownMode !== "mindmap") return;
    editorViewRef.current = null;
    readViewRef.current = null;
  }, [shownMode]);

  useEffect(() => {
    contentRef.current = content;
    activeTabRef.current = activeTab;
  });

  // What the plugins hear about the open note. Another note in front is not
  // a change of its text. After the effect above, so that they read the new one.
  const toldPluginsRef = useRef<{ tab: string | null; content: string }>({ tab: null, content: "" });
  useEffect(() => {
    const before = toldPluginsRef.current;
    toldPluginsRef.current = { tab: activeTab, content };
    if (before.tab !== activeTab) plugins.fileEvent("file-open", activeTab);
    else if (before.content !== content) plugins.manager?.emit("editor-change");
  }, [activeTab, content]);

  // The web page reader: the address it shows ("" while it waits for one)
  // and the tab it was opened over. It shows only while that tab is in
  // front, so choosing another tab puts the notes back.
  const [webReader, setWebReader] = useState<{ url: string; tab: string | null } | null>(null);
  const webReaderUrl = webReader && webReader.tab === activeTab ? webReader.url : null;
  const setWebReaderUrl = useCallback((url: string | null) => {
    setWebReader(url === null ? null : { url, tab: activeTabRef.current });
  }, []);
  const openLinksInReaderRef = useRef(false);

  const tabInfos = tabs.map((t) => ({
    filePath: t.filePath,
    name: (t.filePath.split("/").pop()?.split("\\").pop() || "Untitled").replace(/\.(md|markdown)$/i, ""),
    isDirty: isTabDirty(t),
    icon: noteIcons?.get(titleKey(t.filePath)) ?? null,
    color: noteColors?.get(titleKey(t.filePath)) ?? null,
  }));

  // ============================================================
  // Workspace persistence
  // ============================================================

  /** Open the file a link in an HTML page names, if the vault has it. */
  const openPageLink = async (filePath: string) => {
    if (!activeVault || !window.electronAPI) return;
    const inVault = toVaultRelative(filePath, activeVault.path);
    const files = await window.electronAPI.listVaultFiles(activeVault.path);
    if (inVault && files.includes(inVault)) await openFile(filePath);
    else showStatusNote(`This vault has no file ${inVault ?? filePath}.`);
  };

  /** An HTML file, as a page or as its source (issue 119). */
  const renderHtml = (tab: TabState, places: ReadingPlaces, onChange: (value: string) => void, onViewReady: (view: EditorView) => void) =>
    htmlMode === "view" ? (
      <HtmlView
        content={tab.content}
        filePath={tab.filePath}
        vaultPath={activeVault?.path ?? ""}
        matchTheme={settings.htmlMatchTheme}
        onOpenFile={(filePath) => { void openPageLink(filePath); }}
        onOpenWeb={(url) => {
          if (openLinksInReaderRef.current && /^https?:/i.test(url)) setWebReaderUrl(url);
          else void window.electronAPI?.openExternal(url);
        }}
      />
    ) : (
      <SourceEditor key="html" language="html" content={tab.content} onChange={onChange} onViewReady={onViewReady} vaultPath={activeVault?.path} notePath={tab.filePath} places={places} />
    );

  /** The side panels that have a button, in the ribbon or in the title bar. */
  const panelToggles: Partial<Record<PanelWithButton, PanelToggle>> & Record<Exclude<PanelWithButton, "ai chat" | PanelAboutFile>, PanelToggle> = {
    // A panel about the open file has nothing to show without one. One that
    // was open comes back with the next file (issue 182).
    ...(currentTab && {
      "version history": { shown: showVersionHistory, onToggle: () => setShowVersionHistory((shown) => !shown) },
      outline: { shown: showOutline, onToggle: () => setShowOutline((shown) => !shown) },
      "note properties": { shown: showNoteProperties, onToggle: () => showNotePropertiesPane(!showNoteProperties) },
    }),
    calendar: { shown: showCalendar, onToggle: () => showCalendarPane(!showCalendar) },
    tags: { shown: showTagPane, onToggle: () => setShowTagPane((shown) => !shown) },
    bookmarks: { shown: showBookmarks, onToggle: () => showBookmarksPane(!showBookmarks) },
    trash: { shown: showTrash, onToggle: () => setShowTrash((shown) => !shown) },
    // Only for those who have chosen a provider. The command is always there.
    ...((settings.aiProvider || showAiChat) && { "ai chat": { shown: showAiChat, onToggle: () => setShowAiChat((shown) => !shown) } }),
  };

  /** The side panels showing now, by name. */
  const panelsShown = useMemo(() => openPanels({
    outline: showOutline,
    backlinks: showBacklinks,
    footnotes: showFootnotes,
    tags: showTagPane,
    bookmarks: showBookmarks,
    properties: showAllProperties,
    lint: showLintPanel,
    "note properties": showNoteProperties,
    calendar: showCalendar,
    "ai chat": showAiChat,
    "version history": showVersionHistory,
    trash: showTrash,
  }), [showTrash, showVersionHistory, showOutline, showBacklinks, showFootnotes, showTagPane, showBookmarks, showAllProperties, showLintPanel, showNoteProperties, showCalendar, showAiChat]);

  /** Show the side panels named and close the others. The bookmarks pane is left to the caller. */
  const applyPanels = useCallback((open: readonly string[]) => {
    setShowOutline(open.includes("outline"));
    setShowBacklinks(open.includes("backlinks"));
    setShowFootnotes(open.includes("footnotes"));
    setShowTagPane(open.includes("tags"));
    setShowAllProperties(open.includes("properties"));
    setShowLintPanel(open.includes("lint"));
    showNotePropertiesPane(open.includes("note properties"));
    showCalendarPane(open.includes("calendar"));
    setShowAiChat(open.includes("ai chat"));
    setShowVersionHistory(open.includes("version history"));
    setShowTrash(open.includes("trash"));
  }, [showNotePropertiesPane, showCalendarPane]);

  const saveWorkspace = useCallback(async () => {
    if (!window.electronAPI || !activeVault) return;
    if (workspaceLoadedFor.current !== activeVault.id) return;
    const state: WorkspaceState = {
      openTabs: tabs.map((t) => t.filePath),
      activeTab,
      expandedFolders,
      sidebarCollapsed: manualSidebarCollapsedRef.current,
      sidebarWidth,
      viewMode,
      fileOrder,
      fileViewModes,
      pinnedTabs: Array.from(pinnedTabs),
      // Each vault keeps its own side panels (issue 70).
      ...panelsToWorkspace(panelsShown, bookmarksPane),
    };
    await window.electronAPI.saveWorkspace(activeVault.path, state);
  }, [activeVault, tabs, activeTab, expandedFolders, sidebarCollapsed, sidebarWidth, viewMode, fileOrder, fileViewModes, pinnedTabs, panelsShown, bookmarksPane]);

  // Debounced workspace save
  const debounceSaveWorkspace = useCallback(() => {
    if (workspaceSaveRef.current) clearTimeout(workspaceSaveRef.current);
    workspaceSaveRef.current = setTimeout(saveWorkspace, 1000);
  }, [saveWorkspace]);

  // Save workspace when state changes
  useEffect(() => {
    if (appState === "app") debounceSaveWorkspace();
  }, [appState, tabs.length, activeTab, expandedFolders, sidebarCollapsed, sidebarWidth, viewMode, fileOrder, fileViewModes, pinnedTabs, debounceSaveWorkspace]);

  // A side panel opened or closed is written at once, as it was while the app
  // kept it on its own: a panel opened just before the window is closed is
  // there at the next start.
  const saveWorkspaceNow = useRef(saveWorkspace);
  useEffect(() => { saveWorkspaceNow.current = saveWorkspace; }, [saveWorkspace]);
  const panelsKey = `${panelsShown.join(",")}|${bookmarksPane}`;
  useEffect(() => {
    if (appState === "app") void saveWorkspaceNow.current();
  }, [appState, panelsKey]);

  /** Open tabs for a list of files, reading the notes among them. A file that is gone is left out. */
  const readTabs = useCallback(async (paths: string[]): Promise<TabState[]> => {
    const restored: TabState[] = [];
    for (const filePath of paths) {
      // Dedicated-view tabs (canvas/drawing/pdf, a picture, a video or sound
      // file, a 3D model) carry no text content; they load their own files. Restore them
      // by kind, not by reading as markdown.
      const kind = tabKindOf(filePath);
      if (kind) {
        restored.push({ filePath, content: "", savedContent: "", kind });
        continue;
      }
      const fileContent = await window.electronAPI.readFile(filePath);
      if (fileContent !== null) {
        restored.push({ filePath, content: fileContent, savedContent: fileContent });
      }
    }
    return restored;
  }, []);

  const loadWorkspace = useCallback(async (vault: Vault) => {
    if (!window.electronAPI) return;
    try {
      const ws = await window.electronAPI.loadWorkspace(vault.path);
      if (!ws) return;

      // Restore UI state
      const restoredSidebarCollapsed = ws.sidebarCollapsed ?? false;
      manualSidebarCollapsedRef.current = restoredSidebarCollapsed;
      sidebarCollapsedRef.current = restoredSidebarCollapsed;
      responsiveSidebarRef.current = false;
      setSidebarCollapsed(restoredSidebarCollapsed);
      setSidebarWidth(Math.max(180, Math.min(520, ws.sidebarWidth ?? 250)));
      setViewMode(ws.viewMode ?? "live");
      setExpandedFolders(ws.expandedFolders ?? []);
      setFileOrder(ws.fileOrder ?? {});
      setFileViewModes(ws.fileViewModes ?? {});
      // Versions up to 3.0.5 saved some tabs on Windows under a path with a
      // forward slash, and the same note again under the path the file list
      // gives it. Each note comes back once, under the file list's path.
      setPinnedTabs(new Set(listedPaths(ws.pinnedTabs ?? [], vault.path)));

      // The vault's own side panels (issue 70). A file from 3.4.0 or before
      // has none: the panels then stay as they are, and are kept for this
      // vault from now on.
      const panels = workspacePanels(ws);
      if (panels) {
        applyPanels(panels.open);
        if (panels.bookmarksPane === null) {
          setBookmarksPane(null);
          try { localStorage.removeItem(BOOKMARKS_PANE_KEY); } catch {}
        } else {
          showBookmarksPane(panels.bookmarksPane);
        }
      }

      // Restore tabs
      const restoredTabs = await readTabs(listedPaths(ws.openTabs || [], vault.path));
      const wasActive = ws.activeTab ? listedPath(ws.activeTab, vault.path) : null;
      setTabs(restoredTabs);
      setActiveTab(wasActive && restoredTabs.some((t) => t.filePath === wasActive) ? wasActive : restoredTabs[0]?.filePath || null);
    } finally {
      workspaceLoadedFor.current = vault.id;
    }
  }, [readTabs, applyPanels, showBookmarksPane]);

  // ============================================================
  // Initialization
  // ============================================================

  useEffect(() => {
    async function init() {
      if (!window.electronAPI) { setAppState("setup"); return; }

      // Load recent commands from localStorage
      try {
        const saved = localStorage.getItem("noteriv-recent-commands");
        if (saved) setRecentCommands(JSON.parse(saved));
      } catch {}
      try {
        const pane = localStorage.getItem(BOOKMARKS_PANE_KEY);
        if (pane === "open" || pane === "closed") setBookmarksPane(pane === "open");
      } catch {}
      try {
        setShowNoteProperties(localStorage.getItem(NOTE_PROPERTIES_PANE_KEY) === "open");
        setShowCalendar(localStorage.getItem(CALENDAR_PANE_KEY) === "open");
      } catch {}

      // Load platform
      window.electronAPI.getPlatform().then(setPlatform);

      // Load saved settings
      let merged = DEFAULT_SETTINGS;
      let startTheme: VaultThemeSettings | null = null;
      let startVaultId: string | null = null;
      try {
        const saved = await window.electronAPI.loadSettings();
        if (saved.hotkeys) {
          setHotkeys(mergeHotkeys(saved.hotkeys));
        }
        merged = mergeSettings(saved);
        setSettings(merged);
        applySettings(merged);
        // Apply theme: the one of the vault that is about to open (issue
        // 94), so another one is not shown first. Whether the system is light
        // or dark is asked for in every case, so that Settings knows it; it
        // is only waited for when the theme depends on it.
        const startVault = await window.electronAPI.getActiveVault().catch(() => null);
        startVaultId = startVault?.id ?? null;
        // Its fonts too, so that the first note is not shown in another one for long.
        if (startVault) void readVaultFonts(startVault.path);
        startTheme = vaultThemeFrom(saved, startVaultId);
        const schemeKnown = followSystemScheme();
        if (startTheme.followSystemTheme) await schemeKnown;
        void applyThemeById(themeToShow(withVaultTheme(merged, startTheme), systemScheme()));
      } catch {}

      const setupDone = await window.electronAPI.isSetupComplete();
      if (!setupDone) { setAppState("setup"); return; }

      const allVaults = await window.electronAPI.getVaults();
      setVaults(allVaults);

      const active = await window.electronAPI.getActiveVault();
      const vault = active || (allVaults.length > 0 ? await window.electronAPI.setActiveVault(allVaults[0].id) : null);

      if (vault) {
        setActiveVault(vault);

        // Pull on open if enabled
        if (vault.gitRemote && merged.pullOnOpen) {
          try {
            await window.electronAPI.gitPull(vault.path, vault.id);
          } catch (err) {
            const msg = typeof err === "string" ? err : err instanceof Error ? err.message : "Pull failed";
            console.warn("[sync] pull on open:", msg);
            setSyncError(msg);
            setSyncStatus("error");
          }
        }

        await loadWorkspace(vault);

        // Fetch initial git status
        if (vault.gitRemote) {
          try {
            const status = await window.electronAPI.gitStatus(vault.path);
            setGitChanges(status.changes);
          } catch {}
        }

        // Auto-cleanup old trash (>30 days)
        try { await cleanupOldTrash(vault.path, 30); } catch {}

        // Load CSS snippets
        try {
          const snips = await loadSnippets(vault.path);
          setCSSSnippets(snips);
          refreshSnippets(snips);
        } catch {}

        // The theme again, now that the vault is known: it can be one of the vault's own.
        try {
          const own = startTheme && vault.id === startVaultId ? startTheme : vaultThemeFrom(await window.electronAPI.loadSettings(), vault.id);
          await applyThemeById(themeToShow(withVaultTheme(merged, own), systemScheme()), vault.path);
        } catch {}

        setAppState("app");
      } else {
        setAppState("setup");
      }
    }
    init();
  }, [loadWorkspace]);

  // ============================================================
  // "Follow the system": when the system goes from light to dark or back,
  // the theme chosen for that side is shown.
  // ============================================================

  // Each vault has its own theme (issue 94): show it once the open vault's
  // settings are read, at start-up and after a switch. Until then the last
  // vault's theme stays, so nothing flashes in between.
  const themeVaultPath = syncVaultId ? activeVault?.path ?? null : null;
  const { theme: vaultTheme, followSystemTheme: vaultFollows, lightTheme: vaultLight, darkTheme: vaultDark } = settings;
  useEffect(() => {
    if (appState !== "app" || !themeVaultPath) return;
    const choice = { theme: vaultTheme, followSystemTheme: vaultFollows, lightTheme: vaultLight, darkTheme: vaultDark };
    void applyThemeById(themeToShow(choice, systemScheme()), themeVaultPath);
  }, [appState, themeVaultPath, vaultTheme, vaultFollows, vaultLight, vaultDark]);

  useEffect(() => {
    if (appState !== "app" || !settings.followSystemTheme) return;
    const vaultPath = activeVault?.path;
    return onSystemSchemeChange((scheme) => {
      void applyThemeById(themeToShow(settingsRef.current, scheme), vaultPath);
    });
  }, [appState, settings.followSystemTheme, activeVault?.path]);

  // ============================================================
  // Re-apply theme after app is ready
  // (guards against Next.js hydration clearing injected styles)
  // ============================================================

  useEffect(() => {
    if (appState !== "app") return;
    // Re-apply theme
    void applyThemeById(themeToShow(settings, systemScheme()), activeVault?.path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appState]);

  // ============================================================
  // Each vault has its own CSS snippets and plugins. They follow the open
  // vault however it was opened: at the start, by a switch, as a new one.
  // Up to 4.7.0 those of the vault from the start stayed.
  // ============================================================

  const openVaultPath = appState === "app" ? activeVault?.path ?? null : null;
  useFontsOf(openVaultPath);
  useEffect(() => {
    let left = false;
    void (async () => {
      const snippets = openVaultPath ? await loadSnippets(openVaultPath).catch(() => []) : [];
      if (left) return;
      setCSSSnippets(snippets);
      refreshSnippets(snippets);
    })();
    return () => { left = true; };
  }, [openVaultPath]);

  useEffect(() => {
    plugins.connect({
      editorState: () => {
        const view = editorViewRef.current;
        return {
          content: contentRef.current,
          currentFile: activeTabRef.current,
          insertAtCursor: (text: string) => {
            if (!view) return;
            const pos = view.state.selection.main.head;
            view.dispatch({ changes: { from: pos, insert: text } });
          },
          getSelection: () => {
            if (!view) return "";
            return view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
          },
          replaceSelection: (text: string) => {
            if (!view) return;
            view.dispatch(view.state.replaceSelection(text));
          },
          getCursorPosition: () => {
            if (!view) return { line: 0, ch: 0 };
            const pos = view.state.selection.main.head;
            const line = view.state.doc.lineAt(pos);
            return { line: line.number, ch: pos - line.from };
          },
          setContent: (newContent: string) => {
            if (!view) return;
            view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: newContent } });
          },
        };
      },
      changed: () => {
        const pm = plugins.manager;
        setPluginInstances(pm?.getPlugins() ?? []);
        setPluginUI({
          commands: pm?.getCommands() ?? [],
          statusBarItems: pm?.getStatusBarItems() ?? [],
          sidebarPanels: pm?.getSidebarPanels() ?? [],
          settingsTabs: pm?.getSettingsTabs() ?? [],
        });
      },
      notice: (message, duration) => showStatusNote(String(message), duration && duration > 0 ? duration : 4000),
    });
  }, [showStatusNote]);
  useEffect(() => {
    void plugins.openVault(openVaultPath);
  }, [openVaultPath]);

  // ============================================================
  // Auto-save every 30s
  // ============================================================

  useEffect(() => {
    if (appState !== "app" || showKnowledgeIngest || settings.autoSaveInterval <= 0) return;
    autoSaveRef.current = setInterval(async () => {
      if (!window.electronAPI) return;
      const when = new Date();
      for (const tab of tabs) {
        if (isTabDirty(tab) && !tab.externalConflict) {
          const content = stampedForSave(tab, tab.content, dateStamp, when, activeVault);
          await keepBeforeAutosave(activeVault, tab);
          const result = await writeTabGuarded(tab, content);
          if (result.status === "written") {
            noteAutosaved(tab.filePath, result.written);
            if (content !== tab.content) showModifiedStamp(tab.filePath, when, dateStamp);
            setTabs((prev) =>
              prev.map((t) =>
                t.filePath === tab.filePath
                  ? { ...t, savedContent: result.written, externalConflict: false }
                  : t
              )
            );
          } else if (result.status === "conflict") {
            // Only if the tab still has the base this write was checked
            // against: a rename may have rewritten the note's links, and the
            // tab's base with them, while the write was on its way.
            setTabs((prev) => prev.map((t) =>
              t.filePath === tab.filePath && t.savedContent === tab.savedContent
                ? { ...t, externalConflict: true }
                : t
            ));
          }
        }
      }
    }, settings.autoSaveInterval * 1000);
    return () => { if (autoSaveRef.current) clearInterval(autoSaveRef.current); };
  }, [appState, showKnowledgeIngest, tabs, settings.autoSaveInterval, dateStamp, activeVault, showModifiedStamp]);

  // ============================================================
  // Board auto-save (every 5s for .board.md files)
  // ============================================================

  useEffect(() => {
    if (appState !== "app" || showKnowledgeIngest) return;
    const interval = setInterval(async () => {
      if (!window.electronAPI) return;
      for (const tab of tabs) {
        if (isTabDirty(tab) && !tab.externalConflict && (isBoardFile(tab.filePath) || isBoardContent(tab.content))) {
          await keepBeforeAutosave(activeVault, tab);
          const result = await writeTabGuarded(tab, tab.content);
          if (result.status === "written") {
            noteAutosaved(tab.filePath, result.written);
            setTabs((prev) =>
              prev.map((t) =>
                t.filePath === tab.filePath
                  ? { ...t, savedContent: result.written, externalConflict: false }
                  : t
              )
            );
          } else if (result.status === "conflict") {
            // Only if the tab still has the base this write was checked
            // against: a rename may have rewritten the note's links, and the
            // tab's base with them, while the write was on its way.
            setTabs((prev) => prev.map((t) =>
              t.filePath === tab.filePath && t.savedContent === tab.savedContent
                ? { ...t, externalConflict: true }
                : t
            ));
          }
        }
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [appState, showKnowledgeIngest, tabs, activeVault]);

  // ============================================================
  // Vault file watcher — react to external changes (e.g. MCP server)
  // ============================================================

  useEffect(() => {
    if (appState !== "app" || !window.electronAPI?.onVaultChanged) return;
    const unsub = window.electronAPI.onVaultChanged((changedPath: string) => {
      invalidateVaultIndex();
      setSidebarRefresh((n) => n + 1);
      setTabs((prev) => {
        const changedIdentity = pathIdentity(changedPath, platform);
        const tab = prev.find((t) => pathIdentity(t.filePath, platform) === changedIdentity);
        if (!tab) return prev;
        (async () => {
          const newContent = await window.electronAPI.readFile(changedPath);
          if (newContent !== null) {
            setTabs((tabs) =>
              tabs.map((t) => {
                if (pathIdentity(t.filePath, platform) !== changedIdentity) return t;
                // The file holds what the tab was last saved as or loaded
                // from: nothing outside changed it. This is the case after a
                // rename has rewritten the note's links and the tab with them.
                if (newContent === t.savedContent) return t;
                // Preserve a local edit that arrived after an external write began.
                return !isTabDirty(t)
                  ? { ...t, content: newContent, savedContent: newContent, externalConflict: false }
                  : { ...t, externalConflict: true };
              })
            );
          }
        })();
        return prev;
      });
    });
    return unsub;
  }, [appState, platform]);

  // ============================================================
  // SelfHost uses the native sync bridge. Scope feedback to the vault that
  // started a run, even if the user switches vaults before it finishes.
  // ============================================================

  const runSelfHost = useCallback(async (vault: Vault) => {
    if (!window.electronAPI || selfHostInFlight.current.has(vault.id)) return;
    selfHostInFlight.current.add(vault.id);
    const report = (value: SelfHostStatus) => setSelfHostRuns(prev => ({ ...prev, [vault.id]: value }));
    report({ busy: true });
    try {
      const result = await window.electronAPI.syncProviderSync(vault.path, "selfhost", { vaultId: vault.id });
      setSyncConflicts(prev => addConflicts(prev, vault.path, result.conflictCopies));
      if ((result.pulled || result.deleted) && syncVaultIdRef.current === vault.id) {
        invalidateVaultIndex();
        setSidebarRefresh(n => n + 1);
      }
      // The run finished; `error` names the files it left out (too large, or a name Windows can't use).
      report({ busy: false, revision: result.revision, summary: selfHostSummary(result), lastSync: new Date(),
        error: result.error ?? undefined });
    } catch (err) {
      report({ busy: false, error: selfHostError(err) });
    } finally {
      selfHostInFlight.current.delete(vault.id);
    }
  }, []);

  const performSync = useCallback(async (message?: string) => {
    if (!window.electronAPI || !activeVault || showKnowledgeIngest) return;
    if (settings.extraSyncProvider === "selfhost") return runSelfHost(activeVault);
    // A slow or unreachable remote can take a minute to fail; don't stack syncs.
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    setSyncStatus("syncing");
    try {
      await saveWorkspace();

      // Git sync (if configured)
      if (activeVault.gitRemote) {
        const msg = message || formatCommitMessage(settings.commitMessageFormat);
        await window.electronAPI.gitSync(activeVault.path, msg, activeVault.id);
      }

      // Extra sync provider (folder, WebDAV or S3)
      if (settings.extraSyncProvider !== "none") {
        const config = providerConfig(settings, activeVault.id);
        if (config) {
          const vaultPath = activeVault.path;
          const result = await window.electronAPI.syncProviderSync(
            vaultPath,
            settings.extraSyncProvider,
            config
          );
          // Before anything else can fail: these conflicts are resolved on
          // disk now, so no later run will report them again.
          setSyncConflicts((prev) => addConflicts(prev, vaultPath, result?.conflictCopies));
          // Bookmarks, property types and layouts may have arrived from another device.
          if (settings.syncFilter.settings && (result?.pulled ?? 0) > 0) setVaultFilesTick((t) => t + 1);
          // Some files could not be synced. The status bar shows it as before.
          if (result?.error) throw new Error(result.error);
        }
      }

      setLastSyncTime(new Date());
      setSyncStatus("idle");
      setSyncError(null);
      // Refresh change count
      if (activeVault.gitRemote) {
        const status = await window.electronAPI.gitStatus(activeVault.path);
        setGitChanges(status.changes);
      }
    } catch (err) {
      // Keep the failure visible until a sync succeeds; the status bar
      // tooltip carries git's message so a bad URL or token can be diagnosed.
      const msg = typeof err === "string" ? err : err instanceof Error ? err.message : "Sync failed";
      console.warn("[sync]", msg);
      setSyncError(msg);
      setSyncStatus("error");
    } finally {
      syncInFlightRef.current = false;
    }
  }, [activeVault, saveWorkspace, settings.commitMessageFormat, settings.extraSyncProvider, settings.folderSync, settings.webdavSync, settings.s3Sync, settings.syncFilter, showKnowledgeIngest, runSelfHost]);

  // performSync is recreated whenever the open tabs change, so the timers
  // below call it through a ref; otherwise every keystroke would restart them.
  const performSyncRef = useRef(performSync);
  useEffect(() => { performSyncRef.current = performSync; });

  // ============================================================
  // Auto-sync on the interval set in Settings → Sync (minutes, 0 = off)
  // ============================================================

  const syncVaultPath = activeVault?.path;
  const syncGitRemote = activeVault?.gitRemote;
  const lastOpenedSync = useRef<string | null>(null);
  useEffect(() => {
    if (appState !== "app" || showKnowledgeIngest || !syncVaultId || !activeVault || lastOpenedSync.current === syncVaultId) return;
    lastOpenedSync.current = syncVaultId;
    if (usingSelfHost && settings.pullOnOpen) void runSelfHost(activeVault);
  }, [appState, showKnowledgeIngest, activeVault, syncVaultId, usingSelfHost, settings.pullOnOpen, runSelfHost]);

  useEffect(() => {
    if (appState !== "app" || showKnowledgeIngest || !syncVaultId || vaults.length < 2) return;
    let stopped = false;
    let running = false;
    const cycle = async () => {
      if (running || !window.electronAPI) return;
      running = true;
      try {
        const stored = await window.electronAPI.loadSettings();
        for (const other of backgroundSelfHostVaults(vaults, syncVaultId, stored)) {
          if (stopped) break;
          await runSelfHost(other);
        }
      } catch (err) {
        console.warn("[SelfHost] Could not load sync settings", selfHostError(err));
      } finally {
        running = false;
      }
    };
    if (settings.pullOnOpen) void cycle();
    const timer = settings.gitSyncInterval > 0 ? setInterval(cycle, settings.gitSyncInterval * 60_000) : null;
    return () => { stopped = true; if (timer) clearInterval(timer); };
  }, [appState, showKnowledgeIngest, syncVaultId, vaults, settings.pullOnOpen, settings.gitSyncInterval, runSelfHost]);

  useEffect(() => {
    const minutes = settings.gitSyncInterval;
    const hasGit = Boolean(syncGitRemote);
    const hasExtra = settings.extraSyncProvider !== "none";
    if (appState !== "app" || showKnowledgeIngest || !syncVaultPath || minutes <= 0) return;
    if (!autoSyncApplies(syncGitRemote, settings.extraSyncProvider)) return;
    const vaultPath = syncVaultPath;
    const interval = setInterval(async () => {
      if (!window.electronAPI) return;
      let gitReady = false;
      if (hasGit) {
        try {
          const status = await window.electronAPI.gitStatus(vaultPath);
          setGitChanges(status.changes);
          gitReady = status.isRepo && Boolean(status.remote);
        } catch {}
      }
      // A folder, WebDAV or S3 provider syncs on the timer whether or not Git is set up.
      if (gitReady || hasExtra) performSyncRef.current();
    }, minutes * 60_000);
    return () => clearInterval(interval);
  }, [appState, syncVaultPath, syncGitRemote, settings.gitSyncInterval, settings.extraSyncProvider, showKnowledgeIngest]);

  // Keep the status bar's change count current between syncs. Local only:
  // `git status` doesn't touch the network.
  useEffect(() => {
    if (appState !== "app" || !activeVault?.gitRemote) return;
    const vaultPath = activeVault.path;
    const interval = setInterval(async () => {
      if (!window.electronAPI) return;
      try {
        const status = await window.electronAPI.gitStatus(vaultPath);
        setGitChanges(status.changes);
      } catch {}
    }, 30_000);
    return () => clearInterval(interval);
  }, [appState, activeVault?.path, activeVault?.gitRemote]);

  // ============================================================
  // Vault operations
  // ============================================================

  const saveDirtyTabs = useCallback(async (): Promise<boolean> => {
    if (!window.electronAPI) return false;
    const dirtyTabs = tabs.filter((tab) => !tab.kind && isTabDirty(tab));
    const savedContents = new Map<string, string>();
    const when = new Date();
    for (const tab of dirtyTabs) {
      const content = stampedForSave(tab, tab.content, dateStamp, when, activeVault);
      const written = textForDisk(tab, content);
      if (tab.externalConflict) {
        const overwrite = await confirmOverwrite(tab);
        if (!overwrite) return false;
        if (activeVault && inVault(activeVault, tab.filePath)) {
          try {
            const before = await window.electronAPI.readFile(tab.filePath);
            if (before !== null) await saveSnapshot(activeVault.path, tab.filePath, before);
          } catch {}
        }
        if (!await writeNote(tab.filePath, written)) return false;
      } else {
        await keepBeforeAutosave(activeVault, tab);
        const result = await writeTabGuarded(tab, content);
        if (result.status !== "written") {
          if (result.status === "conflict") {
            setTabs((current) => current.map((item) =>
              item.filePath === tab.filePath ? { ...item, externalConflict: true } : item
            ));
          }
          return false;
        }
      }
      noteAutosaved(tab.filePath, written);
      if (content !== tab.content) showModifiedStamp(tab.filePath, when, dateStamp);
      savedContents.set(tab.filePath, written);
    }
    if (dirtyTabs.length > 0) {
      setTabs((current) => current.map((tab) =>
        savedContents.has(tab.filePath)
          ? { ...tab, savedContent: savedContents.get(tab.filePath)!, externalConflict: false }
          : tab
      ));
    }
    return true;
  }, [tabs, dateStamp, activeVault, showModifiedStamp]);

  const syncSelfHostNow = useCallback(async () => {
    if (!activeVault || syncVaultIdRef.current !== activeVault.id) throw new Error("Reopen the vault to sync.");
    if (!await saveDirtyTabs()) throw new Error("Save your changes before syncing.");
    if (syncVaultIdRef.current === activeVault.id) await runSelfHost(activeVault);
  }, [activeVault, saveDirtyTabs, runSelfHost]);

  const handleGitSync = useCallback(async () => {
    if (!usingSelfHost) return performSync();
    try { await syncSelfHostNow(); }
    catch (err) { showStatusNote(selfHostError(err)); }
  }, [usingSelfHost, performSync, syncSelfHostNow, showStatusNote]);

  const handleSetupComplete = useCallback(async (vault: Vault) => {
    // A new vault has no workspace to read: it keeps the window as it is.
    workspaceLoadedFor.current = vault.id;
    setActiveVault(vault);
    if (window.electronAPI) setVaults(await window.electronAPI.getVaults());
    setShowSetupWizard(false);
    setTabs([]);
    setActiveTab(null);
    setAppState("app");
  }, []);

  // A new vault starts with no tabs, so what is not saved yet is saved first.
  const openSetupWizard = useCallback(async () => {
    if (await saveDirtyTabs()) setShowSetupWizard(true);
    else showStatusNote("A note could not be saved. Save or close it first.");
  }, [saveDirtyTabs, showStatusNote]);

  const handleSwitchVault = useCallback(async (id: string): Promise<boolean> => {
    if (!window.electronAPI) return false;
    if (!await saveDirtyTabs()) return false;
    // Save current workspace first
    await saveWorkspace();
    const vault = await window.electronAPI.setActiveVault(id);
    if (vault) {
      setActiveVault(vault);
      setTabs([]);
      setActiveTab(null);
      await loadWorkspace(vault);
      return true;
    }
    return false;
  }, [saveDirtyTabs, saveWorkspace, loadWorkspace]);

  const openFolderAsVault = useCallback(async (folder: string) => {
    if (!window.electronAPI) return;
    // On Linux two folders can differ in capitals only.
    const normalize = (value: string) => {
      const path = value.replace(/[\\/]+$/, "");
      return platform === "linux" ? path : path.toLowerCase();
    };
    const known = await window.electronAPI.getVaults();
    const existing = known.find((vault) => normalize(vault.path) === normalize(folder));
    if (existing) {
      await handleSwitchVault(existing.id);
      return;
    }

    if (!await saveDirtyTabs()) return;
    await saveWorkspace();
    const name = await window.electronAPI.vaultSavedName(folder).catch(() => null) ?? nameFromFolder(folder);
    const created = await window.electronAPI.createVault({ name, vaultPath: folder });
    const active = await window.electronAPI.setActiveVault(created.id) || created;
    setVaults(await window.electronAPI.getVaults());
    setActiveVault(active);
    setTabs([]);
    setActiveTab(null);
    setExpandedFolders([]);
    setFileOrder({});
    setFileViewModes({});
    setPinnedTabs(new Set());
    setViewMode("live");
    setSidebarWidth(250);
    manualSidebarCollapsedRef.current = false;
    sidebarCollapsedRef.current = false;
    setSidebarCollapsed(false);
    setSidebarRefresh((value) => value + 1);
    setShowSetupWizard(false);
    setAppState("app");
    await loadWorkspace(active);
  }, [platform, handleSwitchVault, saveDirtyTabs, saveWorkspace, loadWorkspace]);

  const handleOpenFolderAsVault = useCallback(async () => {
    const folder = await window.electronAPI?.openFolder();
    if (folder) await openFolderAsVault(folder);
  }, [openFolderAsVault]);

  const handleDeleteVault = useCallback(async (id: string) => {
    if (!window.electronAPI) return;
    try {
      await window.electronAPI.deleteVault(id);
    } catch (err) {
      const force = await confirmDialog({
        title: "Remove the vault anyway?",
        message: `${err instanceof Error ? err.message : String(err)} If you remove it now, the keys it syncs with stay in the system credential store, under com.noteriv.SelfHost or com.noteriv.S3.`,
        confirmLabel: "Remove anyway",
        danger: true,
      });
      if (!force) return;
      await window.electronAPI.deleteVault(id, true);
    }
    const allVaults = await window.electronAPI.getVaults();
    setVaults(allVaults);
    if (activeVault?.id === id) {
      if (allVaults.length > 0) {
        const vault = await window.electronAPI.setActiveVault(allVaults[0].id);
        if (vault) { setActiveVault(vault); await loadWorkspace(vault); }
      } else {
        setActiveVault(null);
        setAppState("setup");
      }
    }
  }, [activeVault, loadWorkspace]);

  // ============================================================
  // Tab / editor operations
  // ============================================================

  const openingFilesRef = useRef(new Set<string>());

  // "Open notes in: the current tab" (issue 90): a note takes the place of
  // the open one. The tab it replaces is closed as closing it would: its
  // changes are saved first while autosave is on and asked about while it
  // is off, and a pinned tab is never replaced.
  const pinnedTabsRef = useRef(pinnedTabs);
  useEffect(() => {
    pinnedTabsRef.current = pinnedTabs;
  }, [pinnedTabs]);
  const settleUnsavedTabsRef = useRef<(closing: TabState[]) => Promise<boolean>>(async () => true);
  const saveBeforeReplaceRef = useRef<(paths: string[]) => Promise<boolean>>(async () => false);
  const tabPlacement = useCallback(async (open: OpenHow): Promise<TabPlacement> => {
    const add: TabPlacement = { how: "add", at: open.at };
    if (open.newTab || (!open.currentTab && settingsRef.current.openNotesIn !== "currentTab")) return add;
    const current = activeTabRef.current;
    const tab = current ? tabsRef.current.find((t) => t.filePath === current) : undefined;
    if (!tab || pinnedTabsRef.current.has(tab.filePath)) return add;
    if (!isTabDirty(tab)) return { how: "replace", settled: tab.filePath };
    if (settingsRef.current.autoSaveInterval > 0) {
      return (await saveBeforeReplaceRef.current([tab.filePath]))
        ? { how: "replace", settled: tab.filePath }
        : { how: "add" };
    }
    return (await settleUnsavedTabsRef.current([tab])) ? { how: "replace", settled: tab.filePath } : { how: "cancel" };
  }, []);
  /**
   * Show `tab`: in place of the open tab, or as a new one at the end. The tab
   * to replace is the one open when the note is ready, so two quick clicks
   * leave one tab. One that was not settled for this (it was opened in the
   * meantime and has changes, or is pinned) is not replaced.
   */
  const placeTab = useCallback((tab: TabState, placement: TabPlacement) => {
    const replacing = placement.how === "replace" ? activeTabRef.current : null;
    const settled = placement.how === "replace" ? placement.settled : null;
    setTabs((prev) => {
      if (prev.some((t) => t.filePath === tab.filePath)) return prev;
      const idx = replacing ? prev.findIndex((t) => t.filePath === replacing) : -1;
      const old = idx >= 0 ? prev[idx] : null;
      const mayGo = !!old && !pinnedTabsRef.current.has(old.filePath) && (old.filePath === settled || !isTabDirty(old));
      if (!mayGo) {
        if (placement.how !== "add" || placement.at === undefined) return [...prev, tab];
        const next = [...prev];
        next.splice(reopenIndex(placement.at, next.length), 0, tab);
        return next;
      }
      const next = [...prev];
      next[idx] = tab;
      return next;
    });
    if (replacing) setSplitTab((split) => (split === replacing ? null : split));
    activeTabRef.current = tab.filePath;
    setActiveTab(tab.filePath);
  }, []);
  // A note that was just made opens in Live, not in View (issue 100). Source
  // is a way of editing too, and is left as it is.
  const editNewNote = useCallback(() => {
    setViewMode((mode) => (mode === "view" || mode === "mindmap" ? "live" : mode));
  }, []);

  const openFile = useCallback(async (filePath: string, how: OpenHow = {}) => {
    // Canvas / drawing / PDF open as dedicated-view tabs (no text content;
    // each view manages its own file I/O). This makes them first-class tabs:
    // they show in the tab strip, own the title bar, and gate the export action.
    const kind = tabKindOf(filePath);

    if (kind) {
      if (tabsRef.current.some((t) => t.filePath === filePath)) {
        setActiveTab(filePath);
        return;
      }
      const placement = await tabPlacement(how);
      if (placement.how === "cancel") return;
      placeTab({ filePath, content: "", savedContent: "", kind }, placement);
      return;
    }

    // Already being opened — block duplicate calls
    if (openingFilesRef.current.has(filePath)) {
      setActiveTab(filePath);
      return;
    }

    // Check current tabs via functional updater (always up to date)
    let found = false;
    setTabs((prev) => {
      found = prev.some((t) => t.filePath === filePath);
      return prev;
    });
    if (found) {
      setActiveTab(filePath);
      return;
    }

    openingFilesRef.current.add(filePath);
    try {
      if (!window.electronAPI) return;
      const fileContent = await window.electronAPI.readFile(filePath);
      if (fileContent === null) return;

      const placement = await tabPlacement(how);
      if (placement.how === "cancel") return;
      placeTab({ filePath, content: fileContent, savedContent: fileContent }, placement);
      if (how.newNote) editNewNote();
    } finally {
      openingFilesRef.current.delete(filePath);
    }
  }, [tabPlacement, placeTab, editNewNote]);

  // "Open copy" in the sync conflict notice. The notice tells the user to
  // delete the copy they do not need, so the copy may be gone by the time
  // they click: then its row is dropped, instead of nothing happening (a
  // note) or a tab opening on a missing file (an image or PDF).
  const openConflictCopy = useCallback(async (filePath: string) => {
    if (!window.electronAPI) return;
    const { folder, name } = splitPath(filePath);
    let entries: FileEntry[] = [];
    try {
      entries = await window.electronAPI.readDir(folder);
    } catch {}
    if (entries.some((entry) => entry.name === name && !entry.isDirectory)) {
      // Beside the note it is a copy of, to compare the two.
      await openFile(filePath, { newTab: true });
    } else {
      setSyncConflicts((prev) => removeConflictCopy(prev, filePath));
    }
  }, [openFile]);

  // Open a note and, when a line is given, scroll to it. Used by search
  // results and by anything else that knows where in a note it points.
  const openFileAtLine = useCallback((filePath: string, line?: number, how?: OpenHow) => {
    pendingJumpRef.current =
      line !== undefined ? { filePath, line, expires: Date.now() + 3000 } : null;
    void openFile(filePath, how);
    // The note may already be on screen, in which case nothing else re-renders.
    if (line !== undefined) setJumpTick((t) => t + 1);
  }, [openFile]);

  // The notes on the home screen (issue 181), kept in the vault too.
  const { pinned, pinnedReady, changePins } = usePinnedNotes(activeVault?.path ?? null, vaultFilesTick);
  const togglePinnedNote = useCallback((path: string) => {
    const inside = activeVault && canHoldFavorite(path) ? pathInVault(path, activeVault.path) : null;
    if (inside === null || !pinnedReady) {
      showStatusNote("Only a note in the vault can be pinned to the home screen.");
      return;
    }
    const was = pinned.some((note) => note.path === inside);
    changePins((notes) => (notes.some((note) => note.path === inside) === was ? togglePinned(notes, inside) : notes));
    showStatusNote(was ? "Unpinned from the home screen." : "Pinned. The home screen shows it while no file is open.");
    return !was;
  }, [activeVault, pinned, pinnedReady, changePins, showStatusNote]);
  const homePins = useMemo((): HomePins | undefined => {
    if (!settings.homeNotes || !activeVault) return undefined;
    return {
      has: (path) => pinned.some((note) => note.path === pathInVault(path, activeVault.path)),
      toggle: togglePinnedNote,
    };
  }, [settings.homeNotes, activeVault, pinned, togglePinnedNote]);

  // Bookmarks live in the vault, so they are loaded when a vault opens and
  // written back whenever they change.
  const bookmarksVault = activeVault?.path ?? null;
  useEffect(() => {
    bookmarksLoadedFor.current = null;
    if (!bookmarksVault || !window.electronAPI) return;
    let cancelled = false;
    window.electronAPI.readFile(`${bookmarksVault}/.noteriv/bookmarks.json`).then((text) => {
      if (cancelled) return;
      const loaded = parseBookmarks(text, bookmarksVault);
      // What the file holds, written the way the app writes it, to tell a real change from none.
      bookmarksOnDisk.current = text === null ? null : serializeBookmarks(loaded, bookmarksVault);
      setBookmarks(loaded);
      bookmarksLoadedFor.current = bookmarksVault;
    });
    return () => { cancelled = true; };
  }, [bookmarksVault, vaultFilesTick]);
  useEffect(() => {
    if (!bookmarksVault || bookmarksLoadedFor.current !== bookmarksVault || !window.electronAPI) return;
    const next = serializeBookmarks(bookmarks, bookmarksVault);
    // Only a change is written. Writing the file again on every start would
    // give it a new date each time, and a file with a new date looks like the
    // newer one to sync, which would then replace another device's bookmarks.
    if (next === bookmarksOnDisk.current) return;
    if (bookmarksOnDisk.current === null && bookmarks.items.length === 0 && bookmarks.groups.length === 0) return;
    const timer = setTimeout(async () => {
      await window.electronAPI.createDir(`${bookmarksVault}/.noteriv`);
      if (await window.electronAPI.writeFile(`${bookmarksVault}/.noteriv/bookmarks.json`, next)) {
        bookmarksOnDisk.current = next;
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [bookmarks, bookmarksVault]);


  // Set a property of a note, or with undefined take it out. An open note is
  // changed as the properties panel changes it, and saved as any edit is; a
  // closed one is written now. A note whose properties cannot be read is left
  // alone. True when a closed note was written.
  const setNoteProperty = useCallback(async (filePath: string, key: string, value: unknown, isSet: (value: unknown) => boolean): Promise<boolean> => {
    if (!canHoldFavorite(filePath) || !window.electronAPI) return false;
    const name = fileNameOf(filePath);
    const open = tabsRef.current.find((t) => t.filePath === filePath && !t.kind);
    const text = open ? open.content : await window.electronAPI.readFile(filePath);
    if (text === null || text === undefined) {
      showStatusNote(`${name} could not be read, so its ${key} property was not set.`);
      return false;
    }
    if (isSet(readProperties(text).find((p) => p.key === key)?.value)) return false;
    if (hasInvalidProperties(text)) {
      showStatusNote(`The properties of ${name} could not be read, so its ${key} property was not set.`);
      return false;
    }
    const next = value === undefined ? deleteProperty(text, key) : setProperty(text, key, value);
    if (open) {
      if (filePath === activeTabRef.current) applyTextEditRef.current(next);
      else setTabs((prev) => prev.map((t) => (t.filePath === filePath ? { ...t, content: next } : t)));
      return false;
    }
    if (!(await window.electronAPI.writeFile(filePath, next))) {
      showStatusNote(`${name} could not be written, so its ${key} property was not set.`);
      return false;
    }
    invalidateVaultIndex();
    return true;
  }, [showStatusNote]);

  const setNoteFavorite = useCallback(async (filePath: string, favorite: boolean) => {
    if (await setNoteProperty(filePath, FAVORITE_PROPERTY, favorite, (value) => favoriteValue(value) === favorite)) {
      setFavoritesTick((t) => t + 1);
    }
  }, [setNoteProperty]);

  // Picking the icon of a note (issue 177) or of a vault (issue 184).
  const [iconPicker, setIconPicker] = useState<
    { at: { x: number; y: number }; title: string; current: string | null; removable: boolean } & ({ note: string } | { vault: Vault }) | null
  >(null);
  const pickNoteIcon = useCallback(async (filePath: string, at: { x: number; y: number }) => {
    if (!window.electronAPI) return;
    const name = noteTitleOf(filePath);
    const open = tabsRef.current.find((t) => t.filePath === filePath && !t.kind);
    const text = open ? open.content : await window.electronAPI.readFile(filePath);
    if (!canHoldFavorite(filePath) || text === null || text === undefined || isBoardContent(text)) {
      showStatusNote(`“${name}” cannot have an icon.`);
      return;
    }
    const value = readProperties(text).find((p) => p.key === ICON_PROPERTY)?.value;
    setIconPicker({ at, title: `Icon of “${name}”`, current: noteIcon(value), removable: value !== undefined, note: filePath });
  }, [showStatusNote]);
  const pickVaultIcon = useCallback((vault: Vault, at: { x: number; y: number }) => {
    setIconPicker({ at, title: `Icon of “${vault.name}”`, current: noteIcon(vault.icon), removable: !!vault.icon, vault });
  }, []);

  const toggleBookmarkNow = useCallback((kind: BookmarkKind, target: string) => {
    if (!target) return;
    const was = kind === "file"
      ? shownBookmarks.items.some((b) => b.kind === "file" && favoriteKey(b.target) === favoriteKey(target))
      : hasBookmark(shownBookmarks, kind, target);
    // With the pane closed by hand nothing on screen shows that it happened, so a line says so.
    if (bookmarksPane === false) showStatusNote(was ? "Bookmark removed." : "Bookmarked.");
    if (noteFavorites && kind === "file" && canHoldFavorite(target)) {
      // The note says it, and the list keeps it too, for when the option is turned off.
      const own = noteFavorites.get(favoriteKey(target))?.favorite;
      if (!was) void setNoteFavorite(target, true);
      else if (own === true) void setNoteFavorite(target, false);
      setBookmarks((b) => {
        const rest = b.items.filter((i) => !(i.kind === "file" && favoriteKey(i.target) === favoriteKey(target)));
        return was ? { ...b, items: rest } : rest.length === b.items.length ? { ...b, items: [...b.items, { kind, target }] } : b;
      });
      return;
    }
    setBookmarks((b) => toggleBookmarkItem(b, kind, target));
  }, [shownBookmarks, bookmarksPane, noteFavorites, setNoteFavorite, showStatusNote]);
  useEffect(() => {
    toggleBookmarkRef.current = toggleBookmarkNow;
  }, [toggleBookmarkNow]);

  // A change made in the Bookmarks pane, to what it shows.
  const changeBookmarks = useCallback((next: BookmarkStore) => {
    if (!noteFavorites) {
      setBookmarks(next);
      return;
    }
    const after = listAfterPaneChange(bookmarks, shownBookmarks, next, noteFavorites);
    for (const path of after.unfavorite) void setNoteFavorite(path, false);
    setBookmarks(after.list);
  }, [bookmarks, shownBookmarks, noteFavorites, setNoteFavorite]);

  // When the option is turned on: the notes bookmarked now get the property,
  // when the user says so, so that their bookmarks go with them too.
  const offerFavoritesCopy = useCallback(async () => {
    const notes = bookmarks.items.filter((b) => b.kind === "file" && canHoldFavorite(b.target)).map((b) => b.target);
    if (notes.length === 0) return;
    const write = await confirmDialog({
      title: notes.length === 1 ? "Write favorite: true into the bookmarked note?" : `Write favorite: true into the ${notes.length} bookmarked notes?`,
      message: "Then their bookmarks go with them, also to a computer the notes are copied to by hand. Without it they stay bookmarked here, in this vault's bookmark list.",
      confirmLabel: "Write",
      cancelLabel: "Not now",
    });
    if (!write) return;
    for (const path of notes) await setNoteFavorite(path, true);
  }, [bookmarks, setNoteFavorite]);
  const offerFavoritesCopyRef = useRef(offerFavoritesCopy);
  useEffect(() => {
    offerFavoritesCopyRef.current = offerFavoritesCopy;
  }, [offerFavoritesCopy]);

  // Property types live in the vault too, so every device and every note agrees on them.
  useEffect(() => {
    propertyTypesLoadedFor.current = null;
    if (!bookmarksVault || !window.electronAPI) return;
    let cancelled = false;
    window.electronAPI.readFile(`${bookmarksVault}/.noteriv/types.json`).then((text) => {
      if (cancelled) return;
      setPropertyTypes(parsePropertyTypes(text));
      propertyTypesLoadedFor.current = bookmarksVault;
    });
    return () => { cancelled = true; };
  }, [bookmarksVault, vaultFilesTick]);
  const changePropertyType = useCallback((name: string, type: PropertyType) => {
    const vault = bookmarksVault;
    if (!vault || propertyTypesLoadedFor.current !== vault || !window.electronAPI) return;
    setPropertyTypes((types) => {
      if (types[name] === type) return types;
      const next = { ...types, [name]: type };
      void (async () => {
        await window.electronAPI.createDir(`${vault}/.noteriv`);
        await window.electronAPI.writeFile(`${vault}/.noteriv/types.json`, serializePropertyTypes(next));
      })();
      return next;
    });
  }, [bookmarksVault]);

  // Saved layouts live in the vault as well.
  useEffect(() => {
    layoutsLoadedFor.current = null;
    if (!bookmarksVault || !window.electronAPI) return;
    let cancelled = false;
    window.electronAPI.readFile(`${bookmarksVault}/.noteriv/workspaces.json`).then((text) => {
      if (cancelled) return;
      setLayoutStore(parseLayouts(text));
      layoutsLoadedFor.current = bookmarksVault;
    });
    return () => { cancelled = true; };
  }, [bookmarksVault, vaultFilesTick]);
  const changeLayouts = useCallback((change: (store: LayoutStore) => LayoutStore) => {
    const vault = bookmarksVault;
    if (!vault || layoutsLoadedFor.current !== vault || !window.electronAPI) return;
    setLayoutStore((store) => {
      const next = change(store);
      if (next === store) return store;
      void (async () => {
        await window.electronAPI.createDir(`${vault}/.noteriv`);
        await window.electronAPI.writeFile(`${vault}/.noteriv/workspaces.json`, serializeLayouts(next));
      })();
      return next;
    });
  }, [bookmarksVault]);

  /** What is on screen now, as a layout. */
  const captureLayout = useCallback((): Layout => ({
    openTabs: tabs.map((t) => t.filePath),
    activeTab,
    splitTab,
    pinnedTabs: Array.from(pinnedTabs),
    expandedFolders,
    fileViewModes,
    viewMode,
    sidebarCollapsed: manualSidebarCollapsedRef.current,
    sidebarWidth,
    panels: panelsShown,
  }), [tabs, activeTab, splitTab, pinnedTabs, expandedFolders, fileViewModes, viewMode, sidebarWidth, panelsShown]);

  const saveLayoutAs = useCallback((name: string) => {
    if (!bookmarksVault) return;
    const stored = toStoredLayout(captureLayout(), bookmarksVault);
    changeLayouts((store) => putLayout(store, name, stored));
    showStatusNote(`Saved the layout "${name}"`);
  }, [bookmarksVault, captureLayout, changeLayouts, showStatusNote]);

  /** Bring a saved layout back. Unsaved notes are saved first, since their tabs may close. */
  const loadLayout = useCallback(async (name: string) => {
    const stored = layoutStore.layouts[name];
    if (!stored || !bookmarksVault || !window.electronAPI) return;
    if (!await saveDirtyTabs()) return;
    const layout = fromStoredLayout(stored, bookmarksVault);
    const restoredTabs = await readTabs(layout.openTabs);
    const open = new Set(restoredTabs.map((t) => t.filePath));
    manualSidebarCollapsedRef.current = layout.sidebarCollapsed;
    sidebarCollapsedRef.current = layout.sidebarCollapsed;
    responsiveSidebarRef.current = false;
    setSidebarCollapsed(layout.sidebarCollapsed);
    setSidebarWidth(layout.sidebarWidth);
    setViewMode(layout.viewMode);
    setExpandedFolders(layout.expandedFolders);
    setFileViewModes((modes) => ({ ...modes, ...layout.fileViewModes }));
    setPinnedTabs(new Set(layout.pinnedTabs.filter((p) => open.has(p))));
    setTabs(restoredTabs);
    setActiveTab(layout.activeTab && open.has(layout.activeTab) ? layout.activeTab : restoredTabs[0]?.filePath ?? null);
    setSplitTab(layout.splitTab && open.has(layout.splitTab) ? layout.splitTab : null);
    applyPanels(layout.panels);
    // Layouts saved before the pane could be closed say nothing about it: those leave it as it is.
    if (layout.panels.includes("bookmarks")) setBookmarksPane(true);
    changeLayouts((store) => (store.active === name ? store : { ...store, active: name }));
    setShowWorkspaces(false);
    const missing = layout.openTabs.length - restoredTabs.length;
    showStatusNote(
      missing > 0
        ? `Loaded the layout "${name}"; ${missing} of its ${missing === 1 ? "notes is" : "notes are"} no longer there`
        : `Loaded the layout "${name}"`
    );
  }, [layoutStore, bookmarksVault, saveDirtyTabs, readTabs, changeLayouts, showStatusNote, applyPanels]);

  const openBookmark = useCallback((bookmark: Bookmark, newTab = false) => {
    if (bookmark.kind === "file") {
      void openFile(bookmark.target, { newTab });
    } else if (bookmark.kind === "search") {
      setVaultSearchQuery(bookmark.target);
      setShowVaultSearch(true);
    } else if (bookmark.kind === "folder") {
      // Open the folder, and the folders it is inside, in the file list.
      setExpandedFolders((prev) => {
        const next = new Set(prev);
        let path = bookmark.target;
        const root = activeVault?.path ?? "";
        while (path.length > root.length) {
          next.add(path);
          path = path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")));
        }
        return [...next];
      });
      if (sidebarCollapsed) setSidebarCollapsed(false);
    } else {
      const hash = bookmark.target.indexOf("#");
      const filePath = bookmark.target.slice(0, hash);
      pendingJumpRef.current = {
        filePath,
        anchor: { type: "heading", text: bookmark.target.slice(hash + 1) },
        expires: Date.now() + 3000,
      };
      void openFile(filePath, { newTab });
      setJumpTick((t) => t + 1);
    }
  }, [openFile, activeVault, sidebarCollapsed]);

  const removeTab = useCallback((filePath: string) => {
    // Pinned tabs cannot be closed
    if (pinnedTabs.has(filePath)) return;
    // Close split if this tab is in the split pane
    if (splitTab === filePath) setSplitTab(null);
    setTabs((prev) => {
      const idx = prev.findIndex((t) => t.filePath === filePath);
      const next = prev.filter((t) => t.filePath !== filePath);
      if (activeTab === filePath) {
        // Switch to adjacent tab
        const newIdx = Math.min(idx, next.length - 1);
        setActiveTab(next[newIdx]?.filePath || null);
      }
      return next;
    });
  }, [activeTab, pinnedTabs, splitTab]);

  /**
   * Save the notes of tabs that are about to close, as Ctrl+S saves a note:
   * a table of contents is brought up to date, the version on disk is kept
   * for File Recovery, and "sync on save" runs once. The tabs are read again
   * here, since an autosave may have written them while the dialog was open.
   * True when every one of them was written. With `waitForSync` (the app is
   * closing) "sync on save" is waited for, so it is not cut off. `stopped`
   * is what the status bar says did not happen when a note was not saved.
   */
  const saveTabsBeforeClose = useCallback(async (paths: string[], waitForSync = false, startSync = true, stopped = ", so nothing was closed"): Promise<boolean> => {
    if (!window.electronAPI) return false;
    // What went to disk, and the text the tab holds now (with a fresh table of contents).
    const written = new Map<string, { text: string; content: string }>();
    // A conflict is marked only on a tab that still has the base the write was checked against.
    const conflicts = new Map<string, string>();
    const notSaved: string[] = [];
    const when = new Date();
    for (const path of paths) {
      const tab = tabsRef.current.find((t) => t.filePath === path);
      if (!tab || !isTabDirty(tab)) continue;
      // Canvases and the like save themselves; one with changes left is not written here.
      if (tab.kind) {
        notSaved.push(tabFileName(tab));
        continue;
      }
      const content = stampedForSave(
        tab,
        hasTocBlock(tab.content) && !isHtmlFile(tab.filePath) ? updateTocBlocks(tab.content) : tab.content,
        dateStampOf(settingsRef.current),
        when,
        activeVault
      );
      if (tab.externalConflict && !(await confirmOverwrite(tab))) {
        notSaved.push(tabFileName(tab));
        continue;
      }
      if (activeVault && inVault(activeVault, tab.filePath)) {
        try {
          const before = tab.externalConflict ? await window.electronAPI.readFile(tab.filePath) : tab.savedContent;
          if (before !== null) await saveSnapshot(activeVault.path, tab.filePath, before);
        } catch {}
      }
      const text = textForDisk(tab, content);
      const result = tab.externalConflict
        ? { status: await writeNote(tab.filePath, text) ? "written" : "error" }
        : await writeTabGuarded(tab, content);
      if (result.status === "written") {
        written.set(tab.filePath, { text, content });
      } else {
        if (result.status === "conflict") conflicts.set(tab.filePath, tab.savedContent);
        notSaved.push(tabFileName(tab));
      }
    }
    if (written.size > 0 || conflicts.size > 0) {
      setTabs((prev) => prev.map((t) =>
        written.has(t.filePath)
          ? { ...t, content: written.get(t.filePath)!.content, savedContent: written.get(t.filePath)!.text, externalConflict: false }
          : conflicts.get(t.filePath) === t.savedContent ? { ...t, externalConflict: true } : t
      ));
    }
    const now = settingsRef.current;
    const syncNow = startSync && written.size > 0 && now.syncOnSave && autoSyncApplies(activeVault?.gitRemote, now.extraSyncProvider);
    if (notSaved.length > 0) {
      if (syncNow) void performSyncRef.current();
      showStatusNote(`${notSaved.join(", ")} ${notSaved.length === 1 ? "was" : "were"} not saved${stopped}`);
      return false;
    }
    if (syncNow && waitForSync) {
      showStatusNote("Syncing before closing…");
      try {
        await performSyncRef.current();
      } catch {}
    } else if (syncNow) {
      void performSyncRef.current();
    }
    return true;
  }, [activeVault, showStatusNote]);

  /** Before tabs close: true when they may close. Unsaved notes are saved first, or dropped, as the user picks. */
  const settleUnsavedTabs = useCallback(async (closing: TabState[]): Promise<boolean> => {
    const dirty = closing.filter(isTabDirty);
    if (dirty.length === 0) return true;
    const choice = await askAboutUnsaved(dirty);
    if (choice === "cancel") return false;
    if (choice === "confirm") return true;
    return saveTabsBeforeClose(closing.map((t) => t.filePath));
  }, [saveTabsBeforeClose]);
  useEffect(() => {
    settleUnsavedTabsRef.current = settleUnsavedTabs;
    saveBeforeReplaceRef.current = (paths) => saveTabsBeforeClose(paths);
  }, [settleUnsavedTabs, saveTabsBeforeClose]);

  // Closing the window asks about unsaved notes the way closing their tabs
  // does (issue 79): Save (and "sync on save", waited for), Discard Changes,
  // or Cancel, which keeps the app open. Up to 3.4.0 the window closed and
  // the edits were lost. Every open tab counts, pinned ones too.
  // A middle click on a tab (or anywhere else) pastes nowhere but where it is clicked.
  useEffect(() => guardMiddleClickPaste(window), []);
  const saveTabsBeforeCloseRef = useRef(saveTabsBeforeClose);
  useEffect(() => {
    saveTabsBeforeCloseRef.current = saveTabsBeforeClose;
  }, [saveTabsBeforeClose]);
  /** Before Noteriv closes or restarts for an update: true when it may. */
  const settleBeforeQuit = useCallback(async (): Promise<boolean> => {
    const dirty = tabsRef.current.filter(isTabDirty);
    if (dirty.length === 0) return true;
    const choice = await askAboutUnsaved(dirty);
    if (choice === "cancel") return false;
    if (choice === "confirm") return true;
    return saveTabsBeforeCloseRef.current(tabsRef.current.map((t) => t.filePath), true);
  }, []);
  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onWindowCloseRequested || !api.windowCloseNow) return;
    let asking = false;
    return api.onWindowCloseRequested(async () => {
      if (asking) return;
      asking = true;
      try {
        if (await settleBeforeQuit()) await api.windowCloseNow?.();
      } finally {
        asking = false;
      }
    });
  }, [settleBeforeQuit]);

  // Tabs closed in this vault, for Undo Close Tab (issue 107). Each keeps
  // its place in the strip; another vault starts with none.
  const closedTabsRef = useRef<ClosedTab[]>([]);
  useEffect(() => {
    closedTabsRef.current = [];
  }, [activeVault?.path]);
  const rememberClosing = useCallback((paths: string[]) => {
    const all = tabsRef.current;
    const closing = paths
      .map((filePath) => ({ filePath, index: all.findIndex((t) => t.filePath === filePath) }))
      .filter((tab) => tab.index >= 0);
    closedTabsRef.current = rememberClosedTabs(closedTabsRef.current, closing);
  }, []);

  const closeTab = useCallback(async (filePath: string) => {
    if (pinnedTabs.has(filePath)) return;
    const tab = tabsRef.current.find((t) => t.filePath === filePath);
    if (tab && !(await settleUnsavedTabs([tab]))) return;
    rememberClosing([filePath]);
    removeTab(filePath);
  }, [pinnedTabs, removeTab, settleUnsavedTabs, rememberClosing]);

  const handleTogglePin = useCallback((filePath: string) => {
    setPinnedTabs((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) {
        next.delete(filePath);
      } else {
        next.add(filePath);
      }
      return next;
    });
  }, []);

  const reorderTabs = useCallback((from: number, to: number) => {
    setTabs((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }, []);

  const handleFileDelete = useCallback((filePath: string) => {
    // Close tab if the deleted file (or a file inside a deleted folder) is open
    // The file itself, or anything inside it when it is a folder: not a
    // neighbour whose name merely starts the same way.
    const gone = (path: string) =>
      path === filePath || path.startsWith(`${filePath}/`) || path.startsWith(`${filePath}\\`);
    setBookmarks((b) => removeBookmarkPaths(b, filePath));
    if (activeVault) changePins((notes) => removePinned(notes, filePath, activeVault.path));
    setTabs((prev) => {
      const next = prev.filter((t) => !gone(t.filePath));
      if (activeTab && gone(activeTab)) {
        const idx = prev.findIndex((t) => t.filePath === activeTab);
        const newIdx = Math.min(idx, next.length - 1);
        setActiveTab(next[newIdx]?.filePath || null);
      }
      return next;
    });
  }, [activeTab, activeVault, changePins]);

  const handleFileRename = useCallback((oldPath: string, newPath: string) => {
    for (const places of Object.values(readingPlaces)) places.rename(oldPath, newPath);
    // Update any open tabs that reference the old path: the file itself,
    // or the files inside it when a folder was renamed.
    setTabs((prev) =>
      prev.map((t) => {
        const moved = pathAfterRename(t.filePath, oldPath, newPath);
        return moved === t.filePath ? t : { ...t, filePath: moved };
      })
    );
    // From the current value, not this render's: a folder and its note are
    // renamed one after the other (issue 82).
    setActiveTab((current) => (current ? pathAfterRename(current, oldPath, newPath) : current));
    setBookmarks((b) => renameBookmarkPaths(b, oldPath, newPath));
    if (!activeVault) return;
    renameRecentFiles(localStorage, activeVault.path, oldPath, newPath);
    changePins((notes) => renamePinned(notes, oldPath, newPath, activeVault.path));
  }, [activeVault, readingPlaces, changePins]);

  // A tab that was closed is forgotten: opened again, its note starts at the top.
  useEffect(() => {
    const open = tabs.map((t) => t.filePath);
    for (const places of Object.values(readingPlaces)) places.keepOnly(open);
  }, [tabs, readingPlaces]);

  // Whatever way a file came to the front, it is one of the last ones opened.
  useEffect(() => {
    if (activeVault && activeTab) rememberFile(localStorage, activeVault.path, activeTab);
  }, [activeVault, activeTab]);

  // Renames and moves run one at a time: each reads the open tabs and scans
  // the vault, and dragging several files to a folder starts one per file.
  const renameQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  /** What was said about links after the last rename, for a move to say with its own. */
  const linksNoteRef = useRef("");

  // Rename or move a file or folder. With "Update links on rename" on, the
  // links to it are rewritten in every note, and the open tabs are brought
  // in step: their unsaved edits are kept and get the same link changes.
  const renamePath = useCallback((oldPath: string, newPath: string): Promise<boolean> => {
    const run = async (): Promise<boolean> => {
      if (!window.electronAPI) return false;
      const vaultPath = activeVault?.path;
      if (!settings.updateLinksOnRename || !vaultPath) {
        const renamed = await window.electronAPI.rename(oldPath, newPath);
        if (!renamed) showStatusNote("That could not be done. Something with that name may be there already.");
        return renamed;
      }

      // The tabs as they are now, after any rename that ran before this one.
      const openTabs = await new Promise<TabState[]>((resolve) => {
        setTabs((prev) => {
          resolve(prev);
          return prev;
        });
      });
      const sent = new Map<string, string | undefined>();
      const open = openTabs
        .filter((t) => !t.kind)
        .map((t) => {
          const unsaved = isTabDirty(t) ? t.content : null;
          sent.set(t.filePath, unsaved ?? undefined);
          return { path: t.filePath, unsaved };
        });

      const result = await window.electronAPI.renameUpdatingLinks(vaultPath, oldPath, newPath, open);
      if (!result.ok) {
        if (result.error) showStatusNote(result.error);
        return false;
      }

      // Keyed by the paths the tabs had when they were sent; the caller
      // moves the renamed tab to its new path after this.
      const updates = new Map(result.open.map((u) => [u.path, u]));
      if (updates.size > 0) {
        setTabs((prev) =>
          prev.map((t) => {
            const update = updates.get(t.filePath);
            if (!update || t.kind) return t;
            return { ...t, ...updateOpenNote(t, update, sent.get(t.filePath)), externalConflict: false };
          })
        );
      }
      const message = linkUpdateMessage(result);
      linksNoteRef.current = message ?? "";
      if (message) showStatusNote(message);
      return true;
    };
    const next = renameQueueRef.current.then(run, run);
    renameQueueRef.current = next.catch(() => undefined);
    return next;
  }, [activeVault, settings.updateLinksOnRename, showStatusNote]);

  const handleRenameCurrentFile = useCallback(async (newName: string) => {
    if (!window.electronAPI || !currentTab) return;
    const oldPath = currentTab.filePath;
    const dir = parentFolderOf(oldPath);
    const oldFileName = fileNameOf(oldPath);
    const ext = oldFileName.match(/\.(md|markdown)$/i)?.[0] || ".md";
    const newFileName = newName + ext;
    if (newFileName === oldFileName) return;
    const newPath = childPath(dir, newFileName);
    const success = await renamePath(oldPath, newPath);
    if (success) {
      handleFileRename(oldPath, newPath);
      // Update file order
      setFileOrder((prev) => {
        if (!prev[dir]) return prev;
        const updated = prev[dir].map((n) => n === oldFileName ? newFileName : n);
        return { ...prev, [dir]: updated };
      });
      setSidebarRefresh((k) => k + 1);
    }
  }, [currentTab, handleFileRename, renamePath]);

  const handleMoveFile = useCallback(async (sourcePath: string, destDir: string) => {
    if (!window.electronAPI) return false;
    const name = fileNameOf(sourcePath);
    const newPath = childPath(destDir, name);
    if (newPath === sourcePath) return false;
    const success = await renamePath(sourcePath, newPath);
    if (success) {
      handleFileRename(sourcePath, newPath);
    }
    return success;
  }, [handleFileRename, renamePath]);

  /** Files and folders that wait for the folder they are to be moved to (issue 178). */
  const [toMove, setToMove] = useState<string[] | null>(null);
  const moveToFolder = useCallback(async (paths: string[], folder: string) => {
    let moved = 0;
    const failed: string[] = [];
    linksNoteRef.current = "";
    for (const path of movedInto(paths, folder)) {
      if (await handleMoveFile(path, folder)) moved++;
      else failed.push(fileNameOf(path));
    }
    setSidebarRefresh((k) => k + 1);
    const name = folder === activeVault?.path ? activeVault.name : fileNameOf(folder);
    showStatusNote(movedMessage(moved, failed, name, moved === 1 ? linksNoteRef.current : ""));
    return moved;
  }, [handleMoveFile, activeVault, showStatusNote]);

  const handleContentChange = useCallback((newContent: string) => {
    if (!activeTab) return;
    setTabs((prev) =>
      prev.map((t) =>
        t.filePath === activeTab ? { ...t, content: newContent } : t
      )
    );
  }, [activeTab]);

  // A change to the open note made outside the editor (the properties
  // editor, a Link button). It goes through the editor as an ordinary edit of
  // just the part that differs, so it can be undone and the cursor, the
  // scroll position and the folds stay where they are. Handing the editor a
  // whole new text instead would reset all of that.
  const applyTextEdit = useCallback((next: string) => {
    const view = shownMode === "view" ? null : editorViewRef.current;
    const current = view?.state.doc.toString();
    // An editor that is gone takes a change and passes it on to nobody.
    if (!view || !view.dom.isConnected || current !== contentRef.current || current === undefined) {
      handleContentChange(next);
      return;
    }
    const change = changeBetween(current, next);
    if (change) view.dispatch({ changes: change });
  }, [handleContentChange, shownMode]);
  // A checkbox ticked in the finished half of the Split view. It is made in
  // the text beside it, like anything typed there. Text typed in the same
  // moment has not reached this half yet: then nothing is changed, and the
  // half is brought up to date.
  const handlePreviewChange = useCallback((next: string, before: string) => {
    const view = editorViewRef.current;
    if (!view || !view.dom.isConnected || view.state.doc.toString() !== before) return;
    const change = changeBetween(before, next);
    if (change) view.dispatch({ changes: change });
  }, []);
  useEffect(() => {
    applyTextEditRef.current = applyTextEdit;
  }, [applyTextEdit]);

  // Put an older version in the note's place. The text that was there goes to
  // the list of versions first: autosave writes over it within seconds, and
  // undo is gone once another tab is opened.
  const restoreText = useCallback(async (next: string) => {
    if (!currentTab || currentTab.kind) return;
    const path = currentTab.filePath;
    if (activeVault && inVault(activeVault, path)) {
      const shown = isTabDirty(currentTab) ? textForDisk(currentTab, currentTab.content) : currentTab.savedContent;
      try {
        await snapshotBeforeRestore(activeVault.path, path, currentTab.savedContent, shown);
      } catch {}
      if (activeTabRef.current !== path) return;
    }
    applyTextEdit(next);
  }, [currentTab, activeVault, applyTextEdit]);

  // Turn the open note's text around: its `direction` property says which way it runs (issue 145).
  const toggleTextDirection = useCallback(() => {
    const path = currentTab && !currentTab.kind && !isBoardContent(content) ? currentTab.filePath : "";
    if (!canHoldFavorite(path)) {
      showStatusNote("Open a note to change its text direction.");
      return;
    }
    if (hasInvalidProperties(content)) {
      showStatusNote(`The properties of ${fileNameOf(path)} could not be read, so its direction was not set.`);
      return;
    }
    const written = readProperties(content).find((p) => p.key === DIRECTION_PROPERTY)?.value;
    if (written !== undefined && written !== null && written !== "" && !/^\s*(ltr|rtl)\s*$/i.test(String(written))) {
      showStatusNote(`This note's direction property says something else (${String(written)}), so it was left as it is.`);
      return;
    }
    const next = noteDirection(content) === "rtl" ? "ltr" : "rtl";
    applyTextEdit(setProperty(content, DIRECTION_PROPERTY, next));
    showStatusNote(next === "rtl" ? "This note runs right to left" : "This note runs left to right");
  }, [currentTab, content, applyTextEdit, showStatusNote]);

  const handleSplitContentChange = useCallback((newContent: string) => {
    if (!splitTab) return;
    setTabs((prev) =>
      prev.map((t) =>
        t.filePath === splitTab ? { ...t, content: newContent } : t
      )
    );
  }, [splitTab]);

  const handleSplitRight = useCallback((filePath: string) => {
    if (tabKindOf(filePath)) {
      showStatusNote("Only notes and boards can be shown in a split.");
      return;
    }
    setSplitTab(filePath);
  }, [showStatusNote]);

  // "Open to the Side" in a note's menu (issue 110): the note in the split
  // pane, beside the one in front, which stays where it is. The pane shows one
  // of the open tabs, so the note gets a tab, without going to it.
  const openToSide = useCallback(async (filePath: string) => {
    if (!window.electronAPI) return;
    if (tabKindOf(filePath)) {
      void openFile(filePath, { newTab: true });
      return;
    }
    // The split sits beside a note. With nothing open, or a drawing, a PDF or
    // the web reader in front, the note opens as any other does.
    const inFront = tabsRef.current.find((t) => t.filePath === activeTabRef.current);
    if (!inFront || inFront.kind || webReaderUrl !== null) {
      void openFile(filePath, { newTab: true });
      return;
    }
    if (!tabsRef.current.some((t) => t.filePath === filePath)) {
      const content = await window.electronAPI.readFile(filePath);
      if (content === null) {
        showStatusNote(`"${fileNameOf(filePath)}" could not be opened.`);
        return;
      }
      setTabs((prev) => (prev.some((t) => t.filePath === filePath) ? prev : [...prev, { filePath, content, savedContent: content }]));
    }
    setSplitTab(filePath);
  }, [openFile, showStatusNote, webReaderUrl]);

  // "Export as .zip" (issue 112): a folder, the whole vault, or a note with
  // the files it embeds. The archive is made from the files on disk, so what
  // is not saved yet is settled first: auto-save saves it, as it would in a
  // moment anyway, and without auto-save the user is asked.
  const exportZip = useCallback(async (path: string, isDirectory: boolean) => {
    const api = window.electronAPI;
    if (!api?.exportZip || !api.saveZipDialog || !activeVault) return;
    const name = isDirectory ? fileNameOf(path) || activeVault.name : noteTitleOf(path);
    const save = (some: TabState[]) =>
      saveTabsBeforeClose(some.map((t) => t.filePath), false, true, ", so nothing was exported");
    const unsaved = tabsRef.current.filter((t) => !t.kind && isTabDirty(t));
    const autoSaves = settingsRef.current.autoSaveInterval > 0;
    // All of them: which notes a note embeds is not known here.
    const ready = autoSaves ? unsaved.filter((t) => !t.externalConflict) : [];
    if (ready.length > 0 && !(await save(ready))) return;
    const asked = unsaved.filter((t) =>
      !ready.includes(t) && (isDirectory ? isInsideFolder(t.filePath, path) : t.filePath === path));
    if (asked.length > 0) {
      const one = asked.length === 1;
      const choice = await choiceDialog({
        title: one ? `Save "${tabFileName(asked[0])}" before exporting?` : `Save ${asked.length} notes before exporting?`,
        message: one
          ? "It has changes that are not saved. Without saving, the archive gets the version on disk."
          : `${asked.map(tabFileName).join(", ")} have changes that are not saved. Without saving, the archive gets the versions on disk.`,
        confirmLabel: "Export Without Saving",
        extraLabel: one ? "Save" : "Save All",
      });
      if (choice === "cancel") return;
      if (choice === "extra" && !(await save(asked))) return;
    }
    const dest = await api.saveZipDialog(`${name}.zip`);
    if (!dest) return;
    showStatusNote(`Exporting "${name}"…`);
    try {
      const result = await api.exportZip(activeVault.path, path, dest);
      if (!result.ok) {
        showStatusNote(`"${name}" was not exported. ${result.error ?? ""}`.trim());
        return;
      }
      const left = result.leftOut;
      const leftNote = left.length > 0
        ? ` Left out, could not be read: ${left.slice(0, 3).join(", ")}${left.length > 3 ? ` and ${left.length - 3} more` : ""}.`
        : "";
      showStatusNote(`Exported ${result.files} ${result.files === 1 ? "file" : "files"} to ${fileNameOf(dest)}.${leftNote}`);
    } catch (e) {
      showStatusNote(`"${name}" was not exported: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [activeVault, saveTabsBeforeClose, showStatusNote]);

  const handleCloseSplit = useCallback(() => {
    splitEditorViewRef.current = null;
    setSplitTab(null);
  }, []);

  const openKnowledgeIngest = useCallback((source: KnowledgeSourcePreset | null = null) => {
    setKnowledgeSource(source);
    setShowKnowledgeIngest(true);
  }, []);

  const handleAnalyzeSidebarNote = useCallback(async (filePath: string) => {
    if (!activeVault || !window.electronAPI) return;
    const normalizedPath = pathIdentity(filePath, platform);
    const openTab = tabs.find((tab) => (
      !tab.kind && pathIdentity(tab.filePath, platform) === normalizedPath
    ));
    const noteContent = openTab?.content ?? await window.electronAPI.readFile(filePath);
    if (noteContent === null) return;
    openKnowledgeIngest({
      type: "note",
      title: filePath.split(/[\\/]/).pop()?.replace(/\.(md|markdown)$/i, "") || "Untitled note",
      content: noteContent,
      sourceVaultId: activeVault.id,
      sourcePath: relativePathFromVault(activeVault.path, filePath) || undefined,
    });
  }, [activeVault, openKnowledgeIngest, platform, tabs]);

  const isKnowledgeTargetDirty = useCallback((absolutePath: string) => {
    const normalizedTarget = pathIdentity(absolutePath, platform);
    return tabsRef.current.some((tab) => (
      isTabDirty(tab)
      && pathIdentity(tab.filePath, platform) === normalizedTarget
    ));
  }, [platform]);

  const handleKnowledgeApplied = useCallback(async (changedFiles: string[], destinationVaultId: string) => {
    if (!window.electronAPI || changedFiles.length === 0) return;
    if (destinationVaultId !== activeVault?.id) {
      const switched = await handleSwitchVault(destinationVaultId);
      if (!switched) {
        throw new Error("The change was applied, but Noteriv could not switch to the destination vault because an open note could not be saved.");
      }
      setShowKnowledgeIngest(false);
      setKnowledgeSource(null);
      setSidebarRefresh((key) => key + 1);
      await openFile(changedFiles[0]);
      return;
    }
    const dirtyTarget = changedFiles.find(isKnowledgeTargetDirty);
    if (dirtyTarget) {
      setSidebarRefresh((key) => key + 1);
      throw new Error("The change was applied on disk, but the destination editor changed during Apply. Its unsaved buffer was preserved; review it before saving.");
    }
    const refreshed = await Promise.all(changedFiles.map(async (filePath) => ({
      filePath,
      content: await window.electronAPI.readFile(filePath),
    })));
    setTabs((previous) => previous.map((tab) => {
      const tabIdentity = pathIdentity(tab.filePath, platform);
      const match = refreshed.find((item) => (
        pathIdentity(item.filePath, platform) === tabIdentity && item.content !== null
      ));
      return match && !isTabDirty(tab)
        ? { ...tab, content: match.content!, savedContent: match.content! }
        : tab;
    }));
    setSidebarRefresh((key) => key + 1);
    setShowKnowledgeIngest(false);
    setKnowledgeSource(null);
    const existingTab = tabsRef.current.find((tab) => (
      pathIdentity(tab.filePath, platform) === pathIdentity(changedFiles[0], platform)
    ));
    await openFile(existingTab?.filePath || changedFiles[0]);
  }, [activeVault?.id, handleSwitchVault, isKnowledgeTargetDirty, openFile, platform]);

  const handleEditorContextMenu = (e: React.MouseEvent) => {
    // Only show on right-click in the editor area, not on interactive elements
    const target = e.target as HTMLElement;
    if (target.closest(".md-checkbox") || target.closest(".md-table-checkbox") || target.closest("button") || target.closest("a")) return;
    e.preventDefault();
    // Every row of the menu is about the open file (issue 120).
    if (!activeTab) return;
    const panel = target.closest(".split-pane-panel");
    const panels = panel?.parentElement
      ? Array.from(panel.parentElement.children).filter((child) => child.classList.contains("split-pane-panel"))
      : [];
    const source = panels[1] === panel ? "split" : "main";
    const preview = source === "split" && previewShown;
    const sourceTab = source === "split" && !preview ? splitTabState : currentTab;
    const sourceUsesEditor = Boolean(
      sourceTab
      && !sourceTab.kind
      && !isBoardFile(sourceTab.filePath)
      && !isBoardContent(sourceTab.content)
    );
    const sourceIsHtml = Boolean(sourceTab && isHtmlFile(sourceTab.filePath));
    const sourceMode = sourceIsHtml ? htmlMode : preview ? "view" : source === "split" ? sideMode : viewMode;
    const sourceView = sourceUsesEditor && sourceMode !== "view"
      ? source === "split" ? splitEditorViewRef.current : editorViewRef.current
      : null;
    const readView = sourceUsesEditor && !sourceIsHtml && sourceMode === "view"
      ? source === "split" && !preview ? splitReadViewRef.current : readViewRef.current
      : null;
    const noteTitle = sourceTab?.filePath.split(/[\\/]/).pop()?.replace(/\.(md|markdown)$/i, "") || "Untitled note";
    const sourcePath = sourceTab && activeVault
      ? relativePathFromVault(activeVault.path, sourceTab.filePath) || undefined
      : undefined;
    const noteSource = sourceTab && !sourceTab.kind ? {
      type: "note" as const,
      title: noteTitle,
      content: sourceTab.content,
      sourceVaultId: activeVault?.id,
      sourcePath,
    } : null;
    const selection = sourceView?.state.selection.main;
    const selectedText = selection && sourceView
      ? sourceView.state.doc.sliceString(selection.from, selection.to)
      : "";
    const selectionSource = selectedText.trim() && sourceTab && !sourceTab.kind ? {
      type: "selection" as const,
      title: `${noteTitle} selection`,
      content: selectedText,
      sourceVaultId: activeVault?.id,
      sourcePath,
    } : null;
    setEditorContextMenu({
      x: e.clientX,
      y: e.clientY,
      hasSelection: Boolean(selectionSource),
      noteSource,
      selectionSource,
      view: sourceView,
      readView,
      readSelection: readView && readingSelection(readView),
    });
  };

  const getEditorContextMenuItems = (): ContextMenuItem[] => {
    if (!activeTab) return [];
    const currentFileMode = fileViewModes[activeTab];
    const view = editorContextMenu?.view ?? null;
    const readView = editorContextMenu?.readView ?? null;
    const readSelection = editorContextMenu?.readSelection ?? null;
    const somethingSelected = Boolean(view && view.state.selection.ranges.some((range) => !range.empty));
    const canEdit = Boolean(view && !view.state.readOnly);
    const mod = platform === "darwin" ? "Cmd" : "Ctrl";
    // A picture, a canvas and the like have no modes, cannot be shown to the
    // side and hold no text of the app's own.
    const isText = !currentTab?.kind;
    const setDefaultMode = (mode: ViewMode) => {
      setFileViewModes((prev) => ({ ...prev, [activeTab]: mode }));
      changeShownMode(mode);
    };
    const textItems: ContextMenuItem[] = view ? [
      { label: "Cut", shortcut: `${mod}+X`, disabled: !somethingSelected || !canEdit, onClick: () => { void copySelection(view, true); } },
      { label: "Copy", shortcut: `${mod}+C`, disabled: !somethingSelected, onClick: () => { void copySelection(view, false); } },
      {
        label: "Paste",
        shortcut: `${mod}+V`,
        disabled: !canEdit,
        onClick: () => {
          void pasteText(view).then((result) => {
            if (result === "refused") showStatusNote(`Could not read the clipboard from the menu here. Press ${mod}+V to paste.`);
            if (result === "picture") showStatusNote(`The clipboard holds a picture. Press ${mod}+V to paste it.`);
          });
        },
      },
      { label: "Delete", disabled: !somethingSelected || !canEdit, onClick: () => deleteSelection(view) },
      { label: "", separator: true, onClick: () => {} },
      {
        label: "Highlight…",
        disabled: !canEdit,
        // The right-click has put the cursor where it was made (unless it was
        // in the selection), and Live mode has shown that line as written since,
        // so the click's place on screen no longer says where it was made.
        onClick: () => showHighlightPalette(view, { left: editorContextMenu?.x ?? 0, top: editorContextMenu?.y ?? 0 }),
      },
      { label: "", separator: true, onClick: () => {} },
      { label: "Select All", shortcut: `${mod}+A`, onClick: () => selectWholeNote(view) },
      { label: "", separator: true, onClick: () => {} },
    ] : readView ? [
      // View mode is for reading, so only what does not change the note (issue 108).
      {
        label: "Copy",
        shortcut: `${mod}+C`,
        disabled: !readSelection?.text,
        onClick: () => {
          if (!readSelection) return;
          // Words picked out inside a drawn part are the page's own selection,
          // which giving the editor the focus back would drop.
          void writeClipboard(readSelection.text).then(() => { if (!readSelection.inPart) readView.focus(); });
        },
      },
      { label: "Select All", shortcut: `${mod}+A`, onClick: () => selectWholeNote(readView) },
      { label: "", separator: true, onClick: () => {} },
    ] : [];
    const items: ContextMenuItem[] = [
      ...textItems,
      ...(isText ? [
        ...(["live", "view", "source", "split", "mindmap"] as const).filter((mode) => (
          mode === "live" ? !htmlTab : mode === "split" || mode === "mindmap" ? !htmlTab && !boardTab : true
        )).map((mode) => ({
          label: `Default Mode: ${VIEW_MODE_NAMES[mode]}${currentFileMode === mode ? " ✓" : ""}`,
          onClick: () => setDefaultMode(mode),
        })),
        {
          label: "Clear Default Mode",
          onClick: () => {
            setFileViewModes((prev) => {
              const next = { ...prev };
              delete next[activeTab];
              return next;
            });
          },
        },
        { label: "", separator: true, onClick: () => {} },
        {
          label: "Open in Split",
          onClick: () => handleSplitRight(activeTab),
        },
        { label: "", separator: true, onClick: () => {} },
        {
          label: "Analyze for Knowledge Base",
          onClick: () => {
            if (editorContextMenu?.noteSource) openKnowledgeIngest(editorContextMenu.noteSource);
          },
        },
      ] : []),
      ...(editorContextMenu?.hasSelection ? [{
        label: "Add Selection to Knowledge Base",
        onClick: () => {
          if (editorContextMenu.selectionSource) openKnowledgeIngest(editorContextMenu.selectionSource);
        },
      }] : []),
      { label: "", separator: true, onClick: () => {} },
      ...(isText && !htmlTab ? [{
        label: focusMode ? "Exit Focus Mode" : "Focus Mode",
        onClick: () => setFocusMode((f) => !f),
      }] : []),
      {
        label: zenMode ? "Exit Zen Mode" : "Zen Mode",
        onClick: () => setZenMode((z) => !z),
      },
    ];
    return items;
  };

  const handleSave = useCallback(async () => {
    // Typing in the split pane: that note is the one to save. Up to 4.4.0 it
    // was the one on the left, and the note being edited stayed unsaved.
    if (splitTabState && splitPaneRef.current?.contains(document.activeElement)) {
      await saveTabsBeforeClose([splitTabState.filePath], false, true, "");
      return;
    }
    // A drawing, a canvas and the like save themselves; their tab has no
    // text. Up to 4.4.0 this took the empty text for a note that had changed
    // on disk, and a second Ctrl+S offered to write it over the file.
    if (!window.electronAPI || !currentTab || currentTab.kind) return;

    // Auto-update TOC blocks before saving
    let contentToSave = currentTab.content;
    if (hasTocBlock(contentToSave) && !htmlTab) {
      contentToSave = updateTocBlocks(contentToSave);
      if (contentToSave !== currentTab.content) {
        handleContentChange(contentToSave);
      }
    }

    const overwriteConflict = currentTab.externalConflict
      ? await confirmOverwrite(currentTab)
      : false;
    if (currentTab.externalConflict && !overwriteConflict) return;

    // Save the current disk version for recovery before replacing it.
    if (activeVault && inVault(activeVault, currentTab.filePath)) {
      try {
        const snapshotContent = currentTab.externalConflict
          ? await window.electronAPI.readFile(currentTab.filePath)
          : currentTab.savedContent;
        if (snapshotContent !== null) {
          await saveSnapshot(activeVault.path, currentTab.filePath, snapshotContent);
        }
      } catch {}
    }
    const when = new Date();
    const stamped = stampedForSave(currentTab, contentToSave, dateStamp, when, activeVault);
    // What goes to disk has the file's own line endings, and that is what
    // the tab is saved as.
    const written = textForDisk(currentTab, stamped);
    const result = overwriteConflict
      ? { status: await writeNote(currentTab.filePath, written) ? "written" : "error" }
      : await writeTabGuarded(currentTab, stamped);
    if (result.status === "written") {
      if (stamped !== contentToSave) showModifiedStamp(currentTab.filePath, when, dateStamp);
      setTabs((prev) =>
        prev.map((t) =>
          t.filePath === currentTab.filePath
            ? { ...t, savedContent: written, externalConflict: false }
            : t
        )
      );
      // Sync on save if enabled
      if (settings.syncOnSave && autoSyncApplies(activeVault?.gitRemote, settings.extraSyncProvider)) {
        performSync();
      }
    } else if (result.status === "conflict") {
      setTabs((prev) => prev.map((t) =>
        t.filePath === currentTab.filePath && t.savedContent === currentTab.savedContent
          ? { ...t, externalConflict: true }
          : t
      ));
    }
  }, [currentTab, splitTabState, saveTabsBeforeClose, settings.syncOnSave, settings.extraSyncProvider, dateStamp, activeVault, performSync, showModifiedStamp]);

  const handleSaveAs = useCallback(async () => {
    if (!window.electronAPI) return;
    // Their tab has no text to save: up to 4.4.0 this wrote an empty file.
    if (currentTab?.kind) {
      showStatusNote("Save As is for notes. Right-click the file in the file list and choose Duplicate for a copy.");
      return;
    }
    const defaultPath = currentTab?.filePath || (activeVault ? `${activeVault.path}/untitled.md` : "untitled.md");
    const filePath = await window.electronAPI.saveFileDialog(defaultPath);
    if (!filePath) return;

    const contentToSave = currentTab?.content || "";
    // The copy keeps the line endings of the note it is a copy of.
    const written = currentTab ? textForDisk(currentTab, contentToSave) : contentToSave;
    const success = await writeNote(filePath, written);
    if (success) {
      // Replace current tab or add new
      if (currentTab) {
        setTabs((prev) =>
          prev.map((t) =>
            t.filePath === currentTab.filePath
              ? { filePath, content: contentToSave, savedContent: written }
              : t
          )
        );
        setActiveTab(filePath);
      }
    }
  }, [currentTab, activeVault, showStatusNote]);

  // Create an empty note where the settings say new notes go, and open it.
  // `pickName` is given the names already in that folder.
  /**
   * Make a note and open it. `place` puts it in a folder of its own and
   * starts it with the text of a template; without it the note is empty and
   * goes where the settings put new notes.
   */
  const createNote = useCallback(async (
    pickName: (taken: (name: string) => boolean) => string,
    place?: { folder: string; template: string | null },
    how: OpenHow = {}
  ) => {
    if (!window.electronAPI || !activeVault) return;
    // Before the note is made: with the open note's changes kept, nothing is.
    const placement = await tabPlacement(how);
    if (placement.how === "cancel") return;
    const folder = place?.folder ?? newNoteFolder(activeVault.path, settings.newNoteLocation, settings.newNoteFolder, activeTab);
    await window.electronAPI.createDir(folder);
    const existing = new Set((await window.electronAPI.readDir(folder)).map((e) => nameKey(e.name)));
    const name = pickName((candidate) => existing.has(nameKey(`${candidate}.md`)));
    const filePath = childPath(folder, `${name}.md`);
    let text = "";
    if (place?.template) {
      const template = await window.electronAPI.readFile(place.template);
      if (template === null || template === undefined) {
        showStatusNote(`The template was not found: ${place.template.slice(activeVault.path.length + 1)}`);
      } else {
        text = fillTemplate(template, name);
      }
    }
    text = newNoteText(filePath, text, dateStamp);
    if (text) {
      if (!await window.electronAPI.writeFile(filePath, text)) return;
    } else {
      await window.electronAPI.createFile(filePath);
    }
    placeTab({ filePath, content: text, savedContent: text }, placement);
    editNewNote();
    placeCursorInNewNote(filePath, text);
    setSidebarRefresh((k) => k + 1);
  }, [activeVault, activeTab, settings.newNoteLocation, settings.newNoteFolder, dateStamp, showStatusNote, placeCursorInNewNote, tabPlacement, placeTab, editNewNote]);

  const handleNewFile = useCallback(
    (how?: OpenHow) =>
      createNote((taken) => {
        let name = "Untitled";
        for (let counter = 2; taken(name); counter++) name = `Untitled ${counter}`;
        return name;
      }, undefined, { newTab: how?.newTab === true }),
    [createNote]
  );

  // Folder notes being made right now, so that a second call while the first
  // is still writing (a rename box left by Escape that then loses focus) does
  // not make the note twice.
  const folderNotesBeingMade = useRef(new Set<string>());
  // A folder's note (issue 82): the note inside it named after it, made from
  // the folder note template. One that is there already is only opened.
  const createFolderNote = useCallback(async (folderPath: string, open: boolean): Promise<boolean> => {
    if (!window.electronAPI || !activeVault) return false;
    const filePath = folderNotePath(folderPath);
    const key = filePath.toLowerCase();
    if (folderNotesBeingMade.current.has(key)) return true;
    folderNotesBeingMade.current.add(key);
    try {
      const name = fileNameOf(filePath);
      // A folder that is gone (renamed meanwhile) gets no note: writing one
      // would make the folder again.
      const siblings = await window.electronAPI.readDir(parentFolderOf(folderPath)).catch(() => null);
      const folderName = fileNameOf(folderPath);
      if (!(siblings ?? []).some((e) => e.isDirectory && e.name === folderName)) return false;
      const listed = await window.electronAPI.readDir(folderPath).catch(() => null);
      const exists = (listed ?? []).some((e) => e.name.toLowerCase() === name.toLowerCase());
      if (!exists) {
        let text = "";
        const template = templatePath(activeVault.path, settings.folderNoteTemplate);
        if (template) {
          const content = await window.electronAPI.readFile(template);
          if (content === null || content === undefined) {
            showStatusNote(`The template was not found: ${template.slice(activeVault.path.length + 1)}`);
          } else {
            text = fillTemplate(content, noteTitleOf(filePath));
          }
        }
        text = newNoteText(filePath, text, dateStamp);
        const written = text ? await window.electronAPI.writeFile(filePath, text) : await window.electronAPI.createFile(filePath);
        if (!written) return false;
      }
      if (open) await openFile(filePath, { newNote: !exists });
      setSidebarRefresh((k) => k + 1);
      return true;
    } finally {
      folderNotesBeingMade.current.delete(key);
    }
  }, [activeVault, settings.folderNoteTemplate, dateStamp, showStatusNote, openFile]);

  useEffect(() => {
    openLinksInReaderRef.current = settings.openLinksInReader;
  }, [settings.openLinksInReader]);

  /** Writes a note where new notes go, under a name made from a title. Gives its path, or null when it was not written. */
  const writeTitledNote = useCallback(async (markdown: string, title: string, untitled: string): Promise<string | null> => {
    if (!window.electronAPI || !activeVault) return null;
    // The reader is shown over the open note, so "beside the open note" is beside that one.
    const folder = newNoteFolder(activeVault.path, settings.newNoteLocation, settings.newNoteFolder, activeTab);
    await window.electronAPI.createDir(folder);
    const existing = new Set((await window.electronAPI.readDir(folder)).map((e) => nameKey(e.name)));
    // A title is not always fit to be a file name.
    const name = freeNoteName(`${fileNameFromTitle(title, untitled)}.md`, (candidate) => existing.has(nameKey(candidate)));
    const filePath = childPath(folder, name);
    if (!await window.electronAPI.writeFile(filePath, newNoteText(filePath, markdown, dateStamp))) return null;
    invalidateVaultIndex();
    setSidebarRefresh((k) => k + 1);
    return filePath;
  }, [activeVault, activeTab, settings.newNoteLocation, settings.newNoteFolder, dateStamp]);

  /** Save a page from the reader as a note, under the page's title. */
  const saveWebPage = useCallback(async (markdown: string, title: string): Promise<boolean> => {
    const filePath = await writeTitledNote(markdown, title, "Web page");
    if (!filePath) return false;
    showStatusNote(`Saved the page as "${noteTitleOf(filePath)}"`);
    return true;
  }, [writeTitledNote, showStatusNote]);

  /** Save an answer from the AI chat as a note, and open it beside the notes that are open (issue 139). */
  const saveAiAnswer = useCallback(async (markdown: string, title: string): Promise<boolean> => {
    const filePath = await writeTitledNote(markdown, title, "AI answer").catch(() => null);
    if (!filePath) {
      showStatusNote("The answer could not be saved.");
      return false;
    }
    showStatusNote(`Saved the answer as "${noteTitleOf(filePath)}"`);
    await openFile(filePath, { newTab: true });
    return true;
  }, [writeTitledNote, showStatusNote, openFile]);

  // The open note in a window of its own. Moving it there closes its tab here.
  const openPopout = useCallback(async (move: boolean) => {
    if (!currentTab || currentTab.kind || !window.electronAPI) return;
    const filePath = currentTab.filePath;
    // The new window reads the file, so what is typed here has to be in it first.
    if (isTabDirty(currentTab) && !await saveDirtyTabs()) return;
    try {
      await window.electronAPI.openPopout(filePath);
      if (move) removeTab(filePath);
    } catch (err) {
      showStatusNote(typeof err === "string" ? err : "The window could not be opened.");
    }
  }, [currentTab, saveDirtyTabs, removeTab, showStatusNote]);

  // A base that lists every note, as somewhere to start from.
  const handleNewBase = useCallback(async () => {
    if (!window.electronAPI || !activeVault) return;
    const folder = newNoteFolder(activeVault.path, settings.newNoteLocation, settings.newNoteFolder, activeTab);
    await window.electronAPI.createDir(folder);
    const existing = new Set((await window.electronAPI.readDir(folder)).map((e) => nameKey(e.name)));
    let name = "Untitled";
    for (let counter = 2; existing.has(`${name}.base`.toLowerCase()); counter++) name = `Untitled ${counter}`;
    const filePath = childPath(folder, `${name}.base`);
    if (!await window.electronAPI.writeFile(filePath, NEW_BASE)) return;
    setTabs((prev) => [...prev, { filePath, content: "", savedContent: "", kind: "base" }]);
    setActiveTab(filePath);
    setSidebarRefresh((k) => k + 1);
  }, [activeVault, activeTab, settings.newNoteLocation, settings.newNoteFolder]);

  // A vault's folder and template for unique notes (issue 160). Right after a
  // switch the ones in hand are still the last vault's, so they are read.
  const ownUniqueNotes = vaultSync?.vaultId === activeVaultId ? vaultSync?.unique : undefined;
  const uniqueNotesOf = useCallback(async (vaultId: string | undefined): Promise<VaultUniqueNotes> => {
    if (ownUniqueNotes && vaultId === activeVaultId) return ownUniqueNotes;
    return vaultUniqueNotesFrom(await window.electronAPI.loadSettings(), vaultId);
  }, [ownUniqueNotes, activeVaultId]);

  // A note named by the time: a Zettelkasten-style id. The settings say how
  // the name is written, which folder it goes in and what text it starts with.
  const handleUniqueNote = useCallback(async () => {
    if (!activeVault) return;
    const own = await uniqueNotesOf(activeVault.id);
    return createNote((taken) => nextUniqueName(new Date(), settings.uniqueNoteFormat, taken), {
      folder: uniqueNoteFolder(
        activeVault.path,
        own.uniqueNoteFolder,
        settings.newNoteLocation,
        settings.newNoteFolder,
        activeTab
      ),
      template: templatePath(activeVault.path, own.uniqueNoteTemplate),
    });
  }, [
    createNote,
    uniqueNotesOf,
    activeVault,
    activeTab,
    settings.uniqueNoteFormat,
    settings.newNoteLocation,
    settings.newNoteFolder,
  ]);

  // Open the file list at a note: its folders first, then scroll to it.
  const revealInFileList = useCallback((filePath: string) => {
    const root = activeVault?.path;
    if (!root || !filePath.startsWith(root)) return;
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      let folder = filePath.slice(0, Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\")));
      while (folder.length > root.length) {
        next.add(folder);
        folder = folder.slice(0, Math.max(folder.lastIndexOf("/"), folder.lastIndexOf("\\")));
      }
      return next.size === prev.length ? prev : [...next];
    });
    setRevealFile({ path: filePath, tick: Date.now() });
  }, [activeVault]);

  // With "reveal the open note" on, the file list follows the open note.
  useEffect(() => {
    if (settings.autoRevealFile && activeTab) revealInFileList(activeTab);
  }, [settings.autoRevealFile, activeTab, revealInFileList]);

  // Settings that code outside React reads: see vault-prefs.ts.
  useEffect(() => {
    setVaultPrefs({ excludedFiles: settings.excludedFiles, attachmentFolder: settings.attachmentFolder });
  }, [settings.excludedFiles, settings.attachmentFolder]);

  // How a new link is written, for the code that writes one: see link-format.ts.
  useEffect(() => {
    setLinkPrefs({ linkFormat: settings.linkFormat, useWikilinks: settings.useWikilinks });
  }, [settings.linkFormat, settings.useWikilinks]);

  const handleNewFolder = useCallback(async () => {
    if (!window.electronAPI || !activeVault) return;
    // Find a unique folder name
    let name = "New Folder";
    let counter = 1;
    const existing = await window.electronAPI.readDir(activeVault.path);
    const existingNames = existing.map((e) => e.name);
    while (existingNames.includes(name)) {
      counter++;
      name = `New Folder ${counter}`;
    }
    const dirPath = `${activeVault.path}/${name}`;
    await window.electronAPI.createDir(dirPath);
    if (settings.folderNotes && settings.folderNoteAutoCreate) await createFolderNote(dirPath, false);
    setSidebarRefresh((k) => k + 1);
  }, [activeVault, settings.folderNotes, settings.folderNoteAutoCreate, createFolderNote]);

  const handleOpenFile = useCallback(async () => {
    if (!window.electronAPI) return;
    const result = await window.electronAPI.openFile();
    if (result) openFile(result.filePath);
  }, [openFile]);

  // ============================================================
  // Additional actions
  // ============================================================

  const handleCloseAllTabs = useCallback(async () => {
    const closing = tabsRef.current.filter((t) => !pinnedTabs.has(t.filePath));
    if (!(await settleUnsavedTabs(closing))) return;
    rememberClosing(closing.map((t) => t.filePath));
    setTabs((prev) => {
      const remaining = prev.filter((t) => pinnedTabs.has(t.filePath));
      if (activeTab && !pinnedTabs.has(activeTab)) {
        setActiveTab(remaining[0]?.filePath || null);
      }
      return remaining;
    });
  }, [pinnedTabs, activeTab, settleUnsavedTabs, rememberClosing]);

  const handleCloseOtherTabs = useCallback(async () => {
    if (!activeTab) return;
    const closing = tabsRef.current.filter((t) => t.filePath !== activeTab && !pinnedTabs.has(t.filePath));
    if (!(await settleUnsavedTabs(closing))) return;
    rememberClosing(closing.map((t) => t.filePath));
    setTabs((prev) => prev.filter((t) => t.filePath === activeTab || pinnedTabs.has(t.filePath)));
  }, [activeTab, pinnedTabs, settleUnsavedTabs, rememberClosing]);

  // Undo Close Tab (issue 107): the newest closed tab that is not open
  // again, back in its place. One whose file has gone since is passed over.
  const reopenClosedTab = useCallback(async () => {
    const vault = activeVault;
    if (!window.electronAPI || !vault) return;
    for (;;) {
      const open = new Set(tabsRef.current.map((t) => t.filePath));
      const { tab, rest } = takeClosedTab(closedTabsRef.current, (p) => open.has(p));
      closedTabsRef.current = rest;
      if (!tab) return;
      if (!tab.filePath.startsWith(`${vault.path}/`) && !tab.filePath.startsWith(`${vault.path}\\`)) continue;
      const { folder, name } = splitPath(tab.filePath);
      let entries: FileEntry[] = [];
      try {
        entries = await window.electronAPI.readDir(folder);
      } catch {}
      if (!entries.some((entry) => entry.name === name && !entry.isDirectory)) continue;
      await openFile(tab.filePath, { newTab: true, at: tab.index });
      return;
    }
  }, [activeVault, openFile]);

  const trashFromSidebarRef = useRef<(filePath: string) => Promise<void>>(async () => {});
  const handleDeleteFile = useCallback(async () => {
    if (!window.electronAPI || !currentTab || !activeVault) return;
    const name = currentTab.filePath.split(/[\\/]/).pop() || currentTab.filePath;
    const system = settings.deletedFiles === "system";
    const confirmed = await confirmDialog({
      title: system ? `Move "${name}" to the system trash?` : `Move "${name}" to Trash?`,
      message: system ? "You can put it back from your system's trash." : "You can restore it from the Trash for 30 days.",
      confirmLabel: "Move to Trash",
      danger: true,
    });
    if (!confirmed) return;
    // The same way out as a delete from the file list, so the setting holds here too.
    await trashFromSidebarRef.current(currentTab.filePath);
  }, [currentTab, activeVault, settings.deletedFiles]);

  const handleTrashFileFromSidebar = useCallback(async (filePath: string) => {
    if (!activeVault) return;
    // Edits still in the editor go with the note, or the folder it is in,
    // into the trash: closing its tab would otherwise drop them. Canvases and
    // boards save themselves. No sync is started for this save, so none runs
    // while the note is being moved.
    const inside = (path: string) =>
      path === filePath || path.startsWith(`${filePath}/`) || path.startsWith(`${filePath}\\`);
    const open = tabsRef.current.filter((t) => !t.kind && inside(t.filePath)).map((t) => t.filePath);
    if (open.length > 0 && !(await saveTabsBeforeClose(open, false, false))) return;
    let success = false;
    if (settings.deletedFiles === "system") {
      // The system's trash: the file can be put back from there, not from the app.
      try {
        await window.electronAPI.trashSystem(filePath);
        success = true;
      } catch (err) {
        showStatusNote(typeof err === "string" ? err : "The file could not be moved to the system trash.");
      }
    } else {
      success = await trashFile(activeVault.path, filePath);
      // A folder is moved whole or not at all, so nothing was lost.
      if (!success) showStatusNote(`"${fileNameOf(filePath)}" could not be moved to the Trash, so it was left where it is.`);
    }
    if (success) {
      handleFileDelete(filePath);
      setSidebarRefresh((k) => k + 1);
    }
  }, [activeVault, handleFileDelete, settings.deletedFiles, showStatusNote, saveTabsBeforeClose]);
  useEffect(() => {
    trashFromSidebarRef.current = handleTrashFileFromSidebar;
  }, [handleTrashFileFromSidebar]);

  // Through the window manager, as the View menu does, not the page's own
  // fullscreen call: the WebKitGTK inside the AppImage never went full
  // screen on that and aborted the app ten seconds later (issue 101).
  const handleToggleFullscreen = useCallback(() => {
    void window.electronAPI?.windowToggleFullscreen?.().catch(() => {});
  }, []);

  const handleZenMode = useCallback(() => {
    setZenMode((z) => !z);
    if (!zenMode) {
      setSidebarCollapsed(true);
    }
  }, [zenMode]);

  const handleEditorViewReady = useCallback((view: EditorView) => {
    editorViewRef.current = view;
    if (pendingJumpRef.current) setJumpTick((t) => t + 1);
  }, []);

  const handleReadViewReady = useCallback((view: EditorView) => {
    readViewRef.current = view;
    if (pendingJumpRef.current) setJumpTick((t) => t + 1);
  }, []);

  const handleMindmapReady = useCallback((map: MindmapHandle | null) => {
    mindmapRef.current = map;
    if (map && pendingJumpRef.current) setJumpTick((t) => t + 1);
  }, []);

  /** From a heading in the map to the same heading in the note, to write there. */
  const openNoteAtLine = useCallback((line: number) => {
    if (!activeTabRef.current) return;
    pendingJumpRef.current = { filePath: activeTabRef.current, line, expires: Date.now() + 3000 };
    setViewMode("live");
    setJumpTick((t) => t + 1);
  }, []);

  /** Opens a web or mail address. A web page can be read in the app when the user has chosen that. */
  const openWebAddress = useCallback((href: string) => {
    if (openLinksInReaderRef.current && /^https?:/i.test(href)) setWebReaderUrl(href);
    else void window.electronAPI?.openExternal(href);
  }, [setWebReaderUrl]);

  /**
   * Opens what a link inside the vault leads to. `markdownDest` is the
   * destination of a markdown link as it is written, and null for a wiki
   * link; `linkNote` is the note the link is written in.
   */
  const followVaultLink = useCallback((linkTarget: string, markdownDest: string | null, linkNote: string | null) => {
    if (!window.electronAPI) return;
    // A note opened by itself brings no access to the files beside it (issue 130).
    const outOfReach = "Noteriv can only read the file you opened. Open the linked one from your file manager.";
    if (!activeVault) {
      showStatusNote(outOfReach);
      return;
    }
    const vaultPath = activeVault.path;
    window.electronAPI.listAllFiles(vaultPath).then(async (files) => {
      // A markdown link, and a wiki link written as a path from its own
      // note ("./", "../"), lead somewhere that depends on that note.
      const placed = await linkPlace(vaultPath, files, linkNote, markdownDest, linkTarget);
      if (placed && !inVault(activeVault, placed.filePath) && await window.electronAPI.readFile(placed.filePath) === null) {
        showStatusNote(outOfReach);
        return;
      }
      if (placed) {
        if (placed.page) setPdfPageRequest({ filePath: placed.filePath, page: placed.page, tick: Date.now() });
        pendingJumpRef.current = placed.anchor
          ? { filePath: placed.filePath, anchor: placed.anchor, expires: Date.now() + 3000 }
          : null;
        openFile(placed.filePath);
        if (placed.anchor) setJumpTick((t) => t + 1);
      }
      if (placed || markdownDest !== null) return;

      // By name or by path inside the vault. Renaming a note rewrites the
      // links to it by the same rule, so the two stay in one place.
      const byName = (name: string) =>
        findLinkedNote(files, name) ??
        // Dataview results link by the note's full path.
        files.find((f) => linkKey(f.filePath) === linkKey(name));
      // A link may use one of a note's aliases. The index is only read
      // when the name itself matches nothing, so most clicks do not wait for it.
      const needsAliases =
        !byName(linkTarget) && !(linkTarget.includes("#") && byName(splitWikiTarget(linkTarget).file));
      const index = needsAliases ? await loadVaultIndex(vaultPath) : [];
      const findNote = (name: string) => byName(name) ?? findNoteByAlias(index, name);

      // The whole target first, so a note whose name contains "#" still opens.
      let filePath = findNote(linkTarget)?.filePath ?? null;
      let anchor: WikiAnchor | null = null;
      if (!filePath && linkTarget.includes("#")) {
        // [[Note#Heading]], [[Note#^block]] or, within one note, [[#Heading]].
        const split = splitWikiTarget(linkTarget);
        anchor = split.anchor;
        filePath = split.file ? findNote(split.file)?.filePath ?? null : activeTab;
      }
      if (!filePath) {
        // Not a note: a link to a file such as [[paper.pdf#page=3]].
        const filePart = (linkTarget.split("#")[0] || linkTarget).trim();
        if (!/\.[a-z0-9]{1,8}$/i.test(filePart) || /\.(md|markdown)$/i.test(filePart)) return;
        const rel = findLinkedFile(await window.electronAPI.listVaultFiles(vaultPath), filePart);
        if (!rel) return;
        const target = `${vaultPath}/${rel}`;
        const page = pdfPage(linkTarget);
        if (page) setPdfPageRequest({ filePath: target, page, tick: Date.now() });
        openFile(target);
        return;
      }

      pendingJumpRef.current = anchor
        ? { filePath, anchor, expires: Date.now() + 3000 }
        : null;
      openFile(filePath);
      // The note may already be on screen, in which case nothing else re-renders.
      if (anchor) setJumpTick((t) => t + 1);
    });
  }, [activeVault, activeTab, openFile, showStatusNote]);

  // Wiki link click handler — global mousedown capture
  useEffect(() => {
    const handleWikiClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // A tag in a note: the tag pane opens at it, with the notes that carry it.
      const tag = e.button === 0 ? target.closest<HTMLElement>(".md-tag[data-tag]") : null;
      if (tag?.dataset.tag) {
        e.stopImmediatePropagation();
        e.preventDefault();
        setShowTagPane(true);
        setTagToShow({ tag: `#${tag.dataset.tag}`, tick: Date.now() });
        return;
      }
      const link = target.closest(".md-wikilink, .wl-link, [data-target], [data-vault-link]") as HTMLElement | null;
      if (!link) return;

      const linkTarget = link.getAttribute("data-target") || link.getAttribute("data-vault-link") || link.textContent?.trim();
      if (!linkTarget || !window.electronAPI) return;

      e.stopImmediatePropagation();
      e.preventDefault();
      // A markdown link to a note or file, [text](path.md), carries its
      // destination here; a wiki link does not. The note the link is written
      // in: the split pane and an embedded note are not the active tab.
      followVaultLink(linkTarget, link.getAttribute("data-vault-link"), noteContaining(link) ?? activeTab);
    };

    document.addEventListener("mousedown", handleWikiClick, true);
    return () => document.removeEventListener("mousedown", handleWikiClick, true);
  }, [activeTab, followVaultLink]);

  // What the commands of Vim mode that are about the app do (issue 146). In
  // the split pane they are about the note that is open there.
  useEffect(() => {
    const splitPath = () => (splitTabState && splitPaneRef.current?.contains(document.activeElement) ? splitTabState.filePath : null);
    const leaveSplit = () => {
      handleCloseSplit();
      editorViewRef.current?.focus();
    };
    setVimCommands({
      save: () => { void handleSave(); },
      close: () => {
        if (splitPath()) leaveSplit();
        else if (activeTab) void closeTab(activeTab);
      },
      saveAndClose: async () => {
        const split = splitPath();
        const path = split ?? activeTab;
        if (!path || !(await saveTabsBeforeClose([path]))) return;
        if (split) {
          leaveSplit();
        } else if (!pinnedTabs.has(path)) {
          rememberClosing([path]);
          removeTab(path);
        }
      },
      open: (query) => {
        setRecentNotes(null);
        setQuickOpenQuery(query.replace(/\.(md|markdown)$/i, ""));
        setShowQuickOpen(true);
      },
      followLink: (link) => {
        const note = splitPath() ?? activeTab;
        if (link.kind === "wiki") {
          followVaultLink(link.target, null, note);
          return;
        }
        const { path, fragment } = parseDestination(link.destination);
        if (!isExternalPath(path)) followVaultLink(link.destination, link.destination, note);
        else if (/^(https?:|mailto:)/i.test(path)) openWebAddress(path + fragment);
      },
    });
    return () => setVimCommands({});
  }, [activeTab, splitTabState, pinnedTabs, handleSave, handleCloseSplit, closeTab, saveTabsBeforeClose, rememberClosing, removeTab, followVaultLink, openWebAddress]);

  // Scroll to the heading or block a wiki link pointed at, once its note is
  // the one on screen. Runs again when the tab, its content, the view mode or
  // the editor view changes, because opening a note can do any of those.
  useEffect(() => {
    const pending = pendingJumpRef.current;
    if (!pending) return;
    if (Date.now() > pending.expires) {
      pendingJumpRef.current = null;
      return;
    }
    if (pending.filePath !== activeTab) return;

    if (shownMode === "mindmap") {
      const map = mindmapRef.current;
      const line = pending.anchor ? findAnchorLine(content, pending.anchor) : pending.line ?? null;
      if (!map || pending.appliedTo === map || line === null) return;
      pending.appliedTo = map;
      map.showLine(line);
      return;
    }

    const view = shownMode === "view" ? readViewRef.current : editorViewRef.current;
    // Not mounted yet, or still showing the previous note: a later run handles it.
    if (!view || !view.dom.isConnected || !sameText(view.state.doc.toString(), content)) return;
    // Done on this view already. The request stays until it expires so that a
    // view replaced right after opening (a per-file view mode) gets it too.
    if (pending.appliedTo === view) return;
    pending.appliedTo = view;

    const line = pending.anchor
      ? findAnchorLine(content, pending.anchor)
      : pending.line !== undefined && pending.line >= 1 && pending.line <= view.state.doc.lines
        ? pending.line
        : null;
    if (line === null && !pending.end) return;

    const pos = line === null ? view.state.doc.length : view.state.doc.line(line).from;
    // EditorView is imported as a type only here; reach the static through the instance.
    const View = view.constructor as typeof EditorView;
    view.dispatch({
      selection: { anchor: pos },
      effects: View.scrollIntoView(pos, { y: "start", yMargin: 24 }),
    });
    if (shownMode !== "view") view.focus();
  }, [activeTab, content, shownMode, jumpTick]);

  // External link click handler — open in system browser
  useEffect(() => {
    const handleLinkClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const anchor = target.closest("a.md-link") as HTMLAnchorElement | null;
      if (!anchor) return;

      const href = anchor.getAttribute("href");
      if (
        !href ||
        (!href.startsWith("http://") &&
          !href.startsWith("https://") &&
          !href.startsWith("mailto:"))
      )
        return;

      e.preventDefault();
      e.stopImmediatePropagation();
      openWebAddress(href);
    };

    // In the editor a press of the button on a link would first move the
    // cursor onto its line, which shows the line as written and takes the
    // link away before the click arrives. Keeping the press from the editor
    // leaves the link where it is; a wiki link is handled the same way.
    const holdLinkPress = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const anchor = (e.target as HTMLElement).closest?.("a.md-link") as HTMLAnchorElement | null;
      const href = anchor?.getAttribute("href");
      if (!href || !/^(https?:|mailto:)/i.test(href)) return;
      e.preventDefault();
      e.stopPropagation();
    };

    document.addEventListener("mousedown", holdLinkPress, true);
    document.addEventListener("click", handleLinkClick, true);
    return () => {
      document.removeEventListener("mousedown", holdLinkPress, true);
      document.removeEventListener("click", handleLinkClick, true);
    };
  }, [openWebAddress]);

  // Open the daily note for `dateStr` (YYYY-MM-DD), making it first if there is none.
  const openDailyNote = useCallback(async (dateStr: string) => {
    const api = window.electronAPI;
    if (!api || !activeVault) return;
    const dailyDir = dailyNoteFolder(activeVault.path, settings.dailyNoteFolder);
    const filePath = childPath(dailyDir, `${dateStr}.md`);
    await api.createDir(dailyDir);
    const existing = await api.readFile(filePath);
    if (existing === null) {
      // The template's name can depend on the day: Templates/{{dddd}} (issue 99).
      const templateName = dailyTemplateName(settings.dailyNoteTemplate, dateStr);
      const from = templatePath(activeVault.path, templateName);
      const template = from ? await api.readFile(from) : null;
      if (from && template === null) showStatusNote(`The daily note template "${templateName.trim()}" was not found.`);
      const text = newNoteText(filePath, dailyNoteText(dateStr, template), dateStamp);
      await api.writeFile(filePath, text);
      placeCursorInNewNote(filePath, text);
    }
    openFile(filePath, { newNote: existing === null });
    setSidebarRefresh((k) => k + 1);
  }, [activeVault, openFile, dateStamp, settings.dailyNoteFolder, settings.dailyNoteTemplate, placeCursorInNewNote, showStatusNote]);

  const handleDailyNote = useCallback(async () => {
    const now = new Date();
    await openDailyNote(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`);
  }, [openDailyNote]);

  // Create daily note for a specific date (from calendar)
  const handleCreateDailyNote = openDailyNote;

  // Create new task board
  const handleNewBoard = useCallback(async () => {
    if (!window.electronAPI || !activeVault) return;
    const existing = await window.electronAPI.readDir(activeVault.path);
    const names = existing.map((e) => e.name);
    let name = "Board.board.md";
    let counter = 1;
    while (names.includes(name)) { counter++; name = `Board ${counter}.board.md`; }
    const filePath = childPath(activeVault.path, name);
    await window.electronAPI.writeFile(filePath, createBoardContent());
    openFile(filePath);
    setSidebarRefresh((k) => k + 1);
  }, [activeVault, openFile]);

  // Create new canvas/whiteboard
  const handleNewCanvas = useCallback(async () => {
    if (!window.electronAPI || !activeVault) return;
    const existing = await window.electronAPI.readDir(activeVault.path);
    const names = existing.map((e) => e.name);
    let name = "Canvas.canvas";
    let counter = 1;
    while (names.includes(name)) { counter++; name = `Canvas ${counter}.canvas`; }
    const filePath = childPath(activeVault.path, name);
    await window.electronAPI.writeFile(filePath, JSON.stringify({ nodes: [], edges: [] }, null, 2));
    openFile(filePath);
    setSidebarRefresh((k) => k + 1);
  }, [activeVault, openFile]);

  // Create new excalidraw drawing
  const handleNewDrawing = useCallback(async () => {
    if (!window.electronAPI || !activeVault) return;
    const existing = await window.electronAPI.readDir(activeVault.path);
    const names = existing.map((e) => e.name);
    const name = generateDrawingName(names);
    const filePath = childPath(activeVault.path, name);
    await window.electronAPI.writeFile(filePath, serializeDrawing(createEmptyDrawing()));
    openFile(filePath);
    setSidebarRefresh((k) => k + 1);
  }, [activeVault, openFile]);

  // Insert TOC placeholder
  const handleInsertToc = useCallback(() => {
    const view = editorViewRef.current;
    if (!view) return;
    insertAtCursor(view, insertTocPlaceholder());
  }, []);

  // Insert auto-updating TOC block
  const handleInsertTocBlock = useCallback(() => {
    const view = editorViewRef.current;
    if (!view) return;
    insertAtCursor(view, generateTocBlock(content));
  }, [content]);

  // Update existing TOC blocks
  const handleUpdateToc = useCallback(() => {
    if (!currentTab || htmlTab || !hasTocBlock(content)) return;
    const updated = updateTocBlocks(content);
    if (updated !== content) {
      handleContentChange(updated);
    }
  }, [content, currentTab, htmlTab, handleContentChange]);

  // Insert dataview query template
  const handleInsertDataview = useCallback(() => {
    const view = editorViewRef.current;
    if (!view) return;
    insertAtCursor(view, '```dataview\nTABLE file.name, file.tags FROM "" SORT BY file.modified DESC LIMIT 10\n```');
  }, []);

  // Toggle focus/typewriter mode
  const handleFocusMode = useCallback(() => {
    setFocusMode((f) => !f);
  }, []);

  // Publish note as HTML (show preview first)
  const handlePublish = useCallback(() => {
    if (!currentTab) return;
    setShowPublish(true);
  }, [currentTab]);

  /**
   * Go to a line of the open note, in the view that shows it. Up to 4.5.0
   * this only knew the editor, so in View mode a click in the outline, the
   * footnotes or the lint panel did nothing (issue 118).
   */
  const goToLine = useCallback((line: number, y: "start" | "nearest") => {
    if (shownMode === "mindmap") {
      mindmapRef.current?.showLine(line);
      return;
    }
    const reading = shownMode === "view";
    const view = reading ? readViewRef.current : editorViewRef.current;
    if (!view || !view.dom.isConnected || line < 1 || line > view.state.doc.lines) return;
    const pos = view.state.doc.line(line).from;
    // EditorView is imported as a type only here; reach the static through the instance.
    const View = view.constructor as typeof EditorView;
    const scroll = () => View.scrollIntoView(pos, y === "start" ? { y, yMargin: 24 } : { y });
    view.dispatch({ selection: { anchor: pos }, effects: scroll() });
    // Lines that were never on screen have a guessed height until they are
    // drawn, which moves the heading: once they are, it is put in its place.
    // The cursor is set again with it, so that the outline marks this heading
    // even if the first jump left it off the screen.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!view.dom.isConnected || view.state.selection.main.head !== pos) return;
      view.dispatch({ selection: { anchor: pos }, effects: scroll() });
    }));
    if (!reading) view.focus();
  }, [shownMode]);
  /** A heading goes to the top of the screen, with its section under it. */
  const handleHeadingClick = useCallback((line: number) => goToLine(line, "start"), [goToLine]);
  const handleLineClick = useCallback((line: number) => goToLine(line, "nearest"), [goToLine]);

  const runPluginCommand = useCallback((cmd: PluginCommand) => {
    Promise.resolve()
      .then(() => cmd.callback())
      .catch((err) => console.error(`[plugin] command "${cmd.id}" failed:`, err));
  }, []);

  const togglePluginPanel = useCallback((id: string) => {
    setOpenPluginPanels((open) =>
      open.includes(id) ? open.filter((p) => p !== id) : [...open, id]
    );
  }, []);

  // What a command line, a second launch or a noteriv:// link asked for.
  // The backend has already checked it; see lib/app-requests.ts.
  const handleAppRequestRef = useRef<(request: AppRequest) => Promise<void>>(async () => {});
  const handleAppRequest = useCallback(async (request: AppRequest) => {
    const api = window.electronAPI;
    if (!api || request.action === "focus") return;
    if (request.action === "error") {
      showStatusNote(request.message || "That could not be done.");
      return;
    }
    // A link can come from anywhere, so it asks before it changes anything.
    if (request.fromLink && request.writes) {
      const question = linkWriteQuestion(request);
      if (!await confirmDialog({ title: question.title, message: question.message, confirmLabel: "Go ahead" })) return;
    }
    if (request.action === "folder") {
      if (request.folder) await openFolderAsVault(request.folder);
      return;
    }
    if (request.vaultId && request.vaultId !== activeVault?.id) {
      if (!await handleSwitchVault(request.vaultId)) {
        showStatusNote("That vault could not be opened.");
        return;
      }
      // The rest is done once the page has caught up with the new vault.
      const rest = { ...request, vaultId: null, fromLink: false };
      setTimeout(() => { void handleAppRequestRef.current(rest); }, 300);
      return;
    }

    if (request.action === "open") {
      if (!request.filePath) return;
      // A single note from outside every vault (issue 130).
      if (!request.vaultId && !tabKindOf(request.filePath) && await api.readFile(request.filePath) === null) {
        showStatusNote("That file could not be read as text.");
        return;
      }
      let line = request.line ?? undefined;
      if (line === undefined && request.heading) {
        const text = await api.readFile(request.filePath);
        line = (text !== null && headingLine(text, request.heading)) || undefined;
      }
      openFileAtLine(request.filePath, line);
      return;
    }
    if (request.action === "search") {
      setVaultSearchQuery(request.query ?? "");
      setShowVaultSearch(true);
      return;
    }
    if (request.action === "daily") {
      handleDailyNote();
      return;
    }

    // "new" and "unique": a note to create, or text to add to one.
    const vaultPath = request.vaultPath ?? activeVault?.path;
    if (!vaultPath) return;
    const namesIn = async (folder: string) => {
      try {
        return new Set((await api.readDir(folder)).map((e) => nameKey(e.name)));
      } catch {
        return new Set<string>();
      }
    };
    let relative = request.action === "new" ? request.name ?? null : null;
    // A name with no folder goes where the settings put new notes; "beside
    // the open note" needs that note to be in the vault the request is for.
    const beside = activeVault?.path === vaultPath ? activeTab : null;
    const unique = request.action === "unique";
    const own = await uniqueNotesOf(vaults.find((v) => v.path === vaultPath)?.id);
    const folder = unique
      ? uniqueNoteFolder(vaultPath, own.uniqueNoteFolder, settings.newNoteLocation, settings.newNoteFolder, beside)
      : newNoteFolder(vaultPath, settings.newNoteLocation, settings.newNoteFolder, beside);
    const inFolder = toVaultRelative(folder, vaultPath);
    if (!relative) {
      const existing = await namesIn(folder);
      const base =
        unique
          ? nextUniqueName(new Date(), settings.uniqueNoteFormat, (name) => existing.has(nameKey(`${name}.md`)))
          : freeNoteName("Untitled.md", (name) => existing.has(nameKey(name))).replace(/\.md$/, "");
      relative = `${inFolder ? `${inFolder}/` : ""}${base}.md`;
    } else if (!relative.includes("/") && inFolder) {
      relative = `${inFolder}/${relative}`;
    }
    let full = fromVaultRelative(relative, vaultPath);
    if (!full) {
      showStatusNote("That is not a place inside the vault.");
      return;
    }
    const mode = unique ? "create" : request.mode ?? "create";
    let text = request.content ?? "";
    if (unique && !text) {
      // A unique note that is asked for without text starts with its template, as one made in the app does.
      const from = templatePath(vaultPath, own.uniqueNoteTemplate);
      const template = from ? await api.readFile(from) : null;
      if (template) text = fillTemplate(template, noteTitleOf(full));
    }
    const openTab = tabs.find((t) => t.filePath === full && !t.kind);
    const existingText = openTab ? openTab.content : await api.readFile(full);

    let next: string;
    let isNew = false;
    if (existingText !== null && (mode === "append" || mode === "prepend")) {
      next = addText(existingText, text, mode);
    } else {
      if (existingText !== null && mode === "create") {
        // Creating never replaces: the new note takes the next free name.
        const taken = await namesIn(parentFolderOf(full));
        full = siblingPath(full, freeNoteName(fileNameOf(full), (name) => taken.has(nameKey(name))));
      }
      // A note that did not exist before is a new note.
      isNew = existingText === null || mode === "create";
      next = isNew ? newNoteText(full, text, dateStamp) : text;
    }
    const target = full;
    const tab = tabs.find((t) => t.filePath === target && !t.kind);
    if (tab && isTabDirty(tab)) {
      // The note is open with changes not saved yet: the text joins them.
      setTabs((prev) => prev.map((t) => (t.filePath === target ? { ...t, content: next } : t)));
    } else {
      await api.createDir(parentFolderOf(target));
      if (!await api.writeFile(target, next)) {
        showStatusNote("The note could not be written.");
        return;
      }
      if (tab) setTabs((prev) => prev.map((t) => (t.filePath === target ? { ...t, content: next, savedContent: next } : t)));
    }
    invalidateVaultIndex();
    setSidebarRefresh((k) => k + 1);
    if (!request.silent) {
      if (isNew) placeCursorInNewNote(target, next);
      void openFile(target, { newNote: isNew });
    }
  }, [activeVault, activeTab, handleSwitchVault, openFolderAsVault, openFileAtLine, openFile, handleDailyNote, showStatusNote, settings.newNoteLocation, settings.newNoteFolder, uniqueNotesOf, vaults, settings.uniqueNoteFormat, dateStamp, placeCursorInNewNote, tabs]);
  useEffect(() => {
    handleAppRequestRef.current = handleAppRequest;
  }, [handleAppRequest]);
  // What came in while the setup was on screen and needs a vault.
  const requestsAfterSetup = useRef<AppRequest[]>([]);
  useEffect(() => {
    const api = window.electronAPI;
    if (appState === "loading" || !api?.takeAppRequests) return;
    let busy = false;
    const pull = async () => {
      if (busy) return;
      busy = true;
      try {
        // Until none are left: one may arrive while another is being carried out.
        for (;;) {
          const requests = await api.takeAppRequests();
          if (appState === "app") requests.unshift(...requestsAfterSetup.current.splice(0));
          if (requests.length === 0) break;
          for (const request of requests) {
            // On a computer with no vault yet, a folder becomes the first one
            // and a single note opens without one. The rest waits for a vault.
            if (appState === "setup" && request.action !== "folder") {
              if (request.action !== "open" || request.vaultId || !request.filePath) {
                requestsAfterSetup.current.push(request);
                continue;
              }
              setAppState("app");
            }
            await handleAppRequestRef.current(request);
          }
        }
      } finally {
        busy = false;
      }
    };
    void pull();
    return api.onAppRequest(() => { void pull(); });
  }, [appState]);

  const handleCommandExecute = useCallback((action: HotkeyAction) => {
    // Ctrl+1 to Ctrl+9: a tab by its place in the tab bar (issue 96).
    const tabNumber = tabNumberOf(action);
    if (tabNumber !== null) {
      const tab = tabsInShownOrder(tabs, pinnedTabs)[tabNumber - 1];
      if (tab) setActiveTab(tab.filePath);
      return;
    }
    // Ctrl+Alt+1 to Ctrl+Alt+9: a vault by its place in the vault list (issue 95).
    const vaultNumber = vaultNumberOf(action);
    if (vaultNumber !== null) {
      const vault = vaults[vaultNumber - 1];
      if (vault && vault.id !== activeVault?.id) void handleSwitchVault(vault.id);
      return;
    }
    const view = editorViewRef.current;
    // Formatting goes to the note being typed in, which can be the one at the side.
    const typedIn = splitEditorViewRef.current?.hasFocus ? splitEditorViewRef.current : view;
    // The panels about the open file are not on screen without one.
    const fileIsOpen = () => {
      if (!currentTab) showStatusNote("Open a note first.");
      return currentTab !== null;
    };
    // The editor on screen: the reading view has its own.
    const shownView = () => (shownMode === "view" ? readViewRef.current : editorViewRef.current);
    const actions: Record<Exclude<HotkeyAction, `goToTab${string}` | `switchToVault${string}`>, () => void> = {
      save: handleSave,
      saveAs: handleSaveAs,
      newFile: handleNewFile,
      newFolder: handleNewFolder,
      openFile: handleOpenFile,
      closeTab: () => { if (activeTab) closeTab(activeTab); },
      closeAllTabs: handleCloseAllTabs,
      closeOtherTabs: handleCloseOtherTabs,
      reopenClosedTab: () => { void reopenClosedTab(); },
      deleteFile: handleDeleteFile,
      changeNoteIcon: () => {
        if (fileIsOpen() && currentTab) void pickNoteIcon(currentTab.filePath, { x: window.innerWidth / 2 - 168, y: 80 });
      },
      pinToHome: () => {
        if (!fileIsOpen() || !currentTab) return;
        // Pinned to be seen.
        if (togglePinnedNote(currentTab.filePath) && !settingsRef.current.homeNotes) {
          void handleSettingsChange({ ...settingsRef.current, homeNotes: true });
        }
      },
      moveToFolder: () => {
        if (!fileIsOpen() || !currentTab || !activeVault) return;
        if (inVault(activeVault, currentTab.filePath)) setToMove([currentTab.filePath]);
        else showStatusNote("Only a file in the vault can be moved to another folder.");
      },
      nextTab: () => {
        const next = neighbourTab(tabsInShownOrder(tabs, pinnedTabs), activeTab, 1);
        if (next) setActiveTab(next.filePath);
      },
      prevTab: () => {
        const prev = neighbourTab(tabsInShownOrder(tabs, pinnedTabs), activeTab, -1);
        if (prev) setActiveTab(prev.filePath);
      },
      quickOpen: () => {
        setRecentNotes(null);
        setShowQuickOpen(true);
      },
      recentNotes: () => {
        if (!activeVault) return;
        setShowQuickOpen(false);
        const open = activeTab ? toVaultRelative(activeTab, activeVault.path) : null;
        setRecentNotes(recentFiles(localStorage, activeVault.path).filter((file) => file !== open));
      },
      commandPalette: () => {},
      findInFile: () => {},
      findInVault: () => setShowVaultSearch(true),
      toggleSidebar: handleToggleSidebar,
      toggleViewMode: () => {
        if (htmlTab) setHtmlMode((m) => (m === "view" ? "source" : "view"));
        else setViewMode((m) => (m === "live" ? "view" : m === "view" ? "source" : "live"));
      },
      toggleSplitView: () => {
        if (!currentTab || currentTab.kind || htmlTab || boardTab) return;
        if (previewShown) handleCloseSplit();
        changeShownMode(previewShown ? "live" : "split");
      },
      toggleMindmap: () => {
        if (!currentTab || currentTab.kind || htmlTab || boardTab) return;
        changeShownMode(shownMode === "mindmap" ? "live" : "mindmap");
      },
      toggleFullscreen: handleToggleFullscreen,
      zenMode: handleZenMode,
      settings: () => setShowSettings(true),
      undo: () => {},
      redo: () => {},
      toggleBold: () => { if (typedIn) wrapSelection(typedIn, "**", "**"); },
      toggleItalic: () => { if (typedIn) wrapSelection(typedIn, "*", "*"); },
      toggleCode: () => { if (typedIn) wrapSelection(typedIn, "`", "`"); },
      toggleStrikethrough: () => { if (typedIn) wrapSelection(typedIn, "~~", "~~"); },
      toggleUnderline: () => { if (typedIn) toggleUnderline(typedIn); },
      toggleSpoiler: () => {
        if (!extraMarks().spoilers) showStatusNote("Spoilers are off. Turn them on in Settings > Editor.");
        else if (typedIn) wrapSelection(typedIn, "||", "||");
      },
      toggleHighlight: () => { if (typedIn) toggleHighlight(typedIn); },
      highlightColor: () => { if (typedIn) showHighlightPaletteAtCursor(typedIn); },
      insertLink: () => { if (typedIn?.dom.isConnected) openLinkDialog(typedIn); },
      insertImage: () => { if (typedIn?.dom.isConnected) setImageDialog({ view: typedIn, place: imagePlace(typedIn.state) }); },
      insertHorizontalRule: () => { if (typedIn) editorInsertHR(typedIn); },
      insertCodeBlock: () => { if (typedIn) editorInsertCodeBlock(typedIn); },
      insertBlockquote: () => { if (typedIn) editorInsertBlockquote(typedIn); },
      insertTaskList: () => { if (typedIn) editorInsertTaskList(typedIn); },
      insertTable: () => { if (typedIn) editorInsertTable(typedIn); },
      gitSync: handleGitSync,
      dailyNote: handleDailyNote,
      toggleOutline: () => { if (fileIsOpen()) setShowOutline((o) => !o); },
      graphView: () => { setGraphStartsLocal(false); setShowGraphView(true); },
      localGraph: () => { setGraphStartsLocal(true); setShowGraphView(true); },
      toggleBacklinks: () => setShowBacklinks((b) => !b),
      toggleTags: () => setShowTagPane((t) => !t),
      toggleBookmarksPane: () => showBookmarksPane(!showBookmarks),
      insertTemplate: () => setShowTemplatePicker(true),
      toggleBookmark: () => { if (activeTab) toggleBookmark("file", activeTab); },
      bookmarkHeading: () => {
        // The heading the cursor is under, in the open note.
        if (!view || !activeTab) return;
        const doc = view.state.doc;
        const propertyLines = frontmatterLineCount(doc.toString());
        for (let n = doc.lineAt(view.state.selection.main.head).number; n > propertyLines; n--) {
          const match = doc.line(n).text.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
          if (match) {
            toggleBookmark("heading", `${activeTab}#${match[1]}`);
            return;
          }
        }
      },
      randomNote: async () => { if (activeVault) { const f = await getRandomNote(activeVault.path); if (f) openFile(f); } },
      noteComposer: () => setShowNoteComposer(true),
      fileRecovery: () => setShowFileRecovery(true),
      exportPDF: () => { if (currentTab && !currentTab.kind) exportToPDF(content, noteTitleOf(currentTab.filePath) || "note", settingsRef.current); },
      exportVaultZip: () => { if (activeVault) void exportZip(activeVault.path, true); },
      audioRecorder: () => setShowAudioRecorder(true),
      attachments: () => setShowAttachments(true),
      slidePresentation: () => setShowSlidePresentation(true),
      pluginManager: () => setShowPluginManager(true),
      cssSnippets: () => setShowCSSSnippets(true),
      calendarView: () => showCalendarPane(!showCalendar),
      aiChat: () => setShowAiChat((shown) => !shown),
      vaultInsights: () => setShowVaultInsights(true),
      newBoard: handleNewBoard,
      newCanvas: handleNewCanvas,
      insertDrawing: handleNewDrawing,
      insertToc: handleInsertToc,
      updateToc: handleUpdateToc,
      insertDataview: handleInsertDataview,
      focusMode: handleFocusMode,
      publishNote: handlePublish,
      flashcardReview: () => setShowFlashcards(true),
      startCollab: () => setShowCollab(true),
      openPdfViewer: () => {
        if (activeTab && isPdfFile(activeTab)) openFile(activeTab);
      },
      exportPdfAnnotations: () => {
        if (pdfFile) { /* export handled inside PDFViewer */ }
      },
      openTrash: () => setShowTrash((shown) => !shown),
      togglePinTab: () => { if (activeTab) handleTogglePin(activeTab); },
      noteHistory: () => { if (currentTab) setShowNoteHistory(true); },
      timeScrubber: () => { if (currentTab) setShowTimeScrubber(true); },
      toggleLint: () => setShowLintPanel((l) => !l),
      splitEditor: () => { if (activeTab) handleSplitRight(activeTab); },
      closeSplit: () => {
        // Also when this note was opened to the side before: it is not to come back there.
        if (previewShown) setViewMode("live");
        handleCloseSplit();
      },
      knowledgeIngest: () => openKnowledgeIngest(),
      uniqueNote: () => { void handleUniqueNote(); },
      toggleFootnotes: () => setShowFootnotes((f) => !f),
      addProperty: () => {
        // Nothing shows a board's properties, so nothing could take this up.
        if (!currentTab || currentTab.kind || htmlTab || isBoardFile(currentTab.filePath) || isBoardContent(content)) return;
        // The side panel works in every view and is never folded. The editor
        // above the note is not shown in Source, and not for a note without
        // properties unless it is asked for. With properties hidden in notes
        // only the panel is left (issue 137).
        if (!showNoteProperties) {
          if (settings.hideProperties === "always") {
            showNotePropertiesPane(true);
          } else {
            if (viewMode === "source" || viewMode === "mindmap" || (viewMode === "split" && !previewShown)) setViewMode("live");
            setPropertiesCollapsed(false);
            setAddPropertyFor(currentTab.filePath);
          }
        }
        setAddPropertyIn(currentTab.filePath);
      },
      toggleAllProperties: () => setShowAllProperties((p) => !p),
      toggleNoteProperties: () => { if (fileIsOpen()) showNotePropertiesPane(!showNoteProperties); },
      toggleVersionHistory: () => { if (fileIsOpen()) setShowVersionHistory((shown) => !shown); },
      newBase: () => { void handleNewBase(); },
      importNotes: () => setShowImport(true),
      openWebReader: () => { if (webReaderUrl === null) setWebReaderUrl(""); },
      openInNewWindow: () => { void openPopout(false); },
      moveToNewWindow: () => { void openPopout(true); },
      manageWorkspaces: () => setShowWorkspaces(true),
      saveWorkspaceLayout: () => {
        // With a layout in use, this saves over it; otherwise it asks for a name.
        if (layoutStore.active) saveLayoutAs(layoutStore.active);
        else setShowWorkspaces(true);
      },
      revealActiveFile: () => { if (activeTab) { if (sidebarCollapsed) handleToggleSidebar(); revealInFileList(activeTab); } },
      collapseAllFolders: () => setExpandedFolders([]),
      foldAll: () => {
        const v = shownView();
        if (shownMode === "mindmap") mindmapRef.current?.foldAll();
        else if (v) foldAllHeadingsAndLists(v);
      },
      unfoldAll: () => {
        const v = shownView();
        if (shownMode === "mindmap") mindmapRef.current?.unfoldAll();
        else if (v) unfoldAll(v);
      },
      toggleTextDirection,
      toggleVimMode: () => {
        const vimMode = !settingsRef.current.vimMode;
        void handleSettingsChange({ ...settingsRef.current, vimMode });
        showStatusNote(vimMode ? "Vim mode is on" : "Vim mode is off");
        // The palette had the keyboard, and the next key is meant for the note.
        if (shownMode !== "view") typedIn?.focus();
      },
    };
    actions[action as keyof typeof actions]?.();
  }, [vaults, handleSwitchVault, pinnedTabs, handleSave, handleSaveAs, handleNewFile, handleNewFolder, handleOpenFile, activeTab, tabs, closeTab, handleCloseAllTabs, handleCloseOtherTabs, reopenClosedTab, handleDeleteFile, handleGitSync, handleToggleFullscreen, handleToggleSidebar, handleZenMode, handleDailyNote, activeVault, openFile, content, currentTab, handleNewBoard, handleNewDrawing, handleInsertToc, handleUpdateToc, handleInsertDataview, handleFocusMode, handlePublish, pdfFile, handleTogglePin, handleSplitRight, handleCloseSplit, exportZip, openKnowledgeIngest, viewMode, shownMode, htmlTab, layoutStore, saveLayoutAs, handleNewBase, handleUniqueNote, openPopout, webReaderUrl, setWebReaderUrl, showBookmarks, showBookmarksPane, toggleBookmark, showNoteProperties, showNotePropertiesPane, showCalendar, showCalendarPane, settings.hideProperties, openLinkDialog, toggleTextDirection, pickNoteIcon, togglePinnedNote]);

  // ============================================================
  // Recent commands handler
  // ============================================================

  const handleRecentCommand = useCallback((action: HotkeyAction) => {
    setRecentCommands((prev) => {
      const filtered = prev.filter((a) => a !== action);
      const updated = [action, ...filtered].slice(0, 5);
      try {
        localStorage.setItem("noteriv-recent-commands", JSON.stringify(updated));
      } catch {}
      return updated;
    });
  }, []);

  // ============================================================
  // Hotkey settings persistence
  // ============================================================

  const handleHotkeysChange = useCallback(async (newHotkeys: HotkeyBinding[]) => {
    setHotkeys(newHotkeys);
    if (window.electronAPI) {
      const stored = await window.electronAPI.loadSettings();
      stored.hotkeys = hotkeysToPersist(newHotkeys);
      await window.electronAPI.saveSettings(stored);
    }
  }, []);

  const handleSettingsChange = useCallback(async (newSettings: AppSettings) => {
    if (newSettings.bookmarksInNotes && !settingsRef.current.bookmarksInNotes) void offerFavoritesCopyRef.current();
    settingsRef.current = newSettings;
    setSettings(newSettings);
    // The sync settings in it are the open vault's, and are kept as that
    // vault's. When they were nobody's, they are not kept at all.
    const syncVault = syncVaultIdRef.current;
    if (syncVault) {
      setVaultSync({
        vaultId: syncVault,
        sync: pickVaultSync(newSettings),
        theme: pickVaultTheme(newSettings),
        unique: pickVaultUniqueNotes(newSettings),
      });
    }
    applySettings(newSettings);
    // Apply theme if changed
    void applyThemeById(themeToShow(newSettings, systemScheme()), activeVault?.path);
    if (window.electronAPI) {
      const stored = await window.electronAPI.loadSettings();
      await window.electronAPI.saveSettings(settingsToStore(stored, newSettings, syncVault, !activeVault));
    }
  }, [activeVault]);

  const setIconOfNote = useCallback(async (filePath: string, icon: string | null) => {
    const written = await setNoteProperty(filePath, ICON_PROPERTY, icon ?? undefined, (value) => value === (icon ?? undefined));
    if (written) setSidebarRefresh((k) => k + 1);
    if (icon && !settingsRef.current.noteIcons) {
      // Picked to be seen.
      void handleSettingsChange({ ...settingsRef.current, noteIcons: true });
      showStatusNote("Note icons are shown now. You can hide them again in Settings > General.");
    }
  }, [setNoteProperty, handleSettingsChange, showStatusNote]);

  const setVaultIcon = useCallback(async (vault: Vault, icon: string | null) => {
    const updated = await window.electronAPI?.updateVault(vault.id, { icon });
    if (!updated) {
      showStatusNote(`The icon of “${vault.name}” could not be saved.`);
      return;
    }
    setVaults((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
    setActiveVault((prev) => (prev?.id === updated.id ? updated : prev));
  }, [showStatusNote]);

  // Ctrl+= / Ctrl+- / Ctrl+0: zoom the whole app (issue 78).
  const adjustInterfaceZoom = useCallback((direction: 1 | -1 | 0) => {
    const currentSettings = settingsRef.current;
    const interfaceZoom = direction === 0 ? DEFAULT_ZOOM : stepZoom(currentSettings.interfaceZoom, direction);
    showStatusNote(`Zoom ${interfaceZoom}%`);
    if (interfaceZoom === currentSettings.interfaceZoom) return;
    const nextSettings = { ...currentSettings, interfaceZoom };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    // Only the zoom: all settings would put the accent color over the theme's.
    showZoom(interfaceZoom);

    if (fontSizeSaveRef.current) clearTimeout(fontSizeSaveRef.current);
    fontSizeSaveRef.current = setTimeout(async () => {
      if (!window.electronAPI) return;
      const stored = await window.electronAPI.loadSettings();
      await window.electronAPI.saveSettings(settingsToStore(stored, nextSettings, syncVaultIdRef.current));
    }, 250);
  }, [showStatusNote]);

  // Ctrl+Shift+. / Ctrl+Shift+, change the editor's font size; Ctrl+Shift+0
  // puts it back. Up to 3.4.0 Ctrl+= and Ctrl+- did this instead of zoom.
  const adjustFontSize = useCallback((direction: 1 | -1 | 0) => {
    const currentSettings = settingsRef.current;
    const fontSize = stepFontSize(currentSettings.fontSize, direction);
    showStatusNote(`Editor font ${fontSize}px`);
    if (fontSize === currentSettings.fontSize) return;
    const nextSettings = { ...currentSettings, fontSize };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    // Only the size: all settings would put the accent color over the theme's.
    showFontSize(fontSize);

    if (fontSizeSaveRef.current) clearTimeout(fontSizeSaveRef.current);
    fontSizeSaveRef.current = setTimeout(async () => {
      if (!window.electronAPI) return;
      const stored = await window.electronAPI.loadSettings();
      await window.electronAPI.saveSettings(settingsToStore(stored, nextSettings, syncVaultIdRef.current));
    }, 250);
  }, [showStatusNote]);

  // Zoom and font size keys from the main keyboard or the numpad. Their own
  // listener, so the keys also work while Settings is open, where the rows
  // name them.
  useEffect(() => {
    if (appState !== "app") return;
    const handleZoomKey = (e: KeyboardEvent) => {
      // A view that already took the keys keeps them: the drawing editor
      // resets its own view on Ctrl+0, and Settings records a shortcut.
      if (e.defaultPrevented) return;
      const fontDirection = fontSizeKeyDirection(e);
      // A shortcut someone has set to these keys goes first.
      if (fontDirection !== null && !isAppHotkey(e)) {
        e.preventDefault();
        adjustFontSize(fontDirection);
        return;
      }
      const direction = zoomKeyDirection(e);
      if (direction === null) return;
      e.preventDefault();
      adjustInterfaceZoom(direction);
    };
    window.addEventListener("keydown", handleZoomKey);
    return () => window.removeEventListener("keydown", handleZoomKey);
  }, [appState, adjustFontSize, adjustInterfaceZoom]);

  // ============================================================
  // Keyboard shortcuts (driven by configurable hotkeys)
  // ============================================================

  const getKeys = useCallback((action: HotkeyAction): string => {
    return hotkeys.find((h) => h.action === action)?.keys ?? "";
  }, [hotkeys]);

  // The editor checks these so it does not also act on an app shortcut's keys.
  useEffect(() => {
    setActiveHotkeys(hotkeys);
  }, [hotkeys]);

  useEffect(() => {
    if (appState !== "app") return;
    // Don't capture hotkeys when a modal is open (settings handles its own)
    if (showSettings || showKnowledgeIngest) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // The zoom keys are the zoom's alone, as they were before they had a
      // listener of their own; a shortcut set to them does not also run.
      if (zoomKeyDirection(e) !== null) return;

      // The same handlers the command palette runs, so a shortcut and its
      // command cannot drift apart. Only the palette itself differs: it is
      // already open when it runs a command, and a shortcut has to open it.
      const run = (action: HotkeyAction) => {
        if (action === "commandPalette") setShowCommandPalette(true);
        else handleCommandExecute(action);
      };

      for (const binding of hotkeys) {
        // Skip empty bindings and actions handled by CodeMirror natively
        if (!binding.keys) continue;
        if (EDITOR_NATIVE_ACTIONS.has(binding.action)) continue;

        if (matchesHotkey(e, binding.keys)) {
          e.preventDefault();
          run(binding.action);
          return;
        }
      }

      for (const cmd of plugins.manager?.getCommands() ?? []) {
        if (cmd.hotkey && matchesHotkey(e, cmd.hotkey)) {
          e.preventDefault();
          runPluginCommand(cmd);
          return;
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [appState, hotkeys, showSettings, showKnowledgeIngest, handleCommandExecute, runPluginCommand]);

  // Electron menu events
  useEffect(() => {
    if (typeof window === "undefined" || !window.electronAPI || appState !== "app" || showKnowledgeIngest) return;
    const cleanups = [
      window.electronAPI.onMenuSave(handleSave),
      window.electronAPI.onMenuSaveAs(handleSaveAs),
      window.electronAPI.onMenuNewFile(() => { void handleNewFile(); }),
      window.electronAPI.onMenuOpenFile(handleOpenFile),
      window.electronAPI.onMenuSettings(() => setShowSettings(true)),
    ];
    return () => cleanups.forEach((fn) => fn());
  }, [appState, handleSave, handleSaveAs, handleNewFile, handleOpenFile, showKnowledgeIngest]);

  // The icon in the system tray (issue 189).
  useEffect(() => {
    window.electronAPI?.showTrayIcon?.(settings.trayIcon).catch((e: unknown) => {
      showStatusNote(e instanceof Error ? e.message : String(e));
    });
  }, [settings.trayIcon, showStatusNote]);

  // Folder opening must also work before the first vault has been configured.
  useEffect(() => {
    if (typeof window === "undefined" || !window.electronAPI) return;
    return window.electronAPI.onMenuOpenFolder(handleOpenFolderAsVault);
  }, [handleOpenFolderAsVault]);

  // Web clipper: refresh sidebar when a note is clipped
  useEffect(() => {
    if (typeof window === "undefined" || !window.electronAPI || appState !== "app") return;
    const cleanup = window.electronAPI.onClipperClipped?.(() => {
      setSidebarRefresh((k) => k + 1);
    });
    return () => cleanup?.();
  }, [appState]);

  // ============================================================
  // Render
  // ============================================================

  if (appState === "loading") {
    return (
      <div className="flex items-center justify-center h-screen bg-[var(--bg-primary)]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
          <span className="text-sm text-[var(--text-muted)]">Loading...</span>
        </div>
      </div>
    );
  }

  if (appState === "setup" || showSetupWizard) {
    return <SetupWizard onComplete={handleSetupComplete} onCancel={appState === "setup" ? undefined : () => setShowSetupWizard(false)} />;
  }

  // The properties above the note, wherever the finished note is shown.
  const propertiesEditor =
    currentTab &&
    propertiesAboveNote(settings.hideProperties, showNoteProperties) &&
    !htmlTab &&
    !isBoardFile(currentTab.filePath) &&
    !isBoardContent(content) &&
    (hasProperties(content) || addPropertyFor === currentTab.filePath) && (
      <PropertiesEditor
        content={content}
        onChange={applyTextEdit}
        types={propertyTypes}
        onTypeChange={changePropertyType}
        vaultPath={activeVault?.path ?? null}
        collapsed={propertiesCollapsed}
        onToggleCollapse={() => setPropertiesCollapsed((c) => !c)}
        // With the panel open as well, a new property is added there.
        addRequested={addPropertyIn === currentTab.filePath && !showNoteProperties}
        onAddStarted={addPropertyStarted}
        onDismiss={() => setAddPropertyFor(null)}
      />
    );

  /** What is shown while no file is open, or with `row`, what is below the pinned notes then. */
  const homeScreen = (row: boolean) => (
    <HomeScreen
      hasVault={activeVault !== null}
      platform={platform}
      keysOf={getKeys}
      onAction={handleCommandExecute}
      onOpenFolder={() => { void handleOpenFolderAsVault(); }}
      row={row}
    />
  );

  return (
    <div className={`flex flex-col h-screen${zenMode ? " zen-mode" : ""}`}>
      {!zenMode && (
        <TitleBar
          tabs={tabInfos}
          activeTab={activeTab}
          vaults={vaults}
          activeVault={activeVault}
          sidebarCollapsed={sidebarCollapsed}
          viewMode={shownMode}
          showViewModes={currentTab !== null && !currentTab.kind}
          showLiveMode={!htmlTab}
          showNoteModes={!htmlTab && !boardTab}
          pinnedTabs={pinnedTabs}
          onTabSelect={setActiveTab}
          onTabClose={closeTab}
          onTabReorder={reorderTabs}
          onToggleSidebar={handleToggleSidebar}
          onViewModeChange={changeShownMode}
          onNewFile={() => { void handleNewFile({ newTab: true }); }}
          onSave={handleSave}
          onOpenSettings={() => setShowSettings(true)}
          onSwitchVault={handleSwitchVault}
          onCreateVault={() => { void openSetupWizard(); }}
          onDeleteVault={handleDeleteVault}
          onChangeVaultIcon={pickVaultIcon}
          homePins={homePins}
          onTogglePin={handleTogglePin}
          onCloseOtherTabs={handleCloseOtherTabs}
          onCloseAllTabs={handleCloseAllTabs}
          onCloseTabsToRight={async (filePath) => {
            const idx = tabsRef.current.findIndex((t) => t.filePath === filePath);
            const closing = tabsRef.current.filter((t, i) => i > idx && !pinnedTabs.has(t.filePath));
            if (idx === -1 || !(await settleUnsavedTabs(closing))) return;
            rememberClosing(closing.map((t) => t.filePath));
            setTabs((prev) => {
              const idx = prev.findIndex((t) => t.filePath === filePath);
              if (idx === -1) return prev;
              return prev.filter((t, i) => i <= idx || pinnedTabs.has(t.filePath));
            });
          }}
          onRevealInSidebar={(filePath) => {
            // Expand parent folders and scroll to file
            const folders = ancestorFoldersOf(filePath);
            setExpandedFolders((prev) => {
              const next = new Set(prev);
              for (const f of folders) next.add(f);
              return Array.from(next);
            });
            setSidebarCollapsed(false);
            manualSidebarCollapsedRef.current = false;
            sidebarCollapsedRef.current = false;
          }}
          onCopyPath={(filePath) => {
            navigator.clipboard.writeText(filePath);
          }}
          onSplitRight={(filePath) => handleSplitRight(filePath)}
          hideTabBar={settings.hideSingleTabBar && tabs.length < 2}
          panels={settings.panelButtonsInTitleBar ? panelToggles : null}
        />
      )}

      <div className="flex flex-1 overflow-hidden">
        {!zenMode && (
          <div className="ribbon">
            <div className="ribbon-top">
              {/* A list with a small glass: Quick Open finds a note in the list of names. The plain
                  magnifying glass, which people read as "search everything", is Search in vault (issue 56). */}
              <button className="ribbon-btn" title="Quick Open" onClick={() => setShowQuickOpen(true)}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M3 4h10M3 8h7M3 12h5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                  <circle cx="12" cy="11" r="2.5" stroke="currentColor" strokeWidth="1.2" />
                  <path d="M14 13l1 1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
              </button>
              <button className="ribbon-btn" title="New note" onClick={() => { void handleNewFile(); }}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M4 2h5l3 3v9H4V2z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
                  <path d="M8 6v4M6 8h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
              </button>
              {/* A note with a clock on it: named by the time (issue 63). */}
              <button className="ribbon-btn" title="New unique note" onClick={() => { void handleUniqueNote(); }}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M4 2h5l3 3v9H4V2z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
                  <circle cx="8" cy="9.3" r="2.3" stroke="currentColor" strokeWidth="1.1" />
                  <path d="M8 8.1v1.3l0.9 0.6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <button className="ribbon-btn" title="New board" onClick={handleNewBoard}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <rect x="2" y="2.5" width="3.2" height="11" rx="0.8" stroke="currentColor" strokeWidth="1.2" />
                  <rect x="6.4" y="2.5" width="3.2" height="7" rx="0.8" stroke="currentColor" strokeWidth="1.2" />
                  <rect x="10.8" y="2.5" width="3.2" height="9" rx="0.8" stroke="currentColor" strokeWidth="1.2" />
                </svg>
              </button>
              <button className="ribbon-btn" title="Daily note" onClick={handleDailyNote}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <rect x="2" y="3" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
                  <path d="M2 6.5h12" stroke="currentColor" strokeWidth="1.2" />
                  <path d="M5 1.5v3M11 1.5v3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
              </button>
              <button className="ribbon-btn" title="Graph view" onClick={() => { setGraphStartsLocal(false); setShowGraphView(true); }}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <circle cx="4" cy="8" r="2" stroke="currentColor" strokeWidth="1.2" />
                  <circle cx="12" cy="4" r="2" stroke="currentColor" strokeWidth="1.2" />
                  <circle cx="12" cy="12" r="2" stroke="currentColor" strokeWidth="1.2" />
                  <path d="M6 7.2l4-2.4M6 8.8l4 2.4" stroke="currentColor" strokeWidth="1.2" />
                </svg>
              </button>
              <button className="ribbon-btn" title="Command palette" onClick={() => setShowCommandPalette(true)}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M4 5l4 3-4 3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M9 11h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
              </button>
              <button className="ribbon-btn" title="Search in vault" onClick={() => setShowVaultSearch(true)}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.2" />
                  <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
              </button>
              {!settings.panelButtonsInTitleBar && <PanelButton panel="calendar" place="ribbon" {...panelToggles.calendar} />}
              <button className="ribbon-btn" title="Vault insights" onClick={() => setShowVaultInsights(true)}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <rect x="2" y="9" width="3" height="5" rx="0.5" stroke="currentColor" strokeWidth="1.2" />
                  <rect x="6.5" y="5" width="3" height="9" rx="0.5" stroke="currentColor" strokeWidth="1.2" />
                  <rect x="11" y="2" width="3" height="12" rx="0.5" stroke="currentColor" strokeWidth="1.2" />
                </svg>
              </button>
              <button className="ribbon-btn" title="Presentation" onClick={() => setShowSlidePresentation(true)}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <rect x="2" y="3" width="12" height="8" rx="1" stroke="currentColor" strokeWidth="1.2" />
                  <path d="M8 11v3M5 14h6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
              </button>
              {/* The panes beside the note that nothing else on screen leads to (issue 56). */}
              {!settings.panelButtonsInTitleBar && (["version history", "outline", "note properties", "tags", "bookmarks", "trash"] as const).map((panel) => {
                const toggle = panelToggles[panel];
                return toggle && <PanelButton key={panel} panel={panel} place="ribbon" {...toggle} />;
              })}
              {!settings.panelButtonsInTitleBar && panelToggles["ai chat"] && (
                <PanelButton panel="ai chat" place="ribbon" {...panelToggles["ai chat"]} />
              )}
              {pluginUI.sidebarPanels.map((panel) => (
                <button
                  key={panel.id}
                  className={`ribbon-btn${openPluginPanels.includes(panel.id) ? " ribbon-btn-active" : ""}`}
                  title={panel.title}
                  onClick={() => togglePluginPanel(panel.id)}
                >
                  <PluginPanelIcon icon={panel.icon} />
                </button>
              ))}
            </div>
            <div className="ribbon-bottom">
              <button className="ribbon-btn" title="Settings" onClick={() => setShowSettings(true)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
            </div>
          </div>
        )}
        {!zenMode && (
          <Sidebar
            vault={activeVault}
            currentFile={activeTab}
            onFileSelect={openFile}
            onOpenToSide={(path) => { void openToSide(path); }}
            onNewVault={() => { void openSetupWizard(); }}
            onFileDelete={handleFileDelete}
            onFileRename={handleFileRename}
            onMoveFile={handleMoveFile}
            onMoveTo={moveToFolder}
            onChooseFolder={setToMove}
            homePins={homePins}
            onChangeIcon={(path, at) => { void pickNoteIcon(path, at); }}
            onNewFile={handleNewFile}
            onNewFolder={handleNewFolder}
            collapsed={sidebarCollapsed}
            width={sidebarWidth}
            onWidthChange={setSidebarWidth}
            onCollapse={handleToggleSidebar}
            expandedFolders={expandedFolders}
            onExpandedFoldersChange={setExpandedFolders}
            fileOrder={fileOrder}
            onFileOrderChange={setFileOrder}
            refreshTrigger={sidebarRefresh}
            onTrashFile={handleTrashFileFromSidebar}
            onAnalyzeNote={handleAnalyzeSidebarNote}
            renamePath={renamePath}
            onExportZip={(path, isDirectory) => { void exportZip(path, isDirectory); }}
            onToggleBookmark={(path, isDirectory) => toggleBookmark(isDirectory ? "folder" : "file", path)}
            deletedFiles={settings.deletedFiles}
            fileSort={settings.fileSort}
            onFileSortChange={(fileSort) => handleSettingsChange({ ...settings, fileSort })}
            reveal={revealFile}
            titleFromProperty={settings.titleFromProperty}
            titleFromHtml={settings.titleFromHtml}
            noteIcons={noteIcons}
            noteColors={noteColors}
            newNoteText={(filePath, text) => newNoteText(filePath, text, dateStamp)}
            folderNotes={settings.folderNotes}
            folderNoteAutoCreate={settings.folderNoteAutoCreate}
            onStatusNote={showStatusNote}
            onCreateFolderNote={createFolderNote}
          />
        )}

        {/* Editor */}
        <div className="flex-1 overflow-hidden bg-[var(--bg-primary)] flex flex-col" data-vault-path={activeVault?.path || ""} data-open-file={currentTab?.filePath || ""} onContextMenu={handleEditorContextMenu}>
          {webReaderUrl !== null ? (
            <WebViewer
              // One reader: its name lets it keep its history and its place while another tab is in front.
              tabId="reader"
              url={webReaderUrl}
              onNavigate={setWebReaderUrl}
              onOpenExternal={(url) => { void window.electronAPI?.openExternal(url); }}
              onSaveNote={saveWebPage}
              onClose={() => {
                // Closed for good: its history goes with it. (Loaded this way because the reader is not part of the first page load.)
                void import("@/components/WebViewer").then((m) => m.forgetWebTab("reader"));
                setWebReaderUrl(null);
              }}
            />
          ) : currentTab && !currentTab.kind ? (
            <SplitPane
              left={
                <div className="flex flex-col h-full overflow-hidden" style={mainFont}>
                  {settings.inlineTitle && (
                    <DocumentTitle
                      filePath={currentTab.filePath}
                      onRename={handleRenameCurrentFile}
                      icon={noteIcons?.get(titleKey(currentTab.filePath)) ?? null}
                      onIconClick={(at) => { void pickNoteIcon(currentTab.filePath, at); }}
                      color={noteColors?.get(titleKey(currentTab.filePath)) ?? null}
                      dir={canHoldFavorite(currentTab.filePath) ? noteDirection(content, textDirectionOf(settings.textDirection)) : undefined}
                    />
                  )}
                  {!zenMode &&
                    toolbarOnTop(settings.formattingToolbar) &&
                    !isBoardFile(currentTab.filePath) &&
                    !isBoardContent(content) &&
                    !htmlTab &&
                    viewMode !== "view" &&
                    viewMode !== "mindmap" && (
                      <FormattingToolbar
                        onAction={handleCommandExecute}
                        onHighlightColor={(at) => {
                          const view = editorViewRef.current;
                          if (view) showHighlightPalette(view, at);
                        }}
                      />
                    )}
                  {(viewMode === "live" || viewMode === "view") && propertiesEditor}
                  <div className="flex-1 overflow-hidden">
                    {htmlTab ? (
                      renderHtml(currentTab, readingPlaces.main, handleContentChange, handleEditorViewReady)
                    ) : (isBoardFile(currentTab.filePath) || isBoardContent(content)) && viewMode !== "source" ? (
                      <BoardView content={content} onChange={handleContentChange} />
                    ) : viewMode === "view" ? (
                      <ReadOnlyView content={content} onChange={handleContentChange} onViewReady={handleReadViewReady} notePath={currentTab.filePath} position={linePosition} places={readingPlaces.main} />
                    ) : viewMode === "mindmap" ? (
                      <MindmapView key={currentTab.filePath} content={content} title={fileNameOf(currentTab.filePath).replace(/\.(md|markdown)$/i, "")} notePath={currentTab.filePath} position={linePosition} onOpenLine={openNoteAtLine} onReady={handleMindmapReady} />
                    ) : viewMode === "source" || viewMode === "split" ? (
                      <SourceEditor content={content} onChange={handleContentChange} onViewReady={handleEditorViewReady} vaultPath={activeVault?.path} notePath={currentTab.filePath} position={linePosition} scrollLink={scrollLink.text} places={readingPlaces.main} />
                    ) : (
                      <Editor content={content} onChange={handleContentChange} onViewReady={handleEditorViewReady} vaultPath={activeVault?.path} notePath={currentTab.filePath} position={linePosition} hideProperties focusMode={focusMode} places={readingPlaces.main} />
                    )}
                  </div>
                </div>
              }
              right={
                previewShown ? (
                  <div className="flex flex-col h-full overflow-hidden" style={sideFont}>
                    {propertiesEditor}
                    <div className="flex-1 overflow-hidden">
                      <ReadOnlyView content={content} onChange={handlePreviewChange} onViewReady={handleReadViewReady} notePath={currentTab.filePath} scrollLink={scrollLink.note} places={readingPlaces.preview} />
                    </div>
                  </div>
                ) : sideTabState ? (
                  <div ref={splitPaneRef} className="flex flex-col h-full overflow-hidden" style={sideFont}>
                    <div className="split-head">
                      <span>{fileNameOf(sideTabState.filePath)}</span>
                      <button type="button" className="bl-close" onClick={handleCloseSplit} title="Close split" aria-label="Close split">
                        <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                      </button>
                    </div>
                    <div className="flex-1 overflow-hidden">
                      {isHtmlFile(sideTabState.filePath) ? (
                        renderHtml(sideTabState, readingPlaces.side, handleSplitContentChange, (view) => { splitEditorViewRef.current = view; })
                      ) : (isBoardFile(sideTabState.filePath) || isBoardContent(splitContent)) && sideMode !== "source" ? (
                        <BoardView content={splitContent} onChange={handleSplitContentChange} />
                      ) : sideMode === "view" ? (
                        <ReadOnlyView content={splitContent} onChange={handleSplitContentChange} onViewReady={(view) => { splitReadViewRef.current = view; }} notePath={sideTabState.filePath} places={readingPlaces.side} />
                      ) : sideMode === "source" ? (
                        <SourceEditor content={splitContent} onChange={handleSplitContentChange} onViewReady={(view) => { splitEditorViewRef.current = view; }} vaultPath={activeVault?.path} notePath={sideTabState.filePath} places={readingPlaces.side} />
                      ) : (
                        // The YAML is shown here, folded, unless properties are hidden everywhere. The editor takes that up when it is made.
                        <Editor
                          key={settings.hideProperties === "always" ? "without-properties" : "with-properties"}
                          content={splitContent}
                          onChange={handleSplitContentChange}
                          onViewReady={(view) => { splitEditorViewRef.current = view; }}
                          vaultPath={activeVault?.path}
                          notePath={sideTabState.filePath}
                          places={readingPlaces.side}
                          hideProperties={settings.hideProperties === "always"}
                          focusMode={false}
                        />
                      )}
                    </div>
                  </div>
                ) : null
              }
              splitRatio={splitRatio}
              onSplitRatioChange={setSplitRatio}
              direction="horizontal"
            />
          ) : !currentTab ? (
            settings.homeNotes && activeVault && pinned.length > 0 ? (
              <PinnedNotes
                key={activeVault.id}
                vaultPath={activeVault.path}
                notes={pinned}
                onChange={changePins}
                onOpen={(path) => { void openFile(path); }}
                iconOf={(path) => noteIcons?.get(titleKey(path)) ?? null}
              >
                {homeScreen(true)}
              </PinnedNotes>
            ) : (
              homeScreen(false)
            )
          ) : currentTab.kind === "canvas" && activeVault ? (
            <Canvas
              filePath={currentTab.filePath}
              vaultPath={activeVault.path}
              onSave={async (c) => { if (window.electronAPI) await window.electronAPI.writeFile(currentTab.filePath, c); }}
              onFileSelect={(f, page) => {
                // A PDF card that shows a page opens the PDF at that page.
                if (page) setPdfPageRequest({ filePath: f, page, tick: Date.now() });
                void openFile(f);
              }}
              onClose={() => closeTab(currentTab.filePath)}
            />
          ) : currentTab.kind === "base" && activeVault ? (
            <BaseView filePath={currentTab.filePath} vaultPath={activeVault.path} onOpenFile={openFile} />
          ) : currentTab.kind === "image" ? (
            <ImageViewer filePath={currentTab.filePath} />
          ) : currentTab.kind === "media" ? (
            // The key: each file gets a viewer of its own, which starts out loading.
            <MediaViewer key={currentTab.filePath} filePath={currentTab.filePath} />
          ) : currentTab.kind === "model" ? (
            <ModelViewer key={currentTab.filePath} filePath={currentTab.filePath} />
          ) : currentTab.kind === "pdf" && activeVault ? (
            <PDFViewer
              filePath={currentTab.filePath}
              vaultPath={activeVault.path}
              onExportedNote={(mdPath) => { openFile(mdPath); setSidebarRefresh((k) => k + 1); }}
              onClose={() => closeTab(currentTab.filePath)}
              initialPage={pdfPageRequest?.filePath === currentTab.filePath ? pdfPageRequest.page : undefined}
              pageRequest={pdfPageRequest?.tick}
            />
          ) : null}
        </div>

        {/* Editor context menu */}
        {editorContextMenu && (
          <ContextMenu
            x={editorContextMenu.x}
            y={editorContextMenu.y}
            items={getEditorContextMenuItems()}
            onClose={() => setEditorContextMenu(null)}
          />
        )}

        {/* Right side panels */}
        {showVersionHistory && currentTab && (
          <ResizablePanel id="version-history" defaultWidth={260}>
            <VersionHistoryPanel
              note={
                currentTab.kind
                  ? { notice: "Only notes and HTML files have a version history." }
                  : !activeVault || !inVault(activeVault, currentTab.filePath)
                    ? { notice: "Versions are kept of the files in the vault only." }
                    : { filePath: currentTab.filePath, vaultPath: activeVault.path, saved: currentTab.savedContent, content }
              }
              onRestore={restoreText}
              onClose={() => setShowVersionHistory(false)}
            />
          </ResizablePanel>
        )}
        {showOutline && currentTab && (
          <ResizablePanel id="outline" defaultWidth={220}>
            <OutlinePanel
              note={currentTab.kind || htmlTab ? { notice: "Only notes have an outline." } : { content }}
              position={linePosition}
              onHeadingClick={handleHeadingClick}
              onClose={() => setShowOutline(false)}
            />
          </ResizablePanel>
        )}
        {showFootnotes && currentTab && !currentTab.kind && (
          <ResizablePanel id="footnotes" defaultWidth={260}>
            <FootnotesPanel
              content={content}
              onLineClick={handleLineClick}
              onClose={() => setShowFootnotes(false)}
            />
          </ResizablePanel>
        )}
        {showNoteProperties && currentTab && (
          <ResizablePanel id="note-properties" defaultWidth={300}>
            <NotePropertiesPanel
              note={
                currentTab.kind
                  ? { notice: "Only notes and HTML files have properties." }
                  : htmlTab
                    ? { filePath: currentTab.filePath, html: content }
                    : isBoardFile(currentTab.filePath) || isBoardContent(content)
                      ? { notice: "A board's properties are not shown here." }
                      : { filePath: currentTab.filePath, content }
              }
              onChange={applyTextEdit}
              types={propertyTypes}
              onTypeChange={changePropertyType}
              vaultPath={activeVault?.path ?? null}
              addRequested={addPropertyIn !== null && addPropertyIn === currentTab.filePath}
              onAddStarted={addPropertyStarted}
              onClose={() => showNotePropertiesPane(false)}
            />
          </ResizablePanel>
        )}
        {showAllProperties && activeVault && (
          <ResizablePanel id="all-properties" defaultWidth={260}>
            <AllPropertiesPanel
              vaultPath={activeVault.path}
              types={propertyTypes}
              onTypeChange={changePropertyType}
              onSearch={(query) => { setVaultSearchQuery(query); setShowVaultSearch(true); }}
              onClose={() => setShowAllProperties(false)}
            />
          </ResizablePanel>
        )}
        {showBacklinks && activeVault && currentTab && (
          <ResizablePanel id="backlinks" defaultWidth={260}>
            <BacklinksPanel
              filePath={currentTab.filePath}
              vaultPath={activeVault.path}
              content={currentTab.content}
              onContentChange={applyTextEdit}
              onFileOpen={openFileAtLine}
              onClose={() => setShowBacklinks(false)}
            />
          </ResizablePanel>
        )}
        {pluginUI.sidebarPanels
          .filter((panel) => openPluginPanels.includes(panel.id))
          .map((panel) => (
            <ResizablePanel key={panel.id} id={`plugin-${panel.id}`} defaultWidth={260}>
              <PluginSidebarPanel
                panel={panel}
                onClose={() => togglePluginPanel(panel.id)}
              />
            </ResizablePanel>
          ))}
        <TagPane
          vaultPath={activeVault?.path || ""}
          onTagClick={() => {}}
          onFileSelect={openFile}
          visible={showTagPane}
          show={tagToShow}
          onClose={() => setShowTagPane(false)}
        />
        <BookmarksPanel
          store={shownBookmarks}
          vaultPath={activeVault?.path || ""}
          currentFile={activeTab}
          onOpen={openBookmark}
          onChange={changeBookmarks}
          visible={showBookmarks}
          onClose={() => showBookmarksPane(false)}
        />
        {showLintPanel && currentTab && activeVault && (
          <ResizablePanel id="lint" defaultWidth={250}>
            <LintPanel
              content={content}
              vaultPath={activeVault.path}
              filePath={currentTab.filePath}
              onLineClick={handleLineClick}
              onClose={() => setShowLintPanel(false)}
            />
          </ResizablePanel>
        )}
        {showCalendar && activeVault && (
          <ResizablePanel id="calendar" defaultWidth={272}>
            <CalendarPanel
              key={activeVault.path}
              vaultPath={activeVault.path}
              caseless={platform === "win32"}
              activeFile={activeTab}
              onOpenFile={openFileAtLine}
              onCreateDailyNote={(date) => { void handleCreateDailyNote(date); }}
              onClose={() => showCalendarPane(false)}
              secondCalendar={secondCalendarOf(settings.secondCalendar)}
              weekStart={weekStartDay(settings.weekStart)}
            />
          </ResizablePanel>
        )}
        {showTrash && activeVault && (
          <ResizablePanel id="trash" defaultWidth={260}>
            <TrashPanel
              key={`trash:${activeVault.path}`}
              vaultPath={activeVault.path}
              changes={sidebarRefresh + vaultFilesTick}
              toSystem={settings.deletedFiles === "system"}
              onRestored={() => setSidebarRefresh((k) => k + 1)}
              onNotice={showStatusNote}
              onClose={() => setShowTrash(false)}
            />
          </ResizablePanel>
        )}
        {showAiChat && (
          <ResizablePanel id="ai-chat" defaultWidth={320}>
            <AiChatPanel
              settings={settings}
              note={currentTab && !currentTab.kind ? { name: noteTitleOf(currentTab.filePath), text: content } : null}
              onOpenSettings={() => {
                setSettingsSection("ai");
                setShowSettings(true);
              }}
              onSaveNote={activeVault ? saveAiAnswer : undefined}
              onClose={() => setShowAiChat(false)}
            />
          </ResizablePanel>
        )}
      </div>

      {/* Status bar */}
      {!zenMode && (
        <div className="flex items-center justify-between h-6 px-3 bg-[var(--bg-secondary)] border-t border-[var(--border)] text-[10px] text-[var(--text-muted)] select-none shrink-0">
          <div className="flex items-center gap-3">
            {currentTab && !currentTab.kind && <span>{VIEW_MODE_NAMES[shownMode]}</span>}
            {activeVault && <span>{activeVault.name}</span>}
            {activeTab && (
              <span className="truncate max-w-md">
                {activeVault ? activeTab.replace(activeVault.path, "~") : activeTab}
              </span>
            )}
            <VimMode />
            {statusNote && (
              <span className="text-[var(--text-secondary)]" role="status" aria-live="polite">
                {statusNote}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            {currentTab && (
              <span
                className={currentTab.externalConflict ? "text-[var(--red)]" : isDirty ? "text-[var(--yellow)]" : "text-[var(--green)]"}
                title={currentTab.externalConflict ? "The file changed on disk. Autosave is paused; saving requires confirmation." : undefined}
              >
                {currentTab.externalConflict ? "external change" : isDirty ? "unsaved" : "saved"}
              </span>
            )}
            {(activeVault?.gitRemote || settings.extraSyncProvider !== "none") && (
              <button
                onClick={handleGitSync}
                className={`statusbar-sync${syncStatus === "syncing" ? " syncing" : ""}${syncStatus === "error" ? " sync-error" : ""}`}
                title={syncStatus === "error" && syncError ? `Sync failed — click to retry.\n${syncError}` : lastSyncTime ? `Last synced: ${lastSyncTime.toLocaleTimeString()}` : "Click to sync"}
              >
                <svg width="10" height="10" viewBox="0 0 16 16" fill="none" className={syncStatus === "syncing" ? "spin" : ""}>
                  <path d="M2 8a6 6 0 0110.5-4M14 8a6 6 0 01-10.5 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  <path d="M12 2v3h-3M4 14v-3h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {syncStatus === "syncing" ? "syncing" : syncStatus === "error" ? "sync failed" : !usingSelfHost && gitChanges > 0 ? `${gitChanges} changes` : lastSyncTime ? `synced ${lastSyncTime.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "sync"}
              </button>
            )}
            {currentTab && !currentTab.kind && canHoldFavorite(currentTab.filePath) && !isBoardContent(content) && (
              <TextDirectionButton content={content} onToggle={toggleTextDirection} />
            )}
            {currentTab && !currentTab.kind && (
              <>
                <span>{plural(countWords(content), "word", "words")}</span>
                <span>{content.split("\n").length} lines</span>
                <span>{content.length} chars</span>
              </>
            )}
            {!currentTab?.kind && pluginUI.statusBarItems.map((item) => (
              <span
                key={item.id}
                className={item.onClick ? "cursor-pointer hover:text-[var(--text-secondary)]" : ""}
                onClick={item.onClick}
                title={item.title}
              >
                {item.text}
              </span>
            ))}
          </div>
        </div>
      )}

      <SyncConflictNotice
        conflicts={conflictsFor(syncConflicts, activeVault?.path)}
        onOpen={(filePath) => { void openConflictCopy(filePath); }}
        onDismiss={() => setSyncConflicts((prev) => dismissConflicts(prev, activeVault?.path))}
      />

      {/* Settings */}
      {showSettings && (
        <SettingsModal
          settings={settings}
          hotkeys={hotkeys}
          platform={platform}
          vaultPath={activeVault?.path || ""}
          vault={activeVault}
          onSettingsChange={handleSettingsChange}
          selfHostStatus={selfHostStatus}
          onSelfHostChange={async (id, connected) => {
            if (id !== syncVaultIdRef.current) throw new Error("Reopen this vault to finish connecting.");
            await handleSettingsChange({ ...settingsRef.current, extraSyncProvider: connected ? "selfhost" : "none" });
            if (!connected) setSelfHostRuns(prev => ({ ...prev, [id]: { busy: false } }));
          }}
          onSelfHostSync={syncSelfHostNow}
          onHotkeysChange={handleHotkeysChange}
          onVaultUpdate={(v) => { setActiveVault(v); setVaults((prev) => prev.map((x) => x.id === v.id ? v : x)); }}
          onOpenPlugins={() => { setShowSettings(false); setShowPluginManager(true); }}
          onOpenSnippets={() => { setShowSettings(false); setShowCSSSnippets(true); }}
          pluginTabs={pluginUI.settingsTabs}
          beforeRestart={settleBeforeQuit}
          initialSection={settingsSection}
          onClose={() => {
            setShowSettings(false);
            setSettingsSection("general");
          }}
        />
      )}

      {/* Quick open (Ctrl+P) */}
      {showQuickOpen && activeVault && (
        <QuickOpen
          vaultPath={activeVault.path}
          onSelect={openFile}
          onClose={() => { setShowQuickOpen(false); setQuickOpenQuery(""); }}
          initialQuery={quickOpenQuery}
          onSearchText={(query) => { setVaultSearchQuery(query); setShowVaultSearch(true); }}
        />
      )}

      {/* The file the pointer rests on, in the file list or the tab bar (issue 179) */}
      {settings.hoverPreviews && (
        <HoverPreview vault={activeVault} openText={(path) => tabs.find((t) => t.filePath === path && !t.kind)?.content} />
      )}

      {/* The icon of a note or a vault (issues 177 and 184) */}
      {iconPicker && (
        <EmojiPicker
          at={iconPicker.at}
          title={iconPicker.title}
          current={iconPicker.current}
          removable={iconPicker.removable}
          onPick={(emoji) => { void (("vault" in iconPicker) ? setVaultIcon(iconPicker.vault, emoji) : setIconOfNote(iconPicker.note, emoji)); }}
          onClose={() => setIconPicker(null)}
        />
      )}

      {/* The folder something is to be moved to (issue 178) */}
      {toMove && activeVault && (
        <FolderPicker
          vault={activeVault}
          paths={toMove}
          prompt={toMove.length === 1 ? `Move “${noteTitleOf(toMove[0])}” to…` : `Move ${toMove.length} files to…`}
          onPick={(folder) => { void moveToFolder(toMove, folder); }}
          onClose={() => setToMove(null)}
        />
      )}

      {/* The files last opened (Ctrl+J) */}
      {recentNotes && activeVault && (
        <QuickOpen
          vaultPath={activeVault.path}
          recent={recentNotes}
          onSelect={openFile}
          onClose={() => setRecentNotes(null)}
        />
      )}

      {/* Vault search (Ctrl+Shift+F) */}
      {showImport && activeVault && (
        <ImportModal
          vaultPath={activeVault.path}
          onImported={(folder) => {
            // New notes: the file list, the index and anything drawn from them start afresh.
            invalidateVaultIndex();
            setSidebarRefresh((k) => k + 1);
            if (folder) {
              const first = folder.split("/")[0];
              setExpandedFolders((open) => {
                const path = childPath(activeVault.path, first);
                return open.includes(path) ? open : [...open, path];
              });
            }
          }}
          onClose={() => setShowImport(false)}
        />
      )}
      {showWorkspaces && activeVault && (
        <WorkspacesModal
          store={layoutStore}
          onSave={saveLayoutAs}
          onLoad={(name) => { void loadLayout(name); }}
          onRename={(from, to) => changeLayouts((store) => renameLayout(store, from, to))}
          onDelete={(name) => changeLayouts((store) => removeLayout(store, name))}
          onClose={() => setShowWorkspaces(false)}
        />
      )}
      {showVaultSearch && activeVault && (
        <VaultSearch
          vaultPath={activeVault.path}
          initialQuery={vaultSearchQuery}
          onSelect={openFileAtLine}
          onClose={() => { setShowVaultSearch(false); setVaultSearchQuery(""); }}
          isBookmarked={(q) => bookmarks.items.some((b) => b.kind === "search" && b.target === q)}
          onToggleBookmark={(q) => toggleBookmark("search", q)}
        />
      )}

      {/* Command palette (Ctrl+Shift+P) */}
      {showCommandPalette && (
        <CommandPalette
          hotkeys={hotkeys}
          platform={platform}
          recentActions={recentCommands}
          pluginCommands={pluginUI.commands}
          onExecute={handleCommandExecute}
          onRunPluginCommand={runPluginCommand}
          onRecent={handleRecentCommand}
          onClose={() => setShowCommandPalette(false)}
        />
      )}

      {/* Graph view */}
      {showGraphView && activeVault && (
        <GraphView
          vaultPath={activeVault.path}
          currentFile={activeTab}
          startLocal={graphStartsLocal}
          onFileSelect={(f) => { openFile(f); setShowGraphView(false); }}
          onClose={() => setShowGraphView(false)}
        />
      )}

      {/* Template picker */}
      {showTemplatePicker && activeVault && (
        <TemplatePicker
          vaultPath={activeVault.path}
          noteTitle={(currentTab && noteTitleOf(currentTab.filePath)) || "Untitled"}
          onInsert={(tpl) => {
            if (editorViewRef.current) {
              const view = editorViewRef.current;
              const pos = view.state.selection.main.head;
              view.dispatch({ changes: { from: pos, insert: tpl } });
              // The picker had the focus: without this Ctrl+Z would not take the template out again.
              view.focus();
            }
            setShowTemplatePicker(false);
          }}
          onClose={() => setShowTemplatePicker(false)}
        />
      )}

      {/* Note composer */}
      {showNoteComposer && activeVault && (
        <NoteComposer
          vaultPath={activeVault.path}
          currentFile={activeTab}
          currentContent={content}
          onClose={() => setShowNoteComposer(false)}
          onFileSelect={openFile}
          onContentChange={handleContentChange}
          newNoteText={(filePath, text) => newNoteText(filePath, text, dateStamp)}
        />
      )}

      {/* File recovery */}
      {showFileRecovery && activeVault && currentTab && (
        <FileRecovery
          vaultPath={activeVault.path}
          currentFile={currentTab.filePath}
          currentContent={content}
          onRestore={(restored) => { void restoreText(restored); setShowFileRecovery(false); }}
          onClose={() => setShowFileRecovery(false)}
        />
      )}

      {/* Audio recorder */}
      {showAudioRecorder && activeVault && (
        <AudioRecorder
          vaultPath={activeVault.path}
          notePath={activeTab}
          onInsert={(link) => {
            if (editorViewRef.current) {
              const view = editorViewRef.current;
              const pos = view.state.selection.main.head;
              view.dispatch({ changes: { from: pos, insert: link } });
            }
            setShowAudioRecorder(false);
          }}
          onClose={() => setShowAudioRecorder(false)}
        />
      )}

      {/* Attachment manager */}
      {showAttachments && activeVault && (
        <AttachmentManager
          vaultPath={activeVault.path}
          notePath={activeTab}
          onInsert={(link) => {
            if (editorViewRef.current) {
              const view = editorViewRef.current;
              const pos = view.state.selection.main.head;
              view.dispatch({ changes: { from: pos, insert: link } });
            }
            setShowAttachments(false);
          }}
          onClose={() => setShowAttachments(false)}
        />
      )}

      {/* Slide presentation */}
      {showSlidePresentation && (
        <SlidePresentation
          content={content}
          onClose={() => setShowSlidePresentation(false)}
        />
      )}

      {/* Plugin manager */}
      {showPluginManager && activeVault && (
        <PluginManagerModal
          key={activeVault.path}
          vaultPath={activeVault.path}
          plugins={pluginInstances}
          onTogglePlugin={async (id, enabled) => {
            await plugins.manager?.setPluginEnabled(id, enabled);
          }}
          onInstallPlugin={async () => {
            const pm = plugins.manager;
            const folder = await window.electronAPI?.openFolder();
            if (!folder || !pm) return;
            try {
              await pm.installPlugin(folder);
              await pm.loadAllEnabled();
            } catch {}
          }}
          onUninstallPlugin={async (id) => {
            await plugins.manager?.uninstallPlugin(id);
          }}
          onClose={() => setShowPluginManager(false)}
        />
      )}

      {/* CSS Snippets */}
      {showCSSSnippets && activeVault && (
        <CSSSnippets
          key={activeVault.path}
          vaultPath={activeVault.path}
          snippets={cssSnippets}
          onSnippetsChange={(snips) => {
            setCSSSnippets(snips);
            refreshSnippets(snips);
          }}
          onClose={() => setShowCSSSnippets(false)}
        />
      )}

      {/* Drawing Editor */}
      {drawingFile && activeVault && (
        <DrawingEditor
          filePath={drawingFile}
          vaultPath={activeVault.path}
          onSave={() => setSidebarRefresh((k) => k + 1)}
          onClose={() => closeTab(drawingFile)}
        />
      )}


      {/* Publish Preview */}
      {showPublish && currentTab && activeVault && (
        <PublishPreview
          content={content}
          title={noteTitleOf(currentTab.filePath) || "note"}
          vaultPath={activeVault.path}
          onClose={() => setShowPublish(false)}
        />
      )}

      {/* Flashcard Review */}
      {showFlashcards && activeVault && (
        <FlashcardReview
          vaultPath={activeVault.path}
          onFileSelect={(f) => { openFile(f); setShowFlashcards(false); }}
          onClose={() => setShowFlashcards(false)}
        />
      )}

      {/* Live Collaboration */}
      {showCollab && (
        <CollabPanel
          content={content}
          onContentChange={handleContentChange}
          onClose={() => setShowCollab(false)}
        />
      )}

      {/* Note History */}
      {showNoteHistory && activeVault && currentTab && (
        <NoteHistory
          filePath={currentTab.filePath}
          vaultPath={activeVault.path}
          currentContent={content}
          onRestore={(restored) => { void restoreText(restored); setShowNoteHistory(false); }}
          onClose={() => setShowNoteHistory(false)}
        />
      )}

      {/* Time Scrubber */}
      {showTimeScrubber && activeVault && currentTab && (
        <TimeScrubber
          filePath={currentTab.filePath}
          vaultPath={activeVault.path}
          currentContent={content}
          onRestore={(restored) => { void restoreText(restored); setShowTimeScrubber(false); }}
          onClose={() => setShowTimeScrubber(false)}
        />
      )}

      {/* Vault Insights */}
      {showVaultInsights && activeVault && (
        <VaultInsights
          vaultPath={activeVault.path}
          onFileSelect={(f) => { openFile(f); setShowVaultInsights(false); }}
          onClose={() => setShowVaultInsights(false)}
        />
      )}

      {showKnowledgeIngest && activeVault && (
        <KnowledgeIngest
          vaults={vaults}
          activeVaultId={activeVault.id}
          initialSource={knowledgeSource}
          onClose={() => { setShowKnowledgeIngest(false); setKnowledgeSource(null); }}
          onApplied={handleKnowledgeApplied}
          isFileDirty={isKnowledgeTargetDirty}
        />
      )}

      {imageDialog && <ImageDialog {...imageDialog} vaultPath={activeVault?.path} onClose={closeImageDialog} />}
      {linkDialog && <LinkDialog draft={linkDialog.draft} onSubmit={submitLink} onCancel={closeLinkDialog} />}

      <ConfirmDialogHost />
    </div>
  );
}
