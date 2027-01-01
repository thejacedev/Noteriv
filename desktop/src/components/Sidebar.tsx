"use client";

import { nameKey } from "@/lib/name-key";
import { useState, useEffect, useCallback, useMemo, useRef, createContext, useContext, useSyncExternalStore } from "react";
import { FILE_SORTS, sortFileEntries, type FileSort } from "@/lib/file-list";
import { childPath, copyNameOf, fileNameOf, noteTitleOf, parentFolderOf } from "@/lib/file-path";
import { FILE_LIST_DRAG } from "@/lib/drag-kinds";
import { hoverPreviewsShown, onHoverPreviewsChange, previewKind } from "@/lib/hover-previews";
import { noteTitleMap, titleKey } from "@/lib/note-titles";
import { loadHtmlTitles } from "@/lib/html-head";
import { loadVaultIndex } from "@/lib/vault-index";
import { existingFolderNote, folderNoteKey, folderNoteKeys, folderNoteRename } from "@/lib/folder-notes";
import { tabKindOf } from "@/lib/tab-kind";
import { canHoldFavorite } from "@/lib/bookmarks-in-notes";
import type { HomePins } from "@/lib/pinned-notes";
import { canMoveInto, folderTargets, moveMenu } from "@/lib/move-to-folder";
import ContextMenu, { ContextMenuItem } from "./ContextMenu";
import { confirmDialog } from "./ConfirmDialog";

interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
}

interface SidebarProps {
  vault: Vault | null;
  currentFile: string | null;
  /**
   * Open a file: in a new tab whatever the settings say (a middle click,
   * Open in New Tab), in place of the open tab (Open in Current Tab), or as
   * a note just made.
   */
  onFileSelect: (filePath: string, how?: { newTab?: boolean; currentTab?: boolean; newNote?: boolean }) => void;
  /** Show a note in the split pane, beside the one in front (issue 110). */
  onOpenToSide?: (filePath: string) => void;
  /** Make or choose a vault, for when there is none: a note opened by itself needs none (issue 130). */
  onNewVault?: () => void;
  onFileDelete: (filePath: string) => void;
  onFileRename: (oldPath: string, newPath: string) => void;
  onMoveFile: (sourcePath: string, destDir: string) => void;
  /** Moves files and folders into a folder, one after the other, and says how it went (issue 178). */
  /** Moves files and folders into a folder, and says so. Gives how many were moved. */
  onMoveTo?: (paths: string[], folder: string) => Promise<number>;
  /** The notes on the home screen, where they are shown (issue 181). */
  homePins?: HomePins;
  /** Asks for a note's icon, at a point on screen (issue 177). */
  onChangeIcon?: (notePath: string, at: { x: number; y: number }) => void;
  /** Asks which folder to move them to, from the list of all of them. */
  onChooseFolder?: (paths: string[]) => void;
  /** Renames a file or folder, updating links to it. Falls back to a plain rename when absent. */
  renamePath?: (oldPath: string, newPath: string) => Promise<boolean>;
  onNewFile: () => void;
  onNewFolder: () => void;
  collapsed: boolean;
  width: number;
  onWidthChange: (width: number) => void;
  onCollapse: () => void;
  expandedFolders: string[];
  onExpandedFoldersChange: (folders: string[]) => void;
  fileOrder: Record<string, string[]>;
  onFileOrderChange: (order: Record<string, string[]>) => void;
  refreshTrigger?: number;
  onTrashFile?: (filePath: string) => void;
  /** Where a deleted file goes: the app's own trash, or the system's. */
  deletedFiles?: "noteriv" | "system";
  onAnalyzeNote?: (filePath: string) => void;
  /** Packs a folder, a note or the whole vault into a .zip (issue 112). */
  onExportZip?: (path: string, isDirectory: boolean) => void;
  /** Adds or removes a bookmark for a note or a folder. */
  onToggleBookmark?: (path: string, isDirectory: boolean) => void;
  /** How the list is ordered, and what to do when the user picks another order. */
  fileSort?: FileSort;
  onFileSortChange?: (sort: FileSort) => void;
  /** A file to scroll to; `tick` changes each time it is asked for. */
  reveal?: { path: string; tick: number } | null;
  /** List notes under their `title` property, where they have one (issue 68). */
  titleFromProperty?: boolean;
  /** List HTML files under the title of their page, where they have one (issue 128). */
  titleFromHtml?: boolean;
  /** Notes' icons by `titleKey` of their paths (issue 111). Null while the setting is off. */
  noteIcons?: Map<string, string> | null;
  /** The colour of each note that has one, by `titleKey` of its path, when colours are shown (issue 116). */
  noteColors?: Map<string, string> | null;
  /** The text a new note starts with, given what it would have: the app may add properties to it. */
  newNoteText?: (filePath: string, text: string) => string;
  /** Folder notes (issue 82): a click on a folder's name opens the note inside it named after it. */
  folderNotes?: boolean;
  /** Give each new folder its note at once. */
  folderNoteAutoCreate?: boolean;
  /** Makes a folder's note (from the template in the settings) and opens it when asked. */
  onCreateFolderNote?: (folderPath: string, open: boolean) => Promise<boolean>;
  /** Says something went wrong, in the status bar. */
  onStatusNote?: (message: string) => void;
}

interface ContextMenuData {
  x: number;
  y: number;
  entry: FileEntry;
  parentDir: string;
}

type ContextMenuState = ContextMenuData | null;

type DropIndicator = {
  type: "between";
  dirPath: string;
  index: number;
} | {
  type: "into";
  dirPath: string;
};

/** The order the file list is in, for every folder at every depth. */
const FileSortContext = createContext<FileSort>("manual");

/** Notes' titles by `titleKey` of their paths, when notes are listed under their titles. */
const NoteTitlesContext = createContext<Map<string, string> | null>(null);
/** Notes' icons by `titleKey` of their paths, when the list shows them. */
const NoteIconsContext = createContext<Map<string, string> | null>(null);
const NoteColorsContext = createContext<Map<string, string> | null>(null);
/** With folder notes on: which folders have one, and how to open it. Null while the setting is off. */
const FolderNotesContext = createContext<{
  keys: Set<string>;
  open: (folderPath: string, notePath: string, how?: { newTab?: boolean }) => void;
} | null>(null);

function sortEntries(entries: FileEntry[], order: string[] | undefined, sort: FileSort = "manual"): FileEntry[] {
  return sortFileEntries(entries, sort, order);
}

function FolderItem({
  entry,
  index,
  depth,
  parentDir,
  currentFile,
  onFileSelect,
  expandedFolders,
  onToggleFolder,
  onContextMenu,
  renamingPath,
  renameValue,
  onRenameChange,
  onRenameSubmit,
  onRenameCancel,
  fileOrder,
  dropIndicator,
  refreshKey,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  onFolderDragOver,
  onFolderDrop,
  selectedFiles,
  onFileClick,
}: {
  entry: FileEntry;
  index: number;
  depth: number;
  parentDir: string;
  currentFile: string | null;
  onFileSelect: (path: string, how?: { newTab?: boolean; newNote?: boolean }) => void;
  expandedFolders: string[];
  onToggleFolder: (path: string) => void;
  onContextMenu: (e: React.MouseEvent, entry: FileEntry, parentDir: string) => void;
  renamingPath: string | null;
  renameValue: string;
  onRenameChange: (val: string) => void;
  onRenameSubmit: () => void;
  onRenameCancel: () => void;
  fileOrder: Record<string, string[]>;
  dropIndicator: DropIndicator | null;
  refreshKey: number;
  onDragStart: (e: React.DragEvent, entry: FileEntry, parentDir: string) => void;
  onDragOver: (e: React.DragEvent, parentDir: string, index: number) => void;
  onDragLeave: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onFolderDragOver: (e: React.DragEvent, folderPath: string) => void;
  onFolderDrop: (e: React.DragEvent, folderPath: string) => void;
  selectedFiles?: Set<string>;
  onFileClick?: (e: React.MouseEvent, entry: FileEntry) => boolean;
}) {
  const expanded = expandedFolders.includes(entry.path);
  const [children, setChildren] = useState<FileEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (expanded && !loaded && entry.isDirectory && window.electronAPI) {
      window.electronAPI.readDir(entry.path).then((entries) => {
        setChildren(entries);
        setLoaded(true);
      });
    }
  }, [expanded, loaded, entry.isDirectory, entry.path]);

  useEffect(() => {
    if (expanded && loaded && entry.isDirectory && window.electronAPI) {
      window.electronAPI.readDir(entry.path).then(setChildren);
    }
  }, [expanded, loaded, entry.isDirectory, entry.path, renamingPath, refreshKey]);

  // A folder with a note (issue 82): a click on its name opens the note,
  // and a click on the arrow or beside the name opens or closes the folder.
  const folderNotes = useContext(FolderNotesContext);
  const folderNote = entry.isDirectory && folderNotes ? existingFolderNote(entry.path, folderNotes.keys) : null;
  const folderNoteKeyOfEntry = folderNote ? folderNoteKey(folderNote) : null;

  const toggle = useCallback((e?: React.MouseEvent) => {
    if (entry.isDirectory) {
      const onName = !!(e?.target instanceof Element && e.target.closest(".sb-label"));
      if (folderNote && folderNotes && onName) folderNotes.open(entry.path, folderNote);
      else onToggleFolder(entry.path);
    } else {
      if (e && onFileClick && onFileClick(e, entry)) return;
      onFileSelect(entry.path);
    }
  }, [entry, onFileSelect, onToggleFolder, onFileClick, folderNote, folderNotes]);

  // A folder whose note is open is marked as the open one: the note has no row.
  const isActive =
    currentFile === entry.path || (!!folderNoteKeyOfEntry && !!currentFile && folderNoteKey(currentFile) === folderNoteKeyOfEntry);
  const isSelected = selectedFiles?.has(entry.path) ?? false;
  // A folder shows the title (issue 165), the icon and the colour of its
  // note, which has no row of its own.
  const notePath = entry.isDirectory ? folderNote : entry.path;
  // The title is only what the row shows: renaming, sorting and every
  // question about the file or folder still go by its name.
  const noteTitles = useContext(NoteTitlesContext);
  const title = (notePath && noteTitles?.get(titleKey(notePath))) || null;
  const noteIcons = useContext(NoteIconsContext);
  const noteColors = useContext(NoteColorsContext);
  const icon = (notePath && noteIcons?.get(titleKey(notePath))) || null;
  const color = (notePath && noteColors?.get(titleKey(notePath))) || null;
  const isRenaming = renamingPath === entry.path;

  const didFocusRef = useRef(false);
  useEffect(() => {
    if (isRenaming && renameInputRef.current && !didFocusRef.current) {
      didFocusRef.current = true;
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
    if (!isRenaming) didFocusRef.current = false;
  }, [isRenaming, renameValue]);

  const fileSort = useContext(FileSortContext);
  const sorted = sortEntries(children, fileOrder[entry.path], fileSort);

  const isFolderDropTarget = entry.isDirectory && dropIndicator?.type === "into" && dropIndicator.dirPath === entry.path;
  const showDropLineBefore = dropIndicator?.type === "between" && dropIndicator.dirPath === parentDir && dropIndicator.index === index;

  const indent = depth * 12 + 12;
  // The preview takes the place of the tooltip. A folder's is that of its note.
  const previews = useSyncExternalStore(onHoverPreviewsChange, hoverPreviewsShown, () => false);
  const previewed = entry.isDirectory ? folderNote : entry.path;
  const preview = previews && previewed && previewKind(previewed) ? previewed : undefined;

  // Build class for the row
  let rowClass = "sb-row";
  if (isActive) rowClass += " sb-active";
  if (isFolderDropTarget) rowClass += " sb-drop-target";
  if (entry.isDirectory) rowClass += " sb-folder";
  if (folderNote) rowClass += " sb-has-folder-note";

  return (
    <div>
      {showDropLineBefore && (
        <div className="sb-drop-line" style={{ marginLeft: `${indent}px` }} />
      )}
      <div
        draggable={!isRenaming}
        onDragStart={(e) => onDragStart(e, entry, parentDir)}
        onDragEnd={onDragEnd}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (entry.isDirectory) {
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            const y = e.clientY - rect.top;
            const h = rect.height;
            if (y < h * 0.25) onDragOver(e, parentDir, index);
            else if (y > h * 0.75) onDragOver(e, parentDir, index + 1);
            else onFolderDragOver(e, entry.path);
          } else {
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            const y = e.clientY - rect.top;
            if (y < rect.height / 2) onDragOver(e, parentDir, index);
            else onDragOver(e, parentDir, index + 1);
          }
        }}
        onDragLeave={onDragLeave}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (entry.isDirectory && dropIndicator?.type === "into" && dropIndicator.dirPath === entry.path) {
            onFolderDrop(e, entry.path);
          } else {
            onDrop(e);
          }
        }}
      >
        <button
          onClick={(e) => toggle(e)}
          // A middle click opens a file in a new tab, whatever "Open notes
          // in" says (issue 98), and a folder's note the same way (issue
          // 102). The press is held back so nothing scrolls, and the app's
          // guard keeps the primary selection from pasting.
          onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
          onMouseUp={(e) => {
            if (e.button !== 1) return;
            if (entry.isDirectory) {
              if (!folderNote || !folderNotes) return;
              e.preventDefault();
              folderNotes.open(entry.path, folderNote, { newTab: true });
              return;
            }
            e.preventDefault();
            onFileSelect(entry.path, { newTab: true });
          }}
          onContextMenu={(e) => onContextMenu(e, entry, parentDir)}
          className={`${rowClass}${isSelected ? " sb-selected" : ""}`}
          style={{ paddingLeft: `${indent}px` }}
          data-filepath={entry.isDirectory ? undefined : entry.path}
          data-preview={preview}
          title={preview ? undefined : folderNote ? `${entry.path}\nClick the name to open the folder's note, or middle-click to open it in a new tab` : entry.path}
        >
          {/* Indent guides */}
          {Array.from({ length: depth }, (_, i) => (
            <span key={i} className="sb-guide" style={{ left: `${i * 12 + 19}px` }} />
          ))}

          {/* Active indicator pill */}
          {isActive && <span className="sb-indicator" />}

          {entry.isDirectory && (
            <svg
              width="10"
              height="10"
              viewBox="0 0 10 10"
              className={`sb-chevron ${expanded ? "sb-chevron-open" : ""}`}
            >
              <path d="M3.5 2L7 5L3.5 8" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}

          {icon && <span className="sb-icon" aria-hidden="true">{icon}</span>}

          {isRenaming ? (
            <input
              ref={renameInputRef}
              value={renameValue}
              onChange={(e) => onRenameChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onRenameSubmit();
                if (e.key === "Escape") onRenameCancel();
              }}
              onBlur={onRenameSubmit}
              onClick={(e) => e.stopPropagation()}
              className="sb-rename"
            />
          ) : (
            <span
              className={folderNote ? "sb-label sb-label-folder-note" : "sb-label"}
              style={color ? { color } : undefined}
            >
              {title ?? entry.name.replace(/\.(md|markdown)$/i, "")}
            </span>
          )}
        </button>
      </div>

      {expanded && loaded && sorted.length > 0 && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDragOver(e, entry.path, sorted.length);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDrop(e);
          }}
        >
          {sorted.map((child, ci) => folderNoteKeyOfEntry && !child.isDirectory && folderNoteKey(child.path) === folderNoteKeyOfEntry ? null : (
            <FolderItem
              key={child.path}
              entry={child}
              index={ci}
              depth={depth + 1}
              parentDir={entry.path}
              currentFile={currentFile}
              onFileSelect={onFileSelect}
              expandedFolders={expandedFolders}
              onToggleFolder={onToggleFolder}
              onContextMenu={onContextMenu}
              renamingPath={renamingPath}
              renameValue={renameValue}
              onRenameChange={onRenameChange}
              onRenameSubmit={onRenameSubmit}
              onRenameCancel={onRenameCancel}
              fileOrder={fileOrder}
              dropIndicator={dropIndicator}
              refreshKey={refreshKey}
              onDragStart={onDragStart}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDrop={onDrop}
              onDragEnd={onDragEnd}
              onFolderDragOver={onFolderDragOver}
              onFolderDrop={onFolderDrop}
              selectedFiles={selectedFiles}
              onFileClick={onFileClick}
            />
          ))}
          {dropIndicator?.type === "between" && dropIndicator.dirPath === entry.path && dropIndicator.index === sorted.length && (
            <div className="sb-drop-line" style={{ marginLeft: `${(depth + 1) * 12 + 12}px` }} />
          )}
        </div>
      )}
    </div>
  );
}

export default function Sidebar({
  vault,
  currentFile,
  onFileSelect,
  onOpenToSide,
  onNewVault,
  onFileDelete,
  onFileRename,
  onMoveFile,
  onMoveTo,
  onChooseFolder,
  onChangeIcon,
  homePins,
  renamePath,
  onNewFile,
  onNewFolder,
  collapsed,
  width,
  onWidthChange,
  onCollapse,
  expandedFolders,
  onExpandedFoldersChange,
  fileOrder,
  onFileOrderChange,
  refreshTrigger,
  onTrashFile,
  deletedFiles = "noteriv",
  onAnalyzeNote,
  onExportZip,
  onToggleBookmark,
  fileSort = "manual",
  onFileSortChange,
  reveal,
  titleFromProperty = false,
  titleFromHtml = false,
  noteIcons = null,
  noteColors = null,
  newNoteText,
  folderNotes = false,
  folderNoteAutoCreate = false,
  onCreateFolderNote,
  onStatusNote,
}: SidebarProps) {
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  /** Every folder of the vault as it was when the menu was last opened, for "Move to Folder". */
  const [vaultFolders, setVaultFolders] = useState<string[]>([]);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const lastClickedFile = useRef<string | null>(null);

  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const dragSourceRef = useRef<{ entry: FileEntry; parentDir: string } | null>(null);

  const refreshEntries = useCallback(async () => {
    if (vault && window.electronAPI) {
      const e = await window.electronAPI.readDir(vault.path);
      setEntries(e);
    }
  }, [vault]);

  useEffect(() => {
    refreshEntries();
    setRefreshKey((k) => k + 1);
  }, [refreshEntries, refreshTrigger]);

  // The notes' titles, read again whenever the list is. Nothing is read
  // while the setting is off.
  const [loadedTitles, setLoadedTitles] = useState<{ vaultPath: string; titles: Map<string, string> } | null>(null);
  const vaultPath = vault?.path;
  useEffect(() => {
    if (!vaultPath || (!titleFromProperty && !titleFromHtml)) return;
    let current = true;
    void Promise.all([
      titleFromProperty ? loadVaultIndex(vaultPath, { fresh: true }).then(noteTitleMap) : null,
      titleFromHtml ? loadHtmlTitles(vaultPath).catch(() => null) : null,
    ]).then(([notes, pages]) => {
      if (current) setLoadedTitles({ vaultPath, titles: new Map([...(notes ?? []), ...(pages ?? [])]) });
    });
    return () => {
      current = false;
    };
  }, [titleFromProperty, titleFromHtml, vaultPath, refreshTrigger]);
  const noteTitles =
    (titleFromProperty || titleFromHtml) && loadedTitles && loadedTitles.vaultPath === vaultPath ? loadedTitles.titles : null;

  // Which folders have a note, read again whenever the list is. Nothing is
  // read while folder notes are off.
  const [loadedFolderNotes, setLoadedFolderNotes] = useState<{ vaultPath: string; keys: Set<string> } | null>(null);
  useEffect(() => {
    if (!folderNotes || !vaultPath) return;
    let current = true;
    loadVaultIndex(vaultPath, { fresh: true }).then((notes) => {
      if (current) setLoadedFolderNotes({ vaultPath, keys: folderNoteKeys(notes.map((n) => n.filePath)) });
    });
    return () => {
      current = false;
    };
  }, [folderNotes, vaultPath, refreshTrigger, refreshKey]);
  const folderNoteSet = folderNotes && loadedFolderNotes && loadedFolderNotes.vaultPath === vaultPath ? loadedFolderNotes.keys : null;

  // Opening a folder's note also opens the folder; it never closes it.
  const openFolderNote = useCallback((folderPath: string, notePath: string, how?: { newTab?: boolean; currentTab?: boolean }) => {
    onFileSelect(notePath, how);
    if (!expandedFolders.includes(folderPath)) onExpandedFoldersChange([...expandedFolders, folderPath]);
  }, [onFileSelect, expandedFolders, onExpandedFoldersChange]);
  const folderNotesValue = useMemo(
    () => (folderNoteSet ? { keys: folderNoteSet, open: openFolderNote } : null),
    [folderNoteSet, openFolderNote]
  );

  const [showSortMenu, setShowSortMenu] = useState(false);
  // The sort menu closes on a click anywhere else and on Escape.
  useEffect(() => {
    if (!showSortMenu) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target?.closest?.(".sidebar-sort-menu, [aria-haspopup='menu']")) setShowSortMenu(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowSortMenu(false);
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [showSortMenu]);

  // Scroll to a file the app wants shown. Its folders are opened by the app
  // first, so the row may take a moment to exist.
  const revealPath = reveal?.path;
  const revealTick = reveal?.tick;
  useEffect(() => {
    if (!revealPath) return;
    let tries = 0;
    const timer = setInterval(() => {
      const row = Array.from(document.querySelectorAll<HTMLElement>("[data-filepath]")).find(
        (el) => el.getAttribute("data-filepath") === revealPath
      );
      if (row) row.scrollIntoView({ block: "nearest" });
      if (row || ++tries > 10) clearInterval(timer);
    }, 80);
    return () => clearInterval(timer);
  }, [revealPath, revealTick]);

  const toggleFolder = useCallback((folderPath: string) => {
    onExpandedFoldersChange(
      expandedFolders.includes(folderPath)
        ? expandedFolders.filter((f) => f !== folderPath)
        : [...expandedFolders, folderPath]
    );
  }, [expandedFolders, onExpandedFoldersChange]);

  // Drag and drop
  const handleDragStart = useCallback((e: React.DragEvent, entry: FileEntry, parentDir: string) => {
    dragSourceRef.current = { entry, parentDir };
    e.dataTransfer.effectAllowed = "move";
    // Not as text, which would be typed into a note the row is let go over.
    e.dataTransfer.setData(FILE_LIST_DRAG, entry.path);
    if (e.currentTarget instanceof HTMLElement) e.currentTarget.style.opacity = "0.4";
  }, []);

  const handleDragEnd = useCallback(() => {
    dragSourceRef.current = null;
    setDropIndicator(null);
    document.querySelectorAll("[draggable]").forEach((el) => {
      (el as HTMLElement).style.opacity = "";
    });
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, dirPath: string, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDropIndicator({ type: "between", dirPath, index });
  }, []);

  const handleDragLeave = useCallback(() => {}, []);

  const handleFolderDragOver = useCallback((e: React.DragEvent, folderPath: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragSourceRef.current?.entry.path === folderPath) return;
    setDropIndicator({ type: "into", dirPath: folderPath });
  }, []);

  const handleFolderDrop = useCallback(async (e: React.DragEvent, folderPath: string) => {
    e.preventDefault();
    const source = dragSourceRef.current;
    if (!source) return;
    if (source.entry.path === folderPath) return;

    // Collect all files to move: selected files + dragged file
    const filesToMove = new Set(selectedFiles);
    filesToMove.add(source.entry.path);

    for (const filePath of filesToMove) {
      if (!canMoveInto(filePath, folderPath)) continue;
      onMoveFile(filePath, folderPath);
    }

    if (!expandedFolders.includes(folderPath)) {
      onExpandedFoldersChange([...expandedFolders, folderPath]);
    }
    setDropIndicator(null);
    dragSourceRef.current = null;
    setSelectedFiles(new Set());
    setTimeout(() => { refreshEntries(); setRefreshKey((k) => k + 1); }, 100);
  }, [onMoveFile, expandedFolders, onExpandedFoldersChange, refreshEntries, selectedFiles]);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    const source = dragSourceRef.current;
    const indicator = dropIndicator;
    if (!source || !indicator || indicator.type !== "between") {
      setDropIndicator(null);
      dragSourceRef.current = null;
      return;
    }
    const { dirPath, index } = indicator;
    const sourceParent = parentFolderOf(source.entry.path);

    // Collect all files to move: selected files + dragged file
    const filesToMove = new Set(selectedFiles);
    filesToMove.add(source.entry.path);

    if (sourceParent !== dirPath) {
      // Moving to a different directory — move all selected
      for (const filePath of filesToMove) {
        if (!canMoveInto(filePath, dirPath)) continue;
        onMoveFile(filePath, dirPath);
      }
      setSelectedFiles(new Set());
      setTimeout(async () => {
        refreshEntries();
        setRefreshKey((k) => k + 1);
      }, 100);
    } else {
      // Reorder within same directory (only single file reorder makes sense)
      let currentEntries: FileEntry[] = [];
      if (window.electronAPI) currentEntries = await window.electronAPI.readDir(dirPath);
      const sorted = sortEntries(currentEntries, fileOrder[dirPath], fileSort);
      const names = sorted.map((e) => e.name);
      const fromIdx = names.indexOf(source.entry.name);
      if (fromIdx === -1) return;
      names.splice(fromIdx, 1);
      let targetIdx = index;
      if (fromIdx < index) targetIdx--;
      targetIdx = Math.max(0, Math.min(targetIdx, names.length));
      names.splice(targetIdx, 0, source.entry.name);
      onFileOrderChange({ ...fileOrder, [dirPath]: names });
      setRefreshKey((k) => k + 1);
    }
    setDropIndicator(null);
    dragSourceRef.current = null;
  }, [dropIndicator, onMoveFile, fileOrder, onFileOrderChange, refreshEntries, selectedFiles]);

  // Build flat list of visible files from DOM order for shift-select
  const getAllVisibleFiles = useCallback((): string[] => {
    const container = document.querySelector(".sidebar-root .flex-1.overflow-y-auto");
    if (!container) return [];
    const buttons = container.querySelectorAll<HTMLElement>(".sb-row:not(.sb-folder)");
    const paths: string[] = [];
    buttons.forEach((btn) => {
      const path = btn.getAttribute("data-filepath");
      if (path) paths.push(path);
    });
    return paths;
  }, []);

  const handleFileClick = useCallback((e: React.MouseEvent, entry: FileEntry) => {
    if (entry.isDirectory) return false;

    // Ctrl/Cmd+Click: toggle individual file
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      setSelectedFiles((prev) => {
        const next = new Set(prev);
        if (next.has(entry.path)) next.delete(entry.path);
        else next.add(entry.path);
        return next;
      });
      lastClickedFile.current = entry.path;
      return true;
    }

    // Shift+Click: select range from last clicked to this one
    if (e.shiftKey && lastClickedFile.current) {
      e.preventDefault();
      e.stopPropagation();
      const allFiles = getAllVisibleFiles();
      const startIdx = allFiles.indexOf(lastClickedFile.current);
      const endIdx = allFiles.indexOf(entry.path);
      if (startIdx !== -1 && endIdx !== -1) {
        const from = Math.min(startIdx, endIdx);
        const to = Math.max(startIdx, endIdx);
        setSelectedFiles((prev) => {
          const next = new Set(prev);
          for (let i = from; i <= to; i++) {
            next.add(allFiles[i]);
          }
          return next;
        });
      }
      return true;
    }

    // Normal click: clear selection
    setSelectedFiles(new Set());
    lastClickedFile.current = entry.path;
    return false;
  }, [getAllVisibleFiles]);

  const handleMergeNotes = useCallback(async () => {
    if (!window.electronAPI || selectedFiles.size < 2) return;
    const paths = Array.from(selectedFiles).sort();
    const contents: string[] = [];
    const names: string[] = [];
    for (const p of paths) {
      const c = await window.electronAPI.readFile(p);
      if (c !== null) {
        contents.push(c);
        names.push(noteTitleOf(p));
      }
    }
    if (contents.length < 2) return;

    const merged = contents.join("\n\n---\n\n");
    const mergedName = `Merged - ${names[0]} + ${names.length - 1} more.md`;
    const mergedPath = childPath(parentFolderOf(paths[0]), mergedName);
    await window.electronAPI.writeFile(mergedPath, merged);
    await refreshEntries();
    setSelectedFiles(new Set());
    onFileSelect(mergedPath);
  }, [selectedFiles, refreshEntries, onFileSelect]);

  // Context menu
  const handleContextMenu = useCallback((e: React.MouseEvent, entry: FileEntry, parentDir: string) => {
    e.preventDefault();
    e.stopPropagation();
    // Add to selection if ctrl-clicking
    if ((e.ctrlKey || e.metaKey) && !entry.isDirectory) {
      setSelectedFiles((prev) => {
        const next = new Set(prev);
        next.add(entry.path);
        return next;
      });
    }
    setContextMenu({ x: e.clientX, y: e.clientY, entry, parentDir });
    if (vault) void window.electronAPI?.listVaultFolders(vault.path).then(setVaultFolders);
  }, [vault]);

  const handleEmptyContextMenu = useCallback((e: React.MouseEvent) => {
    if (!vault) return;
    e.preventDefault();
    setContextMenu({
      x: e.clientX, y: e.clientY,
      entry: { name: "", path: vault.path, isDirectory: true },
      parentDir: vault.path,
    });
  }, [vault]);

  const startRename = useCallback((entry: FileEntry) => {
    setRenamingPath(entry.path);
    setRenameValue(entry.isDirectory ? entry.name : entry.name.replace(/\.(md|markdown)$/i, ""));
  }, []);

  // A new folder that gets its note once it has its name, so that the
  // template's {{title}} is the name typed (issue 82).
  const [pendingFolderNote, setPendingFolderNote] = useState<string | null>(null);
  const makePendingFolderNote = useCallback(async (folder: string, finalPath: string) => {
    if (pendingFolderNote !== folder) return;
    setPendingFolderNote(null);
    if (onCreateFolderNote) await onCreateFolderNote(finalPath, false);
  }, [pendingFolderNote, onCreateFolderNote]);

  const submitRename = useCallback(async () => {
    if (!renamingPath || !renameValue.trim() || !window.electronAPI) {
      if (renamingPath) {
        await makePendingFolderNote(renamingPath, renamingPath);
        setRefreshKey((k) => k + 1);
      }
      setRenamingPath(null);
      return;
    }
    const dir = parentFolderOf(renamingPath);
    const oldName = fileNameOf(renamingPath);
    const ext = oldName.match(/\.(md|markdown)$/i)?.[0] || "";
    const newFileName = renameValue.trim() + ext;
    const newPath = childPath(dir, newFileName);
    let finalPath = renamingPath;
    if (newFileName !== oldName) {
      const success = renamePath
        ? await renamePath(renamingPath, newPath)
        : await window.electronAPI.rename(renamingPath, newPath);
      if (success) {
        finalPath = newPath;
        onFileRename(renamingPath, newPath);
        if (fileOrder[dir]) {
          const updated = fileOrder[dir].map((n) => n === oldName ? newFileName : n);
          onFileOrderChange({ ...fileOrder, [dir]: updated });
        }
        // A folder's note takes the folder's new name (issue 82), unless a
        // note with that name is in the folder already.
        const move = folderNotes ? folderNoteRename(renamingPath, newPath) : null;
        if (move) {
          const listed = await window.electronAPI.readDir(newPath).catch(() => null);
          const names = (listed ?? []).map((e) => e.name);
          const from = fileNameOf(move.from);
          const to = fileNameOf(move.to);
          if (names.includes(from) && !names.some((n) => n.toLowerCase() === to.toLowerCase())) {
            const moved = renamePath ? await renamePath(move.from, move.to) : await window.electronAPI.rename(move.from, move.to);
            if (moved) onFileRename(move.from, move.to);
          }
        }
        await refreshEntries();
        setRefreshKey((k) => k + 1);
      }
    }
    if (pendingFolderNote === renamingPath) {
      await makePendingFolderNote(renamingPath, finalPath);
      setRefreshKey((k) => k + 1);
    }
    setRenamingPath(null);
  }, [renamingPath, renameValue, onFileRename, refreshEntries, fileOrder, onFileOrderChange, renamePath, folderNotes, pendingFolderNote, makePendingFolderNote]);

  const cancelRename = useCallback(() => {
    const path = renamingPath;
    setRenamingPath(null);
    if (path && pendingFolderNote === path) {
      void makePendingFolderNote(path, path).then(() => setRefreshKey((k) => k + 1));
    }
  }, [renamingPath, pendingFolderNote, makePendingFolderNote]);

  const handleDelete = useCallback(async (entry: FileEntry) => {
    if (!window.electronAPI) return;
    // Both trashes take folders, whole (issue 88).
    const system = deletedFiles === "system" && !!onTrashFile;
    const toTrash = !!onTrashFile;
    const confirmed = await confirmDialog(system
      ? {
          title: `Move "${entry.name}" to the system trash?`,
          message: entry.isDirectory
            ? "The folder and everything in it go to your system's trash. You can put them back from there."
            : "You can put it back from your system's trash.",
          confirmLabel: "Move to Trash",
          danger: true,
        }
      : toTrash
      ? {
          title: `Move "${entry.name}" to Trash?`,
          message: entry.isDirectory
            ? "The folder and everything in it can be restored from the Trash for 30 days."
            : "You can restore it from the Trash for 30 days.",
          confirmLabel: "Move to Trash",
          danger: true,
        }
      : {
          title: `Delete "${entry.name}"?`,
          message: entry.isDirectory
            ? "This folder and everything inside it will be permanently deleted. This can't be undone."
            : "This file will be permanently deleted. This can't be undone.",
          confirmLabel: "Delete",
          danger: true,
        });
    if (!confirmed) return;
    if (toTrash && onTrashFile) {
      onTrashFile(entry.path);
      await refreshEntries();
      setRefreshKey((k) => k + 1);
      return;
    }
    const success = entry.isDirectory
      ? await window.electronAPI.deleteDir(entry.path)
      : await window.electronAPI.deleteFile(entry.path);
    if (success) { onFileDelete(entry.path); await refreshEntries(); setRefreshKey((k) => k + 1); }
  }, [onFileDelete, refreshEntries, onTrashFile, deletedFiles]);

  const handleDeleteSelected = useCallback(async () => {
    if (!window.electronAPI || selectedFiles.size === 0) return;
    const count = selectedFiles.size;
    const confirmed = await confirmDialog(onTrashFile
      ? {
          title: deletedFiles === "system" ? `Move ${count} files to the system trash?` : `Move ${count} files to Trash?`,
          message:
            deletedFiles === "system"
              ? "You can put them back from your system's trash."
              : "You can restore them from the Trash for 30 days.",
          confirmLabel: "Move to Trash",
          danger: true,
        }
      : {
          title: `Delete ${count} files?`,
          message: "These files will be permanently deleted. This can't be undone.",
          confirmLabel: "Delete",
          danger: true,
        });
    if (!confirmed) return;
    for (const path of selectedFiles) {
      if (onTrashFile) {
        onTrashFile(path);
      } else {
        await window.electronAPI.deleteFile(path);
        onFileDelete(path);
      }
    }
    setSelectedFiles(new Set());
    await refreshEntries();
    setRefreshKey((k) => k + 1);
  }, [selectedFiles, onTrashFile, onFileDelete, refreshEntries, deletedFiles]);

  const handleNewFileIn = useCallback(async (dirPath: string) => {
    if (!window.electronAPI) return;
    let name = "Untitled.md";
    let counter = 1;
    const existing = await window.electronAPI.readDir(dirPath);
    const existingNames = existing.map((e) => e.name);
    while (existingNames.includes(name)) { counter++; name = `Untitled ${counter}.md`; }
    const filePath = childPath(dirPath, name);
    const text = newNoteText ? newNoteText(filePath, "") : "";
    if (text) await window.electronAPI.writeFile(filePath, text);
    else await window.electronAPI.createFile(filePath);
    if (vault && dirPath !== vault.path && !expandedFolders.includes(dirPath)) {
      onExpandedFoldersChange([...expandedFolders, dirPath]);
    }
    await refreshEntries();
    onFileSelect(filePath, { newNote: true });
    setRenamingPath(filePath);
    setRenameValue(name.replace(/\.(md|markdown)$/i, ""));
  }, [vault, expandedFolders, onExpandedFoldersChange, refreshEntries, onFileSelect, newNoteText]);

  // `files` are moved into the new folder before it is named (issue 188).
  const handleNewFolderIn = useCallback(async (dirPath: string, files: string[] = []) => {
    if (!window.electronAPI) return;
    let name = "New Folder";
    let counter = 1;
    const existing = await window.electronAPI.readDir(dirPath);
    const existingNames = existing.map((e) => e.name);
    while (existingNames.includes(name)) { counter++; name = `New Folder ${counter}`; }
    const folderPath = childPath(dirPath, name);
    await window.electronAPI.createDir(folderPath);
    // Its note is made once the folder is named (see submitRename).
    if (folderNotes && folderNoteAutoCreate && onCreateFolderNote) setPendingFolderNote(folderPath);
    if (vault && dirPath !== vault.path && !expandedFolders.includes(dirPath)) {
      onExpandedFoldersChange([...expandedFolders, dirPath]);
    }
    if (files.length > 0) {
      setSelectedFiles(new Set());
      await onMoveTo?.(files, folderPath);
    }
    await refreshEntries();
    setRenamingPath(folderPath);
    setRenameValue(name);
  }, [vault, expandedFolders, onExpandedFoldersChange, refreshEntries, folderNotes, folderNoteAutoCreate, onCreateFolderNote, onMoveTo]);

  // A copy of a file beside it, then opened, as Obsidian's "Make a copy"
  // (issue 106). The copy never takes the place of a file already there.
  const handleDuplicate = useCallback(async (entry: FileEntry) => {
    if (!window.electronAPI) return;
    const folder = parentFolderOf(entry.path);
    let names: Set<string>;
    try {
      names = new Set((await window.electronAPI.readDir(folder)).map((e) => nameKey(e.name)));
    } catch {
      onStatusNote?.(`"${entry.name}" could not be copied: its folder could not be read.`);
      return;
    }
    const copyPath = childPath(folder, copyNameOf(entry.name, (name) => names.has(nameKey(name))));
    if (!(await window.electronAPI.copyFile(entry.path, copyPath))) {
      onStatusNote?.(`"${entry.name}" could not be copied.`);
      return;
    }
    await refreshEntries();
    onFileSelect(copyPath);
  }, [refreshEntries, onFileSelect, onStatusNote]);

  const getContextMenuItems = useCallback((): ContextMenuItem[] => {
    if (!contextMenu) return [];
    const { entry } = contextMenu;
    const isVaultRoot = vault && entry.path === vault.path;
    const targetDir = entry.isDirectory ? entry.path : contextMenu.parentDir;
    const items: ContextMenuItem[] = [];

    // Count selection (include right-clicked file)
    const selectionIncludesEntry = selectedFiles.has(entry.path);
    const totalSelected = selectedFiles.size + (!entry.isDirectory && !selectionIncludesEntry ? 1 : 0);
    const hasMultiSelect = totalSelected >= 2;
    // The files that are picked. A folder that was clicked is not one of them.
    const picked = [...new Set([...selectedFiles, ...(entry.isDirectory ? [] : [entry.path])])];

    // Ensure right-clicked file is in selection for multi-ops
    if (!entry.isDirectory && !selectionIncludesEntry && selectedFiles.size > 0) {
      setSelectedFiles((prev) => new Set([...prev, entry.path]));
    }

    const showInFileManager = (path: string, label: string): ContextMenuItem => ({
      label,
      onClick: () => {
        // Shown selected in its folder (issue 86); a failure is said, not swallowed.
        window.electronAPI.revealPath(path).catch((e: unknown) => {
          onStatusNote?.(`The file manager could not be opened: ${e instanceof Error ? e.message : String(e)}.`);
        });
      },
    });

    // A folder's note (issue 82).
    const hasFolderNotes = folderNotes && entry.isDirectory && !isVaultRoot && !hasMultiSelect;
    const folderNote = hasFolderNotes && folderNoteSet ? existingFolderNote(entry.path, folderNoteSet) : null;

    // Open a note where you say, whatever "Open notes in" says (issues 104, 105).
    // In a menu of their own, so that the first one stays short (issue 117).
    // The file's place in the file manager is there too (issue 134). A folder
    // with a note of its own has the same menu for that note (issue 155).
    const toOpen = entry.isDirectory ? folderNote : hasMultiSelect ? null : entry.path;
    if (toOpen) {
      const openAs = (how: { newTab?: boolean; currentTab?: boolean }) =>
        entry.isDirectory ? openFolderNote(entry.path, toOpen, how) : onFileSelect(toOpen, how);
      const open: ContextMenuItem[] = [
        { label: "Open in New Tab", onClick: () => openAs({ newTab: true }) },
        { label: "Open in Current Tab", onClick: () => openAs({ currentTab: true }) },
      ];
      // The split pane holds text, so a PDF or a drawing is not offered this.
      if (onOpenToSide && !tabKindOf(toOpen)) {
        open.push({ label: "Open to the Side", onClick: () => onOpenToSide(toOpen) });
      }
      open.push({ label: "", separator: true, onClick: () => {} }, showInFileManager(toOpen, "Open File Location"));
      items.push({ label: /\.(md|markdown)$/i.test(toOpen) ? "Open Note" : "Open File", items: open, onClick: () => {} });
      items.push({ label: "", separator: true, onClick: () => {} });
    }
    if (!hasMultiSelect) {
      items.push({ label: "New File", onClick: () => handleNewFileIn(targetDir) });
      items.push({ label: "New Folder", onClick: () => handleNewFolderIn(targetDir) });
    } else {
      if (onMoveTo) {
        // Beside what was clicked.
        items.push({
          label: `New Folder with ${totalSelected} Items`,
          onClick: () => { void handleNewFolderIn(isVaultRoot ? entry.path : contextMenu.parentDir, picked); },
        });
      }
      items.push({
        label: `Merge ${totalSelected} Notes`,
        onClick: handleMergeNotes,
      });
      items.push({
        label: `Delete ${totalSelected} Files`,
        danger: true,
        onClick: handleDeleteSelected,
      });
    }

    if (!isVaultRoot) {
      items.push({ label: "", separator: true, onClick: () => {} });
      if (!hasMultiSelect) {
        items.push({ label: "Rename", onClick: () => startRename(entry) });
        // A folder shows the icon of its note.
        const withIcon = entry.isDirectory ? folderNote : entry.path;
        if (onChangeIcon && withIcon && canHoldFavorite(withIcon)) {
          items.push({ label: "Change Icon…", onClick: () => onChangeIcon(withIcon, { x: contextMenu.x, y: contextMenu.y }) });
        }
        if (homePins && withIcon && canHoldFavorite(withIcon)) {
          items.push({ label: homePins.has(withIcon) ? "Unpin from Home Screen" : "Pin to Home Screen", onClick: () => homePins.toggle(withIcon) });
        }
      }
      if (vault && onMoveTo && onChooseFolder) {
        const paths = hasMultiSelect ? picked : [entry.path];
        const moved = () => setSelectedFiles(new Set());
        items.push(moveMenu({
          paths,
          targets: folderTargets(vault.path, vaultFolders),
          vaultName: vault.name,
          onMove: (folder) => { void onMoveTo(paths, folder); moved(); },
          onMore: () => { onChooseFolder(paths); moved(); },
        }));
      }
      if (!hasMultiSelect && !entry.isDirectory) {
        items.push({ label: "Duplicate", onClick: () => { void handleDuplicate(entry); } });
      }
      if (!hasMultiSelect) {
        items.push({
          label: "Delete",
          danger: true,
          onClick: () => handleDelete(entry),
        });
      }
    }
    // Delete the note a folder has, or make it one.
    if (hasFolderNotes) {
      items.push({ label: "", separator: true, onClick: () => {} });
      if (folderNote) {
        items.push({
          label: "Delete Folder Note",
          danger: true,
          onClick: () => handleDelete({ name: fileNameOf(folderNote), path: folderNote, isDirectory: false }),
        });
      } else if (onCreateFolderNote) {
        items.push({
          label: "Create Folder Note",
          onClick: async () => {
            if (await onCreateFolderNote(entry.path, true)) {
              if (!expandedFolders.includes(entry.path)) onExpandedFoldersChange([...expandedFolders, entry.path]);
              await refreshEntries();
              setRefreshKey((k) => k + 1);
            }
          },
        });
      }
    }
    if (!isVaultRoot && !hasMultiSelect && onToggleBookmark) {
      items.push({
        label: entry.isDirectory ? "Bookmark Folder" : "Bookmark",
        onClick: () => onToggleBookmark(entry.path, entry.isDirectory),
      });
    }
    if (!entry.isDirectory && /\.(md|markdown)$/i.test(entry.name) && onAnalyzeNote) {
      items.push({ label: "", separator: true, onClick: () => {} });
      items.push({
        label: "Analyze for Knowledge Base",
        onClick: () => onAnalyzeNote(entry.path),
      });
    }
    items.push({ label: "", separator: true, onClick: () => {} });
    if (onExportZip && !hasMultiSelect && (entry.isDirectory || /\.(md|markdown)$/i.test(entry.name))) {
      items.push({
        label: isVaultRoot ? "Export Vault as .zip" : "Export as .zip",
        onClick: () => onExportZip(entry.path, entry.isDirectory),
      });
    }
    // A folder, and a file among several picked, has no Open menu to hold it.
    if (entry.isDirectory || hasMultiSelect) {
      items.push(showInFileManager(entry.path, entry.isDirectory ? "Open Folder Location" : "Open File Location"));
    }
    items.push({
      label: entry.isDirectory ? "Copy Folder Path" : "Copy File Path",
      onClick: () => navigator.clipboard.writeText(entry.path),
    });
    return items;
  }, [contextMenu, vault, onFileSelect, onOpenToSide, handleDuplicate, handleNewFileIn, handleNewFolderIn, startRename, handleDelete, selectedFiles, handleMergeNotes, handleDeleteSelected, onAnalyzeNote, onExportZip, onToggleBookmark, folderNotes, folderNoteSet, openFolderNote, onCreateFolderNote, expandedFolders, onExpandedFoldersChange, refreshEntries, onStatusNote, vaultFolders, onMoveTo, onChooseFolder, onChangeIcon, homePins]);

  if (collapsed) return null;

  const sorted = sortEntries(entries, vault ? fileOrder[vault.path] : undefined, fileSort);

  const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    // An HTML page beside the sidebar is a document of its own, which would take the pointer.
    e.currentTarget.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startWidth = width;
    const handleMove = (event: PointerEvent) => {
      onWidthChange(Math.max(180, Math.min(520, startWidth + event.clientX - startX)));
    };
    const cleanup = () => {
      document.removeEventListener("pointermove", handleMove);
      document.removeEventListener("pointerup", cleanup);
      document.removeEventListener("pointercancel", cleanup);
      window.removeEventListener("blur", cleanup);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("pointermove", handleMove);
    document.addEventListener("pointerup", cleanup);
    document.addEventListener("pointercancel", cleanup);
    window.addEventListener("blur", cleanup);
  };

  return (
    <FileSortContext.Provider value={fileSort}>
    <NoteTitlesContext.Provider value={noteTitles}>
    <NoteIconsContext.Provider value={noteIcons}>
    <NoteColorsContext.Provider value={noteColors}>
    <FolderNotesContext.Provider value={folderNotesValue}>
    <div
      className="sidebar-root"
      style={{ width, minWidth: width }}
    >
      {vault ? (
        <>
          {/* Header */}
          <div className="sidebar-header">
            <span className="sidebar-title" title={vault.path}>{vault.name}</span>
            <div className="sidebar-actions">
              <button onClick={onNewFile} className="sidebar-btn" title="New file">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                  <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
              </button>
              {onFileSortChange && (
                <button
                  onClick={() => setShowSortMenu((v) => !v)}
                  className="sidebar-btn"
                  title="Change sort order"
                  aria-haspopup="menu"
                  aria-expanded={showSortMenu}
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                    <path d="M3 4h10M3 8h7M3 12h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                  </svg>
                </button>
              )}
              {expandedFolders.length > 0 && (
                <button onClick={() => onExpandedFoldersChange([])} className="sidebar-btn" title="Collapse all folders">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                    <path d="M4 6l4-3 4 3M4 10l4 3 4-3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              )}
              <button onClick={onCollapse} className="sidebar-btn" title="Close sidebar (Ctrl+B)">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                  <path d="M10.5 3.5L6 8l4.5 4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
          </div>

          {showSortMenu && onFileSortChange && (
            <div className="sidebar-sort-menu" role="menu">
              {FILE_SORTS.map((option) => (
                <button
                  key={option.value}
                  role="menuitemradio"
                  aria-checked={fileSort === option.value}
                  className={`sidebar-sort-item${fileSort === option.value ? " sidebar-sort-item-on" : ""}`}
                  onClick={() => {
                    onFileSortChange(option.value);
                    setShowSortMenu(false);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}

          {/* File tree */}
          <div
            className="flex-1 overflow-y-auto py-1"
            onContextMenu={handleEmptyContextMenu}
            // A new note, as the + button makes one (issue 121). Only on the
            // empty part: every row, and the box a name is typed in, is inside
            // an element of its own.
            onDoubleClick={(e) => {
              const at = e.target as HTMLElement;
              if (at === e.currentTarget || (at.closest(".sidebar-empty") && !at.closest("button"))) onNewFile();
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (vault) handleDragOver(e, vault.path, sorted.length);
            }}
            onDrop={(e) => { e.preventDefault(); handleDrop(e); }}
          >
            {sorted.length > 0 ? (
              sorted.map((entry, i) => (
                <FolderItem
                  key={entry.path}
                  entry={entry}
                  index={i}
                  depth={0}
                  parentDir={vault.path}
                  currentFile={currentFile}
                  onFileSelect={onFileSelect}
                  expandedFolders={expandedFolders}
                  onToggleFolder={toggleFolder}
                  onContextMenu={handleContextMenu}
                  renamingPath={renamingPath}
                  renameValue={renameValue}
                  onRenameChange={setRenameValue}
                  onRenameSubmit={submitRename}
                  onRenameCancel={cancelRename}
                  fileOrder={fileOrder}
                  dropIndicator={dropIndicator}
                  refreshKey={refreshKey}
                  onDragStart={handleDragStart}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onDragEnd={handleDragEnd}
                  onFolderDragOver={handleFolderDragOver}
                  onFolderDrop={handleFolderDrop}
                  selectedFiles={selectedFiles}
                  onFileClick={handleFileClick}
                />
              ))
            ) : (
              <div className="sidebar-empty">
                <p>No notes yet</p>
                <button onClick={onNewFile}>Create a note</button>
              </div>
            )}
            {dropIndicator?.type === "between" && vault && dropIndicator.dirPath === vault.path && dropIndicator.index === sorted.length && (
              <div className="sb-drop-line" />
            )}
          </div>

        </>
      ) : (
        <div className="flex-1 flex items-center justify-center">
          <div className="sidebar-empty">
            <p>No vault open</p>
            <p>New notes, search and most other buttons need a vault: a folder with your notes.</p>
            {onNewVault && (
              <button type="button" onClick={onNewVault}>
                Choose a vault
              </button>
            )}
          </div>
        </div>
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={getContextMenuItems()}
          onClose={() => setContextMenu(null)}
        />
      )}
      <div
        className="sidebar-resize-handle"
        role="separator"
        aria-label="Resize file navigator"
        aria-orientation="vertical"
        tabIndex={0}
        onPointerDown={handleResizeStart}
        onDoubleClick={() => onWidthChange(250)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") onWidthChange(Math.max(180, width - 10));
          if (e.key === "ArrowRight") onWidthChange(Math.min(520, width + 10));
        }}
      />
    </div>
    </FolderNotesContext.Provider>
    </NoteColorsContext.Provider>
    </NoteIconsContext.Provider>
    </NoteTitlesContext.Provider>
    </FileSortContext.Provider>
  );
}
