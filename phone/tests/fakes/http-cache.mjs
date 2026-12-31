/**
 * A server behind the cache of an HTTP client. GitHub answers a GET with
 * "Cache-Control: private, max-age=60", and Android's client (OkHttp) then
 * gives the same answer again for that long, unless the request says
 * "Cache-Control: no-cache" (RFC 9111). This one never lets an answer go by
 * itself, so a request that may take a kept one always gets it.
 */
export function keepAnswers(fetchServer) {
  const kept = new Map();
  const cache = {
    /** How many answers came from the cache. */
    given: 0,
    async fetch(input, options = {}) {
      const url = String(input);
      if ((options.method ?? 'GET') !== 'GET') {
        kept.delete(url);
        return fetchServer(input, options);
      }
      if (kept.has(url) && new Headers(options.headers).get('Cache-Control') !== 'no-cache') {
        cache.given++;
        return new Response(kept.get(url), { status: 200 });
      }
      const answer = await fetchServer(input, options);
      const body = await answer.text();
      if (answer.ok) kept.set(url, body);
      return new Response(body, { status: answer.status, headers: answer.headers });
    },
  };
  return cache;
}
