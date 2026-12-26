/**
 * Times for files that sync writes from a Git remote. A downloaded file is
 * new to the phone, so it would have the time of the download, and after a
 * first sync or a Fresh Clone every note would look changed and made at that
 * moment. Instead the date of its last commit becomes its modification time,
 * which the Modified orders go by, and the date of its first commit becomes
 * its access time when that is earlier. On Android the access time is when a
 * file was made, and the Created orders take it (see lib/created-dates.ts).
 * lib/github-sync.ts and lib/provider-sync.ts ask their servers for the
 * dates.
 *
 * A time is only ever moved earlier. A note made and edited on this phone
 * keeps its own times, which are a little earlier than the commits that
 * uploaded it. A note written again after sync put it on the list (edited
 * while sync was asking for its dates) keeps its modification time too, and
 * only gets the date of its first commit.
 *
 * Files wait for their dates in a list kept with the rest of the sync state
 * (`waiting` in lib/sync-state.ts), which is saved before the server is
 * asked. A file leaves it once the server has given its whole history, or
 * said it has none, or once it is gone from the phone. A file the server
 * could not answer for stays, and is asked about again on a later sync:
 * after 15 minutes, then twice as long each time, up to a day. A request
 * that gets no answer in 30 seconds counts as failed. The files are asked
 * about 20 at a time, and each 20 get their dates and leave the list before
 * the next are asked about; one sync asks about 200 at most, and the next
 * ones go on. So a first sync of a large vault still ends soon, its dates
 * show as they come, and neither a failed request nor the app being closed
 * in the middle loses a file's dates.
 *
 * Notes synced by a version of the app that did not do this have the time
 * they were downloaded. When the state has no list yet, as one saved by such
 * a version or for another remote or branch, every note already in step
 * with the remote goes on it, and so do notes with changes of their own,
 * which get only the date of their first commit.
 *
 * Only Android can set a file's times; elsewhere there is no list, and the
 * server is not asked.
 */
import { createdDates } from '@/lib/created-dates';
import * as FS from '@/lib/file-system';
import { accessTime, canSetFileTimes, setFileTimes } from '@/lib/file-times-native';
import { vaultFileUri, type PullAction, type SyncState, type WaitingFile } from '@/lib/sync-state';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const RETRY_FIRST = 15 * MINUTE;

/** How much of the server one sync asks for. Tests make them smaller. */
export const DATING = {
  /** Files asked about in one go, and given their dates before the next go. */
  filesPerBatch: 20,
  /** Files asked about in one sync; the rest are asked about in the next ones. */
  filesPerSync: 200,
  /** How long a request for commits may take before it counts as failed. */
  requestTimeout: 30_000,
};

/**
 * Make a request for commits, given up after DATING.requestTimeout: a
 * connection that never answers would otherwise hold the sync forever.
 */
export function inTime<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('The server did not answer in time.'));
    }, DATING.requestTimeout);
  });
  return Promise.race([request(controller.signal), late]).finally(() => clearTimeout(timer));
}

/** When a file was first and last changed on the remote, by the author dates of its oldest and newest commits. */
export interface FileHistory {
  first: number;
  last: number;
}

/** The branch has no commit for the path: there is nothing to give the file. */
export const NO_COMMITS = 'no commits';

/**
 * What a server said about a file's commits: their dates, or NO_COMMITS, or
 * null when it did not give all of them (a request failed). A file with a
 * null answer is asked about again later.
 */
export type HistoryAnswer = FileHistory | typeof NO_COMMITS | null;

/**
 * The dates of a file's commits, newest first, as the servers list them:
 * the first is when it was last changed and the last is when it was made.
 * Dates that cannot be read are left out, and so are dates before 1970 or
 * more than a day in the future, which only a wrong clock gives. Null when
 * no date is left.
 */
export function historyOf(newestFirst: readonly (string | undefined | null)[], now = Date.now()): FileHistory | null {
  const times = newestFirst.map((date) => Date.parse(date ?? '')).filter((time) => time > 0 && time <= now + DAY);
  return times.length > 0 ? { last: times[0], first: times[times.length - 1] } : null;
}

const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The list as saved, with anything that is not a waiting file left out. */
function readWaiting(saved: unknown): Record<string, WaitingFile> {
  // Without a prototype, so a file called "constructor" is a file like any other.
  const waiting: Record<string, WaitingFile> = Object.create(null);
  if (!saved || typeof saved !== 'object') return waiting;
  for (const [path, value] of Object.entries(saved as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const { modified, tries, next } = value as Record<string, unknown>;
    waiting[path] = {
      modified: isTime(modified) ? modified : null,
      ...(isTime(tries) ? { tries } : {}),
      ...(isTime(next) ? { next } : {}),
    };
  }
  return waiting;
}

/** The files of a vault that wait for the dates of their commits, in its sync state. */
export class CommitTimes {
  /** Files written by this sync, which counts the others it dates. */
  private readonly written = new Set<string>();

  private constructor(
    private readonly vaultPath: string,
    /** The state had no list yet, so notes already in the vault may have no dates. */
    private readonly first: boolean,
    private readonly waiting: Record<string, WaitingFile>,
  ) {}

  /**
   * The list in a vault's sync state, which it changes in place: save the
   * state to keep it. Null on a phone that cannot set file times.
   */
  static of(vaultPath: string, state: SyncState): CommitTimes | null {
    if (!canSetFileTimes()) return null;
    const first = state.waiting === undefined;
    state.waiting = readWaiting(state.waiting);
    return new CommitTimes(vaultPath, first, state.waiting);
  }

  private uri(path: string): string {
    return vaultFileUri(this.vaultPath, path);
  }

  private add(path: string, modified: number | null): void {
    this.waiting[path] = { modified };
  }

  /** Sync just wrote this file from the remote. */
  wrote(path: string): void {
    this.written.add(path);
    this.add(path, FS.readFileEntry(this.uri(path))?.modifiedAt ?? null);
  }

  /**
   * What a pull did with a file the remote has, told after it did it, and
   * whether the state did not have the remote's text for the file before.
   * A file it wrote waits for its dates. So does one it found already in
   * step, if it may still have the time it was downloaded: on the first
   * sync with the list, or when a sync was cut off after it wrote the file
   * and before it saved the state. On the first sync a note with changes of
   * its own waits too, for the date of its first commit only. A file
   * already on the list keeps its place there.
   */
  pulled(path: string, action: PullAction, stale: boolean): void {
    if (action === 'take-remote') this.wrote(path);
    else if (path in this.waiting) return;
    else if (action === 'skip') {
      if (this.first || stale) this.add(path, FS.readFileEntry(this.uri(path))?.modifiedAt ?? null);
    } else if (this.first) this.add(path, null);
  }

  /**
   * Ask the server, through `histories`, about the files whose turn it is,
   * a batch at a time, give them their dates, and `save` the state after
   * each batch. Returns for how many files that this sync did not write a
   * time changed.
   */
  async give(histories: (paths: string[]) => Promise<Map<string, HistoryAnswer>>, save: () => void): Promise<number> {
    const now = Date.now();
    const due: string[] = [];
    let gone = false;
    for (const [path, waiting] of Object.entries(this.waiting)) {
      if (!FS.readFileEntry(this.uri(path))) {
        delete this.waiting[path];
        gone = true;
      } else if ((waiting.next ?? 0) <= now && due.length < DATING.filesPerSync) {
        due.push(path);
      }
    }
    if (gone) save();
    let dated = 0;
    let unanswered = 0;
    // Two batches in a row with no answer at all: the server is down, and the rest wait.
    for (let i = 0; i < due.length && unanswered < 2; i += DATING.filesPerBatch) {
      const batch = due.slice(i, i + DATING.filesPerBatch);
      let answers: Map<string, HistoryAnswer>;
      try {
        answers = await histories(batch);
      } catch {
        answers = new Map();
      }
      unanswered = batch.some((path) => (answers.get(path) ?? null) !== null) ? 0 : unanswered + 1;
      for (const path of batch) {
        const waiting = this.waiting[path];
        if (!waiting) continue;
        const answer = answers.get(path) ?? null;
        if (answer === null) {
          const tries = (waiting.tries ?? 0) + 1;
          this.waiting[path] = { ...waiting, tries, next: Date.now() + Math.min(RETRY_FIRST * 2 ** (tries - 1), DAY) };
          continue;
        }
        delete this.waiting[path];
        if (answer !== NO_COMMITS && this.date(path, waiting.modified, answer) && !this.written.has(path)) dated++;
      }
      save();
    }
    return dated;
  }

  /** Give a file the times of its commits, where they are earlier than its own. True when a time changed. */
  private date(path: string, listedModified: number | null, history: FileHistory): boolean {
    const uri = this.uri(path);
    const untouched = listedModified !== null && FS.readFileEntry(uri)?.modifiedAt === listedModified;
    const accessedNow = accessTime(uri);
    const modified = untouched && history.last < listedModified ? history.last : undefined;
    const accessed = accessedNow === undefined || history.first < accessedNow ? history.first : undefined;
    if (modified === undefined && accessed === undefined) return false;
    if (!setFileTimes(uri, { modified, accessed })) return false;
    // The Created orders look at a file's times once a session.
    const dates = createdDates(this.vaultPath);
    if (dates?.recheck(uri)) dates.save();
    return true;
  }
}
