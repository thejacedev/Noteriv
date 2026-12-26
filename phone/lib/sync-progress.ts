/**
 * What the app shows of Git sync: how far a running sync has got, and how
 * the last one ended and when. The app syncs every few seconds, and a first
 * sync of a large vault can take minutes; without this, all it showed was
 * "Syncing..." on the Sync Now button, with no way to tell a slow sync from
 * a stuck one, nor when the notes were last in step with the server.
 *
 * The status is kept in a store of its own rather than in the app's state:
 * a sync reports each note it goes through, and redrawing every screen that
 * many times, the editor among them, would slow typing down while it runs.
 * Only the views that show the status are drawn again (components/SyncProgress.tsx).
 */
import { describeResult, type SyncResult } from '@/lib/provider-sync';
import { getItem, KEYS, setItem } from '@/lib/storage';

/** What a running sync is doing: asking for the list of files, then going through the notes to pull, to push, and to date. */
export type SyncStage = 'start' | 'pull' | 'push' | 'dates';

export interface SyncProgress {
  stage: SyncStage;
  /** Notes done in this stage, of `total`. */
  done: number;
  total: number;
}

export type OnProgress = (progress: SyncProgress) => void;

/** A progress in words, as "Getting changes: 120 of 900 notes". */
export function describeProgress({ stage, done, total }: SyncProgress): string {
  switch (stage) {
    case 'start':
      return 'Asking the server for its files...';
    case 'pull':
      return `Getting changes: ${done} of ${total} notes`;
    case 'push':
      return `Sending changes: ${done} of ${total} notes`;
    case 'dates':
      return `Getting dates of notes: ${done} of ${total}`;
  }
}

/** How the last Git sync of a vault ended. */
export interface LastSync {
  /** When it ended. */
  at: number;
  /** Whether it ended without errors. */
  ok: boolean;
  /** What it did, or the first thing that went wrong. */
  message: string;
  /** When a sync of this vault last ended without errors, or null if none has. */
  lastOk: number | null;
}

export interface GitSyncStatus {
  /** The sync that is running: the vault it syncs, when it started, and how far it has got. */
  running: { vaultId: string; since: number; progress: SyncProgress } | null;
  /** The last sync of each vault, once loaded. */
  last: Record<string, LastSync>;
}

let status: GitSyncStatus = { running: null, last: {} };
const listeners = new Set<() => void>();

export const gitSyncStatus = {
  get(): GitSyncStatus {
    return status;
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  update(change: Partial<GitSyncStatus>): void {
    status = { ...status, ...change };
    listeners.forEach((listener) => listener());
  },
  /** Forget everything, as when the app starts. For tests. */
  reset(): void {
    status = { running: null, last: {} };
  },
};

function readLastSync(saved: unknown): LastSync | null {
  if (!saved || typeof saved !== 'object') return null;
  const { at, ok, message, lastOk } = saved as Record<string, unknown>;
  if (typeof at !== 'number' || typeof ok !== 'boolean' || typeof message !== 'string') return null;
  return { at, ok, message, lastOk: typeof lastOk === 'number' ? lastOk : null };
}

/** Puts the last sync of a vault, as saved on the phone, in the store, unless it is there already. */
export async function loadLastSync(vaultId: string): Promise<void> {
  if (status.last[vaultId]) return;
  const saved = readLastSync(await getItem(KEYS.GIT_LAST_SYNC(vaultId)));
  if (saved && !status.last[vaultId]) gitSyncStatus.update({ last: { ...status.last, [vaultId]: saved } });
}

async function record(vaultId: string, result: SyncResult): Promise<void> {
  await loadLastSync(vaultId);
  const at = Date.now();
  const ok = result.errors.length === 0;
  const last: LastSync = { at, ok, message: describeResult(result), lastOk: ok ? at : status.last[vaultId]?.lastOk ?? null };
  gitSyncStatus.update({ last: { ...status.last, [vaultId]: last } });
  await setItem(KEYS.GIT_LAST_SYNC(vaultId), last);
}

/** The store is told of a note's progress this often at most, and of the first and last note of each stage always. */
const SHOW_EVERY_MS = 200;

/**
 * Runs a Git sync of a vault with its progress in the store, and records how
 * it ended. A sync that throws is recorded as failed, and the error goes on
 * to the caller.
 */
export async function trackGitSync(vaultId: string, work: (onProgress: OnProgress) => Promise<SyncResult>): Promise<SyncResult> {
  const since = Date.now();
  let shown = 0;
  const show: OnProgress = (progress) => {
    const now = Date.now();
    if (progress.done > 0 && progress.done < progress.total && now - shown < SHOW_EVERY_MS) return;
    shown = now;
    gitSyncStatus.update({ running: { vaultId, since, progress } });
  };
  show({ stage: 'start', done: 0, total: 0 });
  try {
    const result = await work(show);
    await record(vaultId, result);
    return result;
  } catch (error) {
    await record(vaultId, { pulled: 0, pushed: 0, errors: [error instanceof Error ? error.message : String(error)] });
    throw error;
  } finally {
    gitSyncStatus.update({ running: null });
  }
}
