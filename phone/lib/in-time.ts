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

/** fetch, given up after REQUESTS.timeout. */
export function fetchInTime(url: string, options: RequestInit = {}): Promise<Response> {
  return inTime((signal) => fetch(url, { ...options, signal }));
}
