"use client";

import { useEffect, useMemo, useState } from "react";
import { noteTitleOf } from "@/lib/file-path";
import { getSnapshots } from "@/lib/file-recovery";
import { diffStrings, getFileAtCommit, getFileHistory } from "@/lib/note-history";
import { sizeText, versionHistory, type NoteVersion } from "@/lib/version-history";

/** How many versions are listed at first, and with each "Show older". */
const PAGE = 100;

interface OpenNote {
  filePath: string;
  vaultPath: string;
  /** The note as it is on disk. The list is read again when this changes. */
  saved: string;
  /** The note as it is in the editor. */
  content: string;
}

interface VersionHistoryPanelProps {
  note: OpenNote | { notice: string };
  /** Puts a text in the place of the open note's. */
  onRestore: (text: string) => void;
  onClose: () => void;
}

const lf = (text: string) => text.replace(/\r\n?/g, "\n");

const dateText = (time: number) =>
  new Date(time).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });

function timeText({ time, before, current }: NoteVersion): string {
  if (time !== null) return dateText(time);
  if (before !== null) return `Before ${dateText(before)}`;
  return current ? "Current version" : "Date not known";
}

function whatText({ kind, message, size }: NoteVersion): string {
  const what = kind === "commit" ? message || "(no message)" : "Save";
  return size === null ? what : `${what} · ${sizeText(size)}`;
}

/** The earlier versions of the open note: its saves, and its Git commits (issue 154). */
export default function VersionHistoryPanel({ note, onRestore, onClose }: VersionHistoryPanelProps) {
  const open = "notice" in note ? null : note;
  const { filePath, vaultPath, saved } = open ?? {};
  const [list, setList] = useState<{ filePath: string; versions: NoteVersion[] } | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [picked, setPicked] = useState<{ filePath: string; version: NoteVersion } | null>(null);

  useEffect(() => {
    if (filePath === undefined || vaultPath === undefined || saved === undefined) return;
    let stale = false;
    void Promise.all([getSnapshots(vaultPath, filePath).catch(() => []), getFileHistory(vaultPath, filePath)])
      .then(([snapshots, commits]) => versionHistory(snapshots, saved, commits))
      .then((versions) => {
        if (!stale) setList({ filePath, versions });
      });
    return () => { stale = true; };
  }, [filePath, vaultPath, saved]);

  // While another note's list is read, the last one is not shown under its name.
  const versions = open && list?.filePath === open.filePath ? list.versions : null;
  const earlier = versions !== null && versions.some((version) => !version.current);

  return (
    <div className="bl-panel">
      <div className="bl-header">
        <span className="bl-title">Version history</span>
        <div className="bl-header-right">
          {earlier && <span className="bl-count">{versions.length}</span>}
          <button onClick={onClose} className="bl-close" title="Close">
            <svg width="12" height="12" viewBox="0 0 12 12">
              <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>
      <div className="bl-list">
        {"notice" in note ? (
          <div className="bl-empty">{note.notice}</div>
        ) : versions === null ? null : !earlier ? (
          <div className="bl-empty">No earlier versions yet. One is kept each time you save a change.</div>
        ) : (
          <>
            {versions.slice(0, limit).map((version) => (
              <button
                key={version.key}
                className="vh-row"
                title={version.commit ? `Commit ${version.commit.hash.slice(0, 7)} by ${version.commit.author}` : undefined}
                onClick={() => setPicked({ filePath: note.filePath, version })}
              >
                <span className="vh-time">{timeText(version)}</span>
                <span className="vh-what">
                  {whatText(version)}
                  {version.current && <span className="vh-current"> · Current</span>}
                </span>
              </button>
            ))}
            {versions.length > limit && (
              <button className="vh-row vh-more" onClick={() => setLimit((shown) => shown + PAGE)}>
                Show older
              </button>
            )}
          </>
        )}
      </div>
      {open && picked?.filePath === open.filePath && (
        <VersionWindow
          version={picked.version}
          note={open}
          onRestore={(text) => {
            setPicked(null);
            onRestore(text);
          }}
          onClose={() => setPicked(null)}
        />
      )}
    </div>
  );
}

interface VersionWindowProps {
  version: NoteVersion;
  note: OpenNote;
  onRestore: (text: string) => void;
  onClose: () => void;
}

/** What has changed since one version, and the way back to it. */
function VersionWindow({ version, note, onRestore, onClose }: VersionWindowProps) {
  const { filePath, vaultPath, content } = note;
  const [fetched, setFetched] = useState<{ text: string | null } | null>(version.text === null ? null : { text: version.text });

  useEffect(() => {
    if (version.text !== null || !version.commit) return;
    let stale = false;
    void getFileAtCommit(vaultPath, filePath, version.commit).then((text) => {
      if (!stale) setFetched({ text });
    });
    return () => { stale = true; };
  }, [version, vaultPath, filePath]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const text = fetched?.text == null ? null : lf(fetched.text);
  const lines = useMemo(() => (text === null ? [] : diffStrings(text, lf(content))), [text, content]);
  const added = lines.filter((line) => line.type === "add").length;
  const removed = lines.filter((line) => line.type === "remove").length;
  const same = text !== null && added === 0 && removed === 0;

  return (
    <div className="nh-overlay" onClick={onClose}>
      <div className="nh-modal" role="dialog" aria-label="Version of the note" onClick={(event) => event.stopPropagation()}>
        <div className="nh-header">
          <div className="nh-header-left">
            <span className="nh-title">{timeText(version)}</span>
            <span className="nh-file-name">{noteTitleOf(filePath)} · {whatText(version)}</span>
          </div>
          <button onClick={onClose} className="nh-close" title="Close">
            <svg width="14" height="14" viewBox="0 0 12 12">
              <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="nh-diff">
          <div className="nh-diff-header">
            <div className="nh-diff-info">
              <span className="nh-diff-title">{same ? "The note is the same now" : "What has changed since"}</span>
              {!same && text !== null && (
                <span className="nh-diff-stats">
                  <span className="nh-stat-add">+{added}</span>
                  <span className="nh-stat-remove">-{removed}</span>
                </span>
              )}
            </div>
            <button
              className="nh-restore-btn"
              onClick={() => text !== null && onRestore(text)}
              disabled={text === null || same}
              title="Put this version in the place of the note's text. What is there now stays in the list."
            >
              Restore this version
            </button>
          </div>
          <div className="nh-diff-content">
            {fetched === null ? (
              <div className="nh-loading">
                <div className="nh-spinner" />
                <span>Loading version…</span>
              </div>
            ) : text === null ? (
              <div className="nh-empty">
                <span>This version could not be read.</span>
              </div>
            ) : (
              lines.map((line, i) => (
                <div key={i} className={`nh-diff-line nh-diff-${line.type}`}>
                  <span className="nh-diff-prefix">{line.type === "add" ? "+" : line.type === "remove" ? "-" : " "}</span>
                  <span className="nh-diff-text">{line.text || "\u00A0"}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
