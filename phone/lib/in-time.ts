/**
 * A time limit for the requests Git sync makes. React Native's fetch has none
 * of its own, and a connection that stops answering, as a phone's can when it
 * moves between networks, would hold that sync forever, and with it every
 * sync waiting for its turn. React Native's fetch hands over an answer once
 * all of it has come, so the limit covers the whole answer.
 */

export const REQUESTS = {
  /** How long one request may take before it counts as failed. Tests make it shorter. */
  timeout: 30_000,
};

/**
 * A request that got no answer at all: it could not reach the server (no
 * network, a name that could not be looked up, a connection refused or cut),
 * or the answer did not come in time. An answer with an error status is not
 * one of these.
 */
export class NoAnswer extends Error {
  constructor(
    /** What went wrong, as the connection said it. */
    readonly reason: string,
    /** True when the app gave up waiting, false when the connection itself failed. */
    readonly timedOut: boolean,
  ) {
    super(timedOut ? reason : `Could not reach the server: ${reason}`);
    this.name = 'NoAnswer';
  }
}

/** A request given up, and its connection dropped, after REQUESTS.timeout. */
export function inTime<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Before the abort, whose own error would otherwise win the race and say less.
      reject(new NoAnswer('The server did not answer in time.', true));
      controller.abort();
    }, REQUESTS.timeout);
  });
  return Promise.race([request(controller.signal), late]).finally(() => clearTimeout(timer));
}

/** fetch, given up after REQUESTS.timeout. It fails with NoAnswer when no answer came. */
export function fetchInTime(url: string, options: RequestInit = {}): Promise<Response> {
  return inTime((signal) =>
    fetch(url, { ...options, signal }).catch((error: unknown) => {
      // fetch fails only when there is no answer; an error status is an answer.
      throw new NoAnswer(error instanceof Error ? error.message : String(error), false);
    }),
  );
}

/**
 * Whether a sync going through its notes one by one should go on asking the
 * server. Without this, a phone that lost its connection, or could not look
 * up the server's name for a moment, went on to ask about every other note
 * as well, each failing too, and the sync ended with hundreds of errors
 * ("and 349 more") where one said it all.
 *
 * A request that could not reach the server stops the sync: the next one
 * tries again. A request that got no answer in time stops it only when
 * another one in the same sync did too: a long note on a slow connection
 * may take that long, and the notes after it should still sync, while a
 * server that has stopped answering would otherwise hold the sync for the
 * whole time limit on every note.
 */
export class ServerReach {
  private late = 0;
  /** The sync stopped because the server could not be reached. */
  lost = false;

  /** After a request that failed with `error`: true when the sync should stop here. */
  failed(error: unknown): boolean {
    if (error instanceof NoAnswer && (!error.timedOut || ++this.late >= 2)) this.lost = true;
    return this.lost;
  }
}
