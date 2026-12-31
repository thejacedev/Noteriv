"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { folderTargets, matchingFolders, movedInto } from "@/lib/move-to-folder";
import { useReturnFocus } from "@/lib/return-focus";

interface FolderPickerProps {
  vault: Vault;
  /** The files and folders to be moved. */
  paths: string[];
  /** What the search box says, such as Move “Plan” to… */
  prompt: string;
  onPick: (folder: string) => void;
  onClose: () => void;
}

/** Every folder of the vault, to type a part of its name and pick the one something is moved to (issue 178). */
export default function FolderPicker({ vault, paths, prompt, onPick, onClose }: FolderPickerProps) {
  const [folders, setFolders] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const mouseRef = useRef<{ x: number; y: number } | null>(null);
  const returnFocus = useReturnFocus();
  const close = useCallback(() => {
    onClose();
    returnFocus();
  }, [onClose, returnFocus]);

  useEffect(() => {
    inputRef.current?.focus();
    void window.electronAPI?.listVaultFolders(vault.path).then(setFolders);
  }, [vault.path]);

  const shown = useMemo(() => {
    const open = folderTargets(vault.path, folders).filter((target) => movedInto(paths, target.path).length > 0);
    return matchingFolders(open, query, vault.name).slice(0, 100);
  }, [vault, folders, paths, query]);

  useEffect(() => {
    listRef.current?.children[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const pick = (row: number) => {
    const target = shown[row];
    if (!target) return;
    close();
    onPick(target.path);
  };

  // The list can open under a mouse that lies still: only one that is moved picks a row.
  const pointAt = (e: React.MouseEvent, row: number) => {
    const last = mouseRef.current;
    mouseRef.current = { x: e.clientX, y: e.clientY };
    if (last && (last.x !== e.clientX || last.y !== e.clientY)) setSelected(row);
  };

  return (
    <div className="palette-overlay" onClick={close}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input-wrap">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="palette-icon">
            <path d="M1.8 12.6V3.8a1 1 0 0 1 1-1h3.4l1.6 1.8h5.4a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z" stroke="currentColor" strokeWidth="1.3" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setSelected(0); }}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
              else if (e.key === "Enter") { e.preventDefault(); pick(selected); }
              else if (e.key === "ArrowDown") { e.preventDefault(); setSelected((i) => Math.min(i + 1, shown.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setSelected((i) => Math.max(i - 1, 0)); }
            }}
            placeholder={prompt}
            aria-label={prompt}
            className="palette-input"
          />
        </div>
        <div className="palette-list" ref={listRef}>
          {shown.map((target, i) => {
            const cut = target.relative.lastIndexOf("/");
            return (
              <button
                key={target.path}
                className={`palette-item ${i === selected ? "palette-item-active" : ""}`}
                onClick={() => pick(i)}
                onMouseMove={(e) => pointAt(e, i)}
              >
                <span className="palette-item-name">{target.relative.slice(cut + 1) || vault.name}</span>
                <span className="palette-item-path">{target.relative ? target.relative.slice(0, Math.max(cut, 0)) : "The top of the vault"}</span>
              </button>
            );
          })}
          {shown.length === 0 && <div className="palette-empty">No other folder has this name</div>}
        </div>
      </div>
    </div>
  );
}
