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

/** A request given up, and its connection dropped, after REQUESTS.timeout. */
export function inTime<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Before the abort, whose own error would otherwise win the race and say less.
      reject(new Error('The server did not answer in time.'));
      controller.abort();
    }, REQUESTS.timeout);
  });
  return Promise.race([request(controller.signal), late]).finally(() => clearTimeout(timer));
}

/** An answer all of which has come: what sync reads of a Response. */
export type Answer = Pick<Response, 'ok' | 'status' | 'headers' | 'text' | 'json'>;

/** fetch and the text of its answer, given up after REQUESTS.timeout. */
export function fetchInTime(url: string, options: RequestInit = {}): Promise<Answer> {
  return inTime(async (signal) => {
    const response = await fetch(url, { ...options, signal });
    const text = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      headers: response.headers,
      text: async () => text,
      json: async () => JSON.parse(text),
    };
  });
}
