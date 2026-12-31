/**
 * A time limit for the requests Git sync makes. React Native's fetch has none
 * of its own, and a connection that stops answering, as a phone's can when it
 * moves between networks, would hold that sync forever, and with it every
 * sync waiting for its turn. The limit covers the whole answer: the app's
 * fetch, which is Expo's, hands one over as soon as its headers are in, and
 * a connection can stop answering in the middle of the text too.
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

/**
 * The server answered that it got too many requests: GitHub, GitLab and
 * Gitea all count them. It would say the same to the next one, and asking on
 * can make the wait longer, so a sync treats it as no answer and stops.
 */
export class TooManyRequests extends NoAnswer {
  constructor(status: number) {
    super(`it got too many requests, ${status}`, false);
    this.message = `The server says it got too many requests (${status}). The next sync tries again.`;
    this.name = 'TooManyRequests';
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

/** An answer all of which has come: what sync reads of a Response. */
export type Answer = Pick<Response, 'ok' | 'status' | 'headers' | 'text' | 'json'>;

/** GitHub says it with 403 as well, and then names the wait or an allowance that is used up (its REST docs). */
function saysTooMany({ status, headers }: Response): boolean {
  return status === 429 || (status === 403 && (headers.has('Retry-After') || headers.get('X-RateLimit-Remaining') === '0'));
}

/**
 * fetch and the text of its answer, given up after REQUESTS.timeout. It
 * fails with NoAnswer when no whole answer came, and with TooManyRequests
 * when the server takes no more requests for now.
 */
export function fetchInTime(url: string, options: RequestInit = {}): Promise<Answer> {
  return inTime(async (signal) => {
    let response: Response;
    let text: string;
    try {
      response = await fetch(url, { ...options, signal });
      text = await response.text();
    } catch (error) {
      // These fail only when no whole answer came; an error status is an answer.
      throw new NoAnswer(error instanceof Error ? error.message : String(error), false);
    }
    if (saysTooMany(response)) throw new TooManyRequests(response.status);
    return {
      ok: response.ok,
      status: response.status,
      headers: response.headers,
      text: async () => text,
      json: async () => JSON.parse(text),
    };
  });
}

/** This many notes in a row that get no answer in time end a pull or a push. */
const LATE_IN_A_ROW = 5;

/**
 * Whether a sync going through its notes one by one should go on asking the
 * server. Without this, a phone that lost its connection, or could not look
 * up the server's name for a moment, went on to ask about every other note
 * as well, each failing too, and the sync ended with hundreds of errors
 * ("and 349 more") where one said it all.
 *
 * A request that could not reach the server stops the sync: the next one
 * tries again. After a note that got no answer in time the server is asked
 * something small. If that gets no answer either, the server has stopped
 * answering, and would hold the sync for the whole time limit on every note:
 * the sync stops. If it does, only the note is too long for a slow
 * connection, and the notes after it still sync, on this sync and the next
 * ones. Several such notes in a row end the pull or the push they are in,
 * though not the sync: a push must not wait an hour for a pull that gets
 * nowhere.
 */
export class ServerReach {
  private late = 0;
  /** The sync stopped because the server could not be reached. */
  lost = false;

  constructor(
    /** A small request to the same server. */
    private readonly ask: () => Promise<unknown>,
  ) {}

  /** A request for a note got its answer. */
  answered(): void {
    this.late = 0;
  }

  /** After a request that failed with `error`: true when the pull or push should stop here. */
  async failed(error: unknown): Promise<boolean> {
    if (!(error instanceof NoAnswer)) {
      this.late = 0;
      return false;
    }
    if (!error.timedOut) this.lost = true;
    else if (++this.late >= LATE_IN_A_ROW) return true;
    else await this.ask().catch((failure: unknown) => { this.lost = failure instanceof NoAnswer; });
    return this.lost;
  }
}
