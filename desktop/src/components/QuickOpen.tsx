"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { loadVaultIndex } from "@/lib/vault-index";
import { isExcludedPath } from "@/lib/file-list";
import { excludedPatterns } from "@/lib/vault-prefs";
import { noteTitleOf } from "@/lib/file-path";
import { fromVaultRelative } from "@/lib/vault-paths";
import { useTranslation } from "@/lib/use-translation";
import { useReturnFocus } from "@/lib/return-focus";

interface QuickOpenFile {
  filePath: string;
  fileName: string;
  relativePath: string;
}

interface QuickOpenProps {
  vaultPath: string;
  onSelect: (filePath: string) => void;
  onClose: () => void;
  /** Looks for the typed words in the text of every note instead: Quick Open itself only knows names. */
  onSearchText?: (query: string) => void;
  /** Lists these files only, in this order: the ones last opened (issue 138), as paths inside the vault. */
  recent?: string[];
  /** What the search box starts with. */
  initialQuery?: string;
}

export default function QuickOpen({ vaultPath, onSelect, onClose, onSearchText, recent, initialQuery = "" }: QuickOpenProps) {
  const t = useTranslation();
  const [query, setQuery] = useState(initialQuery);
  const [files, setFiles] = useState<QuickOpenFile[]>([]);
  const [filtered, setFiltered] = useState<QuickOpenFile[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const mouseRef = useRef<{ x: number; y: number } | null>(null);
  const returnFocus = useReturnFocus();
  const close = useCallback(() => {
    onClose();
    returnFocus();
  }, [onClose, returnFocus]);

  // Aliases by file path, so a note can be found by its other names.
  const [aliases, setAliases] = useState<Map<string, string[]>>(new Map());

  // Load all files on mount
  useEffect(() => {
    if (!window.electronAPI) return;
    if (recent) {
      // Every kind of file, and only what is still there.
      void window.electronAPI.listVaultFiles(vaultPath).then((all) => {
        const there = new Set(all);
        setFiles(recent.filter((path) => there.has(path)).flatMap((relativePath) => {
          const filePath = fromVaultRelative(relativePath, vaultPath);
          return filePath ? [{ filePath, fileName: noteTitleOf(filePath), relativePath }] : [];
        }));
      });
    } else {
      window.electronAPI
        .listAllFiles(vaultPath)
        .then((all) => setFiles(all.filter((f) => !isExcludedPath(f.relativePath, excludedPatterns()))));
    }
    loadVaultIndex(vaultPath).then((index) => {
      setAliases(new Map(index.filter((n) => n.aliases.length > 0).map((n) => [n.filePath, n.aliases])));
    });
  }, [vaultPath, recent]);

  // Filter files as query changes
  useEffect(() => {
    if (!query.trim()) {
      setFiltered(files.slice(0, 50));
      setSelectedIdx(0);
      return;
    }
    const lower = query.toLowerCase();
    const matches = files
      .filter(
        (f) =>
          f.fileName.toLowerCase().includes(lower) ||
          f.relativePath.toLowerCase().includes(lower) ||
          (aliases.get(f.filePath) ?? []).some((a) => a.toLowerCase().includes(lower))
      )
      .slice(0, 50);
    setFiltered(matches);
    setSelectedIdx(0);
  }, [query, files, aliases]);

  /** Show an alias only when the name and path did not match. */
  const aliasLabel = (f: QuickOpenFile): string | null => {
    const lower = query.trim().toLowerCase();
    if (!lower) return null;
    if (f.fileName.toLowerCase().includes(lower) || f.relativePath.toLowerCase().includes(lower)) return null;
    const alias = (aliases.get(f.filePath) ?? []).find((a) => a.toLowerCase().includes(lower));
    return alias ? `${t("also called {alias}", { alias })} · ` : null;
  };

  // Focus input
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Names are all that is searched here. Once something is typed, the last
  // row hands it to the search through the text of the notes, and it is the
  // only row when no name matches.
  const searchQuery = onSearchText ? query.trim() : "";
  const searchRow = searchQuery ? filtered.length : -1;
  const lastRow = searchQuery ? filtered.length : filtered.length - 1;
  const searchText = useCallback(() => {
    if (!onSearchText || !searchQuery) return;
    onClose();
    onSearchText(searchQuery);
  }, [onSearchText, searchQuery, onClose]);

  // The list can open, or change, under a mouse that lies still. Only a mouse
  // that is moved picks a row, or Enter would open whatever lies beneath it.
  const pointAt = (e: React.MouseEvent, row: number) => {
    const last = mouseRef.current;
    mouseRef.current = { x: e.clientX, y: e.clientY };
    if (last && (last.x !== e.clientX || last.y !== e.clientY)) setSelectedIdx(row);
  };

  // Scroll selected into view
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const item = list.children[selectedIdx] as HTMLElement;
    if (item) item.scrollIntoView({ block: "nearest" });
  }, [selectedIdx]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(i + 1, lastRow));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (selectedIdx === searchRow) {
          searchText();
        } else if (filtered[selectedIdx]) {
          onSelect(filtered[selectedIdx].filePath);
          close();
        }
      }
    },
    [filtered, selectedIdx, onSelect, close, lastRow, searchRow, searchText]
  );

  return (
    <div className="palette-overlay" onClick={close}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input-wrap">
          <svg width="14" height="14" viewBox="0 0 14 14" className="palette-icon">
            <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.2" fill="none" />
            <path d="M9.5 9.5L13 13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={recent ? t("Find a note you opened lately...") : t("Find a note by its name...")}
            className="palette-input"
          />
        </div>

        <div className="palette-list" ref={listRef}>
          {filtered.map((f, i) => (
            <button
              key={f.filePath}
              className={`palette-item ${i === selectedIdx ? "palette-item-active" : ""}`}
              onClick={() => { onSelect(f.filePath); close(); }}
              onMouseMove={(e) => pointAt(e, i)}
            >
              <span className="palette-item-name">{f.fileName}</span>
              <span className="palette-item-path">
                {aliasLabel(f)}
                {f.relativePath.replace(/\.(md|markdown)$/i, "")}
              </span>
            </button>
          ))}
          {searchQuery && (
            <button
              className={`palette-item quick-open-search ${selectedIdx === searchRow ? "palette-item-active" : ""}`}
              onClick={searchText}
              onMouseMove={(e) => pointAt(e, searchRow)}
            >
              <span className="palette-item-name">
                {filtered.length === 0
                  ? t("No note has this name. Search the text of all notes")
                  : t("Search the text of all notes")}
              </span>
              <span className="palette-item-path">&ldquo;{searchQuery}&rdquo;</span>
            </button>
          )}
          {filtered.length === 0 && !searchQuery && (
            <div className="palette-empty">{recent ? t("No other notes were opened yet") : t("No files found")}</div>
          )}
        </div>
      </div>
    </div>
  );
}
