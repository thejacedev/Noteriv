import { Buffer } from 'node:buffer';

import { blobSha } from './fakes/git-blob.mjs';

// A GitHub that lives in memory, for what lib/github-sync.ts asks when it
// syncs and clones: a repository's default branch, its tree, a file's
// content, writing a file, and through GraphQL the commits that changed each
// file. The GraphQL answers have the shape GitHub gave for the same query on
// 2026-12-22: history is newest first, a page at a time, with an opaque
// endCursor to pass as `after` for the next page. A file is listed under the
// sha of its Git blob, and an update must name the sha it replaces, as the
// REST docs say. The ref of a branch gives the commit it is at as
// `object.sha`, here named after the files the commit holds and how many
// commits came before it. The tree and a file's content can be asked for by
// that sha instead of the branch, and are then those of the commit.
export function fakeGitHub() {
  const tokens = new Set();
  const repos = new Map();
  /** Decides, from a GraphQL request's number (from 1), whether it fails or never gets an answer. */
  let graphqlFate = () => 'answer';
  let graphqlRequests = 0;
  /** Runs before each GraphQL answer, as things a phone does while it waits. */
  let whileAnswering = () => {};
  /** Requests left without an answer, to be let go at the end of a test. */
  const hung = [];
  /** Every request but GraphQL's, as "METHOD /path?query". */
  const requests = [];
  /** Whether the tree comes cut short, as GitHub gives one of over 100,000 entries. */
  let truncated = false;
  /** Sizes the tree gives instead of the real ones, by path. */
  const sizes = new Map();
  /** The files of the commits given out, by sha. */
  const snapshots = new Map();

  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  function repoOf(name) {
    if (!repos.has(name)) repos.set(name, { branch: 'main', files: new Map(), history: new Map(), commits: 0 });
    return repos.get(name);
  }

  /** The files at a branch or a commit, or undefined when it is not there. */
  const filesAt = (repo, ref) => (ref === null || ref === repo.branch ? repo.files : snapshots.get(ref));

  function graphql(body) {
    graphqlRequests++;
    const fate = graphqlFate(graphqlRequests);
    if (fate === 'fail') return json(502, { message: 'Bad Gateway' });
    if (fate === 'hang') return new Promise((resolve) => hung.push(() => resolve(json(502, { message: 'Bad Gateway' }))));
    whileAnswering();
    const { query, variables } = JSON.parse(body);
    const repo = repos.get(`${variables.owner}/${variables.name}`);
    if (!repo) return json(200, { data: { repository: null }, errors: [{ type: 'NOT_FOUND' }] });
    if (variables.ref !== repo.branch) return json(200, { data: { repository: { object: null } } });
    const object = {};
    for (const [, n, size] of query.matchAll(/f(\d+): history\(first: (\d+), path: \$p\1, after: \$a\1\)/g)) {
      const dates = repo.history.get(variables[`p${n}`]) ?? [];
      const start = variables[`a${n}`] ? Number(variables[`a${n}`].replace('cursor-', '')) : 0;
      const nodes = dates.slice(start, start + Number(size)).map((authoredDate) => ({ authoredDate }));
      const end = start + nodes.length;
      object[`f${n}`] = { nodes, pageInfo: { hasNextPage: end < dates.length, endCursor: nodes.length > 0 ? `cursor-${end}` : null } };
    }
    return json(200, { data: { repository: { object } } });
  }

  async function fetch(input, options = {}) {
    const url = new URL(String(input));
    if (url.origin !== 'https://api.github.com') throw new TypeError('Network request failed');
    const token = (options.headers?.Authorization ?? '').replace(/^Bearer /, '');
    if (!tokens.has(token)) return json(401, { message: 'Bad credentials' });
    if (url.pathname === '/graphql' && options.method === 'POST') return graphql(options.body);
    const method = options.method ?? 'GET';
    requests.push(`${method} ${url.pathname}${url.search}`);

    const match = url.pathname.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/);
    const repo = match && repos.get(match[1]);
    if (!repo) return json(404, { message: 'Not Found' });
    const rest = match[2] ?? '';
    if (rest === '') return json(200, { default_branch: repo.branch });

    const ref = rest.match(/^\/git\/ref\/heads\/(.+)$/);
    if (ref) {
      if (decodeURIComponent(ref[1]) !== repo.branch || repo.files.size === 0) return json(404, { message: 'Not Found' });
      const sha = blobSha(JSON.stringify([repo.commits, [...repo.files].sort()]));
      snapshots.set(sha, new Map(repo.files));
      return json(200, { ref: `refs/heads/${repo.branch}`, object: { type: 'commit', sha } });
    }

    const tree = rest.match(/^\/git\/trees\/([^/]+)$/);
    if (tree) {
      const at = filesAt(repo, decodeURIComponent(tree[1]));
      if (!at) return json(404, { message: 'Not Found' });
      const files = [...at].sort(([a], [b]) => (a < b ? -1 : 1));
      return json(200, { tree: files.map(([path, text]) => ({ path, type: 'blob', sha: blobSha(text), mode: '100644', size: sizes.get(path) ?? Buffer.byteLength(text) })), truncated });
    }
    const blob = rest.match(/^\/git\/blobs\/(\w+)$/);
    if (blob) {
      const text = [...repo.files.values()].find((one) => blobSha(one) === blob[1]);
      if (text === undefined) return json(404, { message: 'Not Found' });
      return json(200, { sha: blob[1], size: Buffer.byteLength(text), content: Buffer.from(text).toString('base64'), encoding: 'base64' });
    }
    const contents = rest.match(/^\/contents\/(.+)$/);
    if (!contents) return json(404, { message: 'Not Found' });
    const path = contents[1].split('/').map(decodeURIComponent).join('/');
    if (method === 'GET') {
      const text = filesAt(repo, url.searchParams.get('ref'))?.get(path);
      if (text === undefined) return json(404, { message: 'Not Found' });
      const size = Buffer.byteLength(text);
      // As GitHub answered for a file of 1.9 MB on 2026-12-26.
      const large = size > 1024 * 1024;
      return json(200, { name: path.split('/').pop(), path, sha: blobSha(text), size, content: large ? '' : Buffer.from(text).toString('base64'), encoding: large ? 'none' : 'base64' });
    }
    if (method !== 'PUT' && method !== 'DELETE') return json(404, { message: 'Not Found' });
    const body = JSON.parse(options.body);
    if (method === 'DELETE') {
      if (!repo.files.has(path)) return json(404, { message: 'Not Found' });
      if (body.sha !== blobSha(repo.files.get(path))) return json(409, { message: `${path} does not match ${body.sha}` });
      repo.files.delete(path);
      repo.commits++;
      return json(200, { content: null, commit: { sha: 'deleted' } });
    }
    if (repo.files.has(path) && !body.sha) return json(422, { message: '"sha" wasn\'t supplied.' });
    if (repo.files.has(path) && body.sha !== blobSha(repo.files.get(path))) return json(409, { message: `${path} does not match ${body.sha}` });
    const text = Buffer.from(body.content, 'base64').toString('utf8');
    const created = !repo.files.has(path);
    repo.files.set(path, text);
    repo.commits++;
    return json(created ? 201 : 200, { content: { path, sha: blobSha(text) } });
  }

  return {
    fetch,
    requests,
    remote: (name) => `https://github.com/${name}`,
    addToken(token) {
      tokens.add(token);
      return token;
    },
    /** A commit that writes a file, authored at a time given as an ISO date. */
    commit(name, path, content, authoredDate) {
      const repo = repoOf(name);
      repo.files.set(path, content);
      repo.history.set(path, [authoredDate, ...(repo.history.get(path) ?? [])]);
      repo.commits++;
    },
    /** A commit that deletes a file. */
    remove(name, path) {
      const repo = repoOf(name);
      repo.files.delete(path);
      repo.commits++;
    },
    /** Have the tree say a file is this large. */
    claimSize(path, size) {
      sizes.set(path, size);
    },
    /** Give trees cut short from now on. */
    truncateTrees() {
      truncated = true;
    },
    /** The text of a file, or undefined. */
    file(name, path) {
      return repos.get(name)?.files.get(path);
    },
    /** Make every GraphQL request fail, as when GitHub has an outage. */
    breakGraphql() {
      graphqlFate = () => 'fail';
    },
    /**
     * Say what happens to each GraphQL request, by its number counted from
     * the first one this GitHub got: 'fail' (502), 'hang' (no answer ever,
     * as when the app is closed while it waits), or 'answer'.
     */
    graphqlFate(fate) {
      graphqlFate = fate;
    },
    /** Answer the requests left hanging, with a 502, so what waited on them can end. */
    releaseHung() {
      hung.splice(0).forEach((answer) => answer());
    },
    /** Something to do before each GraphQL answer, such as a note being edited meanwhile. */
    whileAnswering(action) {
      whileAnswering = action;
    },
    get graphqlRequests() {
      return graphqlRequests;
    },
  };
}
