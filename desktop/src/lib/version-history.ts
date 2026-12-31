/**
 * Every version of a note that is kept, as one list from new to old: what the
 * app put aside at each save, and what Git holds (issue 154).
 *
 * A snapshot is taken right before a save and holds the text that save
 * replaced. So the time in its name is that of the save after it: a text was
 * saved when the snapshot before it was taken, and the note as it is on disk
 * when the last one was.
 */

import type { HistoryEntry } from "./note-history";

export interface NoteVersion {
  key: string;
  /** When it was saved. Null when that was before the first snapshot, or is not known. */
  time: number | null;
  /** When the next save replaced it. Null for the note as it is now, and for commits. */
  before: number | null;
  kind: "save" | "commit";
  /** The commit's message. */
  message: string | null;
  /** The size of the text in bytes, where the text is at hand. */
  size: number | null;
  /** The text, or null when it has to be asked of Git. */
  text: string | null;
  commit: HistoryEntry | null;
  /** The note as it is on disk now. */
  current: boolean;
}

export interface SavedText {
  timestamp: number;
  content: string;
}

const lf = (text: string) => text.replace(/\r\n?/g, "\n");

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** The name Git gives a file with this text. */
export async function gitBlobId(text: string): Promise<string> {
  const body = new TextEncoder().encode(text);
  const head = new TextEncoder().encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head);
  all.set(body, head.length);
  return hex(await globalThis.crypto.subtle.digest("SHA-1", all));
}

/** `snapshots` in any order; `saved` is the note as it is on disk. */
export function savedVersions(snapshots: readonly SavedText[], saved: string): NoteVersion[] {
  const old = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
  const texts = [...old.map((snapshot) => snapshot.content), saved];
  const versions: NoteVersion[] = [];
  texts.forEach((text, i) => {
    const last = versions[versions.length - 1];
    const before = old[i]?.timestamp ?? null;
    // Saved again without a change: it is as old as it was.
    if (last && lf(last.text!) === lf(text)) {
      last.before = before;
      return;
    }
    versions.push({
      key: `save-${i === 0 ? "first" : old[i - 1].timestamp}`,
      time: i === 0 ? null : old[i - 1].timestamp,
      before,
      kind: "save",
      message: null,
      size: new TextEncoder().encode(text).length,
      text,
      commit: null,
      current: false,
    });
  });
  versions[versions.length - 1].current = true;
  return versions.reverse();
}

/** Git counts in whole seconds, and a commit can take a while after the save it is of. */
const COMMIT_DELAY = 60_000;

/** The save a commit at this time is of: the one whose text was in the file then. */
function saveAt(saves: readonly NoteVersion[], at: number | null): NoteVersion | undefined {
  if (at === null) return saves[0];
  const within = (delay: number) => saves.find((save) => (save.time === null || at >= save.time - delay) && (save.before === null || at <= save.before + delay));
  return within(0) ?? within(COMMIT_DELAY);
}

/**
 * The saves and the commits together, the newest first. The commit of a save
 * is left out, so that a vault which syncs on its own does not show everything
 * twice. It does tell when the text is from, for the oldest one kept and for
 * one that came from another device. A commit that changed nothing in the
 * text, such as a new name for the file, is left out as well. The same text at
 * another time is a version of its own: somebody went back to it.
 */
export async function versionHistory(
  snapshots: readonly SavedText[],
  saved: string,
  commits: readonly HistoryEntry[]
): Promise<NoteVersion[]> {
  const saves = savedVersions(snapshots, saved);
  const byBlob = new Map<string, NoteVersion[]>();
  if (commits.some((commit) => commit.blob)) {
    for (const version of saves) {
      // Git can hold a note with Windows line endings under plain ones.
      for (const text of new Set([version.text!, lf(version.text!)])) {
        const blob = await gitBlobId(text);
        byBlob.set(blob, [...(byBlob.get(blob) ?? []), version]);
      }
    }
  }

  const listed: NoteVersion[] = [];
  const dated = new Set<NoteVersion>();
  let last: string | undefined;
  // From old to new, so that a text gets the time it was first committed at.
  for (const commit of [...commits].reverse()) {
    const time = Date.parse(commit.date);
    const at = Number.isNaN(time) ? null : time;
    if (commit.blob && commit.blob === last) continue;
    last = commit.blob ?? last;
    const save = saveAt((commit.blob && byBlob.get(commit.blob)) || [], at);
    if (save) {
      if (at === null || dated.has(save)) continue;
      dated.add(save);
      if (save.before !== null && at > save.before) continue;
      // Another text was committed after the save it seems to be from: a sync brought it, later than that.
      const { time: from } = save;
      const came = from !== null && commits.some((other) => other.blob !== commit.blob && Date.parse(other.date) > from && Date.parse(other.date) < at);
      if (from === null || came) Object.assign(save, { time: at, kind: "commit", message: commit.message, commit });
      continue;
    }
    listed.push({
      key: `commit-${commit.hash}`,
      time: at,
      before: null,
      kind: "commit",
      message: commit.message,
      size: null,
      text: null,
      commit,
      current: false,
    });
  }

  // The note as it is now stays on top, whatever clocks of other devices say.
  const rank = (version: NoteVersion) => (version.current ? Infinity : (version.time ?? (version.before === null ? -Infinity : version.before - 1)));
  return [...saves, ...listed.reverse()].sort((a, b) => {
    const x = rank(a);
    const y = rank(b);
    return x === y ? 0 : y > x ? 1 : -1;
  });
}

/** A size as people read it: `640 B`, `1.3 KiB`. */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}
