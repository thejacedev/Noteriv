"use client";

import { useState, useEffect } from "react";
import {
  listTrash,
  restoreFile,
  permanentDelete,
  emptyTrash,
  type TrashItem,
} from "@/lib/trash-utils";
import { fileNameOf, parentFolderOf } from "@/lib/file-path";
import { confirmDialog } from "./ConfirmDialog";

interface TrashPanelProps {
  vaultPath: string;
  /** Goes up when files in the vault changed: what is in the trash is read again. */
  changes: number;
  /** Deleted files go to the system's trash instead, so nothing new comes here. */
  toSystem: boolean;
  onRestored: () => void;
  /** Says that something did not work. */
  onNotice: (message: string) => void;
  onClose: () => void;
}

const DAYS_KEPT = 30;

function daysLeft(deletedAt: string): string {
  const passed = (Date.now() - new Date(deletedAt).getTime()) / (24 * 60 * 60 * 1000);
  const days = Math.max(0, Math.ceil(DAYS_KEPT - passed));
  return days === 1 ? "1 day left" : `${days} days left`;
}

function whenDeleted(item: TrashItem): string {
  if (!item.deletedAt) return "";
  return `Deleted ${new Date(item.deletedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`;
}

/** The files and folders in the vault's trash, in a pane beside the note (issue 186). */
export default function TrashPanel({ vaultPath, changes, toSystem, onRestored, onNotice, onClose }: TrashPanelProps) {
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [filter, setFilter] = useState("");
  const [asked, setAsked] = useState(0);
  const refresh = () => setAsked((n) => n + 1);

  useEffect(() => {
    let old = false;
    void listTrash(vaultPath).then((found) => {
      if (!old) setItems(found);
    });
    return () => { old = true; };
  }, [vaultPath, changes, asked]);

  const pathInVault = (item: TrashItem) =>
    item.originalPath.startsWith(vaultPath) ? item.originalPath.slice(vaultPath.length + 1) : item.originalPath;

  const restore = async (item: TrashItem) => {
    const restored = await restoreFile(vaultPath, item.id);
    if (!restored) onNotice(`“${item.fileName}” could not be put back, so it is still in the Trash.`);
    refresh();
    if (restored) onRestored();
  };

  const remove = async (item: TrashItem) => {
    const confirmed = await confirmDialog({
      title: `Permanently delete "${item.fileName}"?`,
      message: item.isDirectory
        ? "The folder and everything in it will be removed from the Trash and can't be restored."
        : "It will be removed from the Trash and can't be restored.",
      confirmLabel: "Delete Forever",
      danger: true,
    });
    if (!confirmed) return;
    if (!(await permanentDelete(vaultPath, item.id))) onNotice(`“${item.fileName}” could not be deleted.`);
    refresh();
  };

  const count = items?.length ?? 0;
  const empty = async () => {
    const confirmed = await confirmDialog({
      title: "Empty the Trash?",
      message: `${count} ${count === 1 ? "item" : "items"} will be permanently deleted. This can't be undone.`,
      confirmLabel: "Empty Trash",
      danger: true,
    });
    if (!confirmed) return;
    if (!(await emptyTrash(vaultPath))) onNotice("Not everything in the Trash could be deleted.");
    refresh();
  };

  const wanted = filter.trim().toLowerCase();
  const shown = (items ?? []).filter((item) => !wanted || item.fileName.toLowerCase().includes(wanted) || pathInVault(item).toLowerCase().includes(wanted));

  return (
    <div className="trash-panel">
      <div className="trash-header">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="trash-header-icon" aria-hidden="true">
          <path d="M2.5 4h11M5.5 4V2.8a.8.8 0 01.8-.8h3.4a.8.8 0 01.8.8V4M3.8 4l.6 9a1 1 0 001 1h5.2a1 1 0 001-1l.6-9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="trash-header-label">Trash</span>
        <span className="trash-count">{count}</span>
        <button className="trash-close-btn" onClick={onClose} title="Close" aria-label="Close the trash pane">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {count > 0 && (
        <div className="trash-search">
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") setFilter(""); }}
            placeholder="Filter…"
            aria-label="Filter the trash"
            className="trash-search-input"
          />
          <button className="trash-empty-btn" onClick={() => { void empty(); }}>Empty Trash</button>
        </div>
      )}

      <div className="trash-list">
        {items === null ? null : shown.length === 0 ? (
          <div className="trash-empty-state">{count === 0 ? "The Trash is empty." : "No matches."}</div>
        ) : (
          shown.map((item) => {
            const folder = parentFolderOf(pathInVault(item));
            return (
              <div key={item.id} className="trash-item" title={[pathInVault(item), whenDeleted(item)].filter(Boolean).join("\n")}>
                <div className="trash-item-info">
                  <div className="trash-item-name">
                    {item.isDirectory && (
                      <svg className="trash-item-folder" width="13" height="13" viewBox="0 0 16 16" fill="none" aria-label="Folder">
                        <path d="M2 4.5A1.5 1.5 0 013.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0114 6v5.5a1.5 1.5 0 01-1.5 1.5h-9A1.5 1.5 0 012 11.5v-7z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
                      </svg>
                    )}
                    {item.fileName}
                  </div>
                  <div className="trash-item-meta">
                    {/* Files Obsidian or the phone put here are not cleared by this app. */}
                    {item.noted && item.deletedAt
                      ? <span className="trash-item-days">{daysLeft(item.deletedAt)}</span>
                      : <span className="trash-item-days" title="Kept until you delete it: put in the trash by another app, or changed there since Noteriv put it there">Kept</span>}
                    {folder && <span className="trash-item-path">{fileNameOf(folder)}</span>}
                  </div>
                </div>
                <button
                  className="trash-action-btn trash-restore-btn"
                  onClick={() => { void restore(item); }}
                  title={item.isDirectory ? "Restore folder" : "Restore file"}
                  aria-label={`Restore ${item.fileName}`}
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M3.2 6.2A5.3 5.3 0 112.7 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                    <path d="M2.8 2.8v3.6h3.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <button
                  className="trash-action-btn trash-delete-btn"
                  onClick={() => { void remove(item); }}
                  title="Delete permanently"
                  aria-label={`Delete ${item.fileName} permanently`}
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M2.5 4h11M5.5 4V2.8a.8.8 0 01.8-.8h3.4a.8.8 0 01.8.8V4M3.8 4l.6 9a1 1 0 001 1h5.2a1 1 0 001-1l.6-9M6.6 6.8v4.4M9.4 6.8v4.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="trash-footer">
        {toSystem
          ? "Files you delete now go to the system trash, not here. You can change that in Settings > General."
          : `What you delete in Noteriv is kept here for ${DAYS_KEPT} days.`}
      </div>
    </div>
  );
}
