import { Buffer } from 'node:buffer';

import { clock } from './fakes/clock.mjs';

// A Gitea that lives in memory, for the endpoints the phone app calls. The
// statuses and bodies are the ones a real Gitea 28.4 gave when the same
// requests were sent to it on 2026-11-16:
//   - an unknown token is 401;
//   - a repository with no commits reports "empty", and its tree is refused
//     with 400 "sha not found", the answer a missing branch gets too;
//   - a repository that is not there is 404;
//   - files are created with POST and updated with PUT plus the old sha, and
//     a file can be created in a repository that has no commits yet.
// The commits of one file are what gitea.com (Gitea 29.0) and Codeberg
// (Forgejo 17) gave on 2026-12-22: newest first, in pages of 50 whatever
// `limit` asks for, with X-Total-Count counting them all.
/** The server's CommitsRangeSize: the size of a page of one file's commits. */
const COMMITS_RANGE = 50;

export function fakeGitea(origin = 'https://gitea.example') {
  const tokens = new Set();
  const repos = new Map();
  /** Requests for commits that fail: a test sets it to pick them out by their URL. */
  let commitsFail = () => false;

  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const encode = (text) => Buffer.from(text, 'utf8').toString('base64');
  const decode = (text) => Buffer.from(text, 'base64').toString('utf8');

  async function fetch(input, options = {}) {
    const url = new URL(String(input));
    const method = options.method ?? 'GET';
    if (url.origin !== origin) throw new TypeError('Network request failed');
    const token = (options.headers?.Authorization ?? '').replace(/^token /, '');
    if (!tokens.has(token)) return json(401, { message: 'invalid username, password or token' });

    const match = url.pathname.match(/^\/api\/v1\/repos\/([^/]+\/[^/]+)(\/.*)?$/);
    if (!match) return json(404, { message: 'not found' });
    const repo = repos.get(match[1]);
    if (!repo) return json(404, { message: 'The target couldn\'t be found.' });
    const rest = match[2] ?? '';
    const empty = repo.files.size === 0 && !repo.committed;

    if (rest === '') return json(200, { default_branch: repo.branch, empty });

    const tree = rest.match(/^\/git\/trees\/([^/]+)$/);
    if (tree) {
      const ref = decodeURIComponent(tree[1]);
      if (empty || ref !== repo.branch) return json(400, { message: `sha not found [${ref}]` });
      return json(200, { tree: [...repo.files.keys()].sort().map((path) => ({ path, type: 'blob', sha: `sha-of-${path}` })) });
    }

    if (rest === '/commits' && url.searchParams.has('path')) {
      if (commitsFail(url)) return json(500, { message: 'internal server error' });
      const dates = repo.history.get(url.searchParams.get('path')) ?? [];
      const page = Number(url.searchParams.get('page') ?? 1);
      const commits = dates.slice((page - 1) * COMMITS_RANGE, page * COMMITS_RANGE).map((date) => ({ commit: { author: { date } } }));
      const response = json(dates.length === 0 ? 404 : 200, dates.length === 0 ? { message: 'not found' } : commits);
      response.headers.set('X-Total-Count', String(dates.length));
      return response;
    }

    const contents = rest.match(/^\/contents\/(.+)$/);
    if (!contents) return json(404, { message: 'not found' });
    const path = contents[1].split('/').map(decodeURIComponent).join('/');
    if (method === 'GET') {
      return repo.files.has(path) ? json(200, { content: encode(repo.files.get(path)), sha: `sha-of-${path}` }) : json(404, { message: 'not found' });
    }
    const body = JSON.parse(options.body);
    if (method === 'POST' && repo.files.has(path)) return json(422, { message: 'repository file already exists' });
    if (method === 'PUT' && body.sha !== `sha-of-${path}`) return json(422, { message: 'sha does not match' });
    repo.files.set(path, decode(body.content));
    repo.history.set(path, [new Date(clock.now).toISOString(), ...(repo.history.get(path) ?? [])]);
    repo.committed = true;
    return json(method === 'POST' ? 201 : 200, { content: { path } });
  }

  return {
    fetch,
    token(name) {
      tokens.add(name);
      return name;
    },
    /** Creates a repository; pass files to give it a first commit, or nothing for one with no commits. */
    repo(path, files, branch = 'main') {
      const date = new Date(clock.now).toISOString();
      const repo = { files: new Map(Object.entries(files ?? {})), committed: Boolean(files), branch, history: new Map() };
      for (const file of repo.files.keys()) repo.history.set(file, [date]);
      repos.set(path, repo);
      return repo;
    },
    /** A commit that writes a file, authored at a time given as an ISO date. */
    commit(repoPath, path, content, authoredDate) {
      const repo = repos.get(repoPath);
      repo.files.set(path, content);
      repo.history.set(path, [authoredDate, ...(repo.history.get(path) ?? [])]);
      repo.committed = true;
    },
    remove(path) {
      repos.delete(path);
    },
    /** Make the requests for commits that `fails(url)` picks out fail with 500. */
    failCommits(fails) {
      commitsFail = fails;
    },
    url: (path) => `${origin}/${path}.git`,
  };
}
