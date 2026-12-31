import { Buffer } from 'node:buffer';

import { clock } from './fakes/clock.mjs';
import { blobSha } from './fakes/git-blob.mjs';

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
// The tree is what Gitea 1.27.3 and 28.5 and Codeberg gave on 2026-12-23:
// recursive, folders listed as entries of their own, 1000 entries a page
// with `truncated` while there are more and a null tree past the last page,
// and `sha` naming the commit it was read from, by which the later pages can
// be asked for too. A file is listed under the sha of its Git blob, which the
// contents API gives too, and a write answers with the blob's new sha.
// A branch, asked for by name, gives the commit it is at as `commit.id`, the
// sha the tree names (Gitea 1.27.3, 2026-12-24), and a branch that is not
// there is 404. Here a commit is named after the files it holds and how many
// commits came before it, and a file can be asked for by it as `ref` too.
/** The server's CommitsRangeSize: the size of a page of one file's commits. */
const COMMITS_RANGE = 50;

export function fakeGitea(origin = 'https://gitea.example') {
  const tokens = new Set();
  const repos = new Map();
  /** Requests for commits that fail: a test sets it to pick them out by their URL. */
  let commitsFail = () => false;
  let treePage = 1000;
  /** Every request, as "METHOD /path?query". */
  const requests = [];
  /** The files of the commits given out, by sha. */
  const snapshots = new Map();

  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const encode = (text) => Buffer.from(text, 'utf8').toString('base64');
  const decode = (text) => Buffer.from(text, 'base64').toString('utf8');
  /** The commit a repository is at. */
  function headOf(repo) {
    const sha = blobSha(JSON.stringify([repo.commits, [...repo.files].sort()]));
    snapshots.set(sha, new Map(repo.files));
    return sha;
  }

  async function fetch(input, options = {}) {
    const url = new URL(String(input));
    const method = options.method ?? 'GET';
    requests.push(`${method} ${url.pathname}${url.search}`);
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

    const branch = rest.match(/^\/branches\/([^/]+)$/);
    if (branch) {
      if (empty || decodeURIComponent(branch[1]) !== repo.branch) return json(404, { message: 'branch does not exist' });
      return json(200, { name: repo.branch, commit: { id: headOf(repo) } });
    }

    const tree = rest.match(/^\/git\/trees\/([^/]+)$/);
    if (tree) {
      const ref = decodeURIComponent(tree[1]);
      if (!snapshots.has(ref) && (empty || ref !== repo.branch)) return json(400, { message: `sha not found [${ref}]` });
      const sha = snapshots.has(ref) ? ref : headOf(repo);
      const files = snapshots.get(sha);
      const folders = new Set([...files.keys()].flatMap((path) => path.split('/').slice(0, -1).map((_, n, parts) => parts.slice(0, n + 1).join('/'))));
      const entries = [
        ...[...folders].map((path) => ({ path, type: 'tree', sha: blobSha(`folder ${path}`) })),
        ...[...files].map(([path, content]) => ({ path, type: 'blob', sha: blobSha(content) })),
      ].sort((a, b) => (a.path < b.path ? -1 : 1));
      const page = Number(url.searchParams.get('page') ?? 1);
      const items = entries.slice((page - 1) * treePage, page * treePage);
      return json(200, { sha, tree: items.length > 0 ? items : null, truncated: page * treePage < entries.length, page, total_count: entries.length });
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
      const ref = url.searchParams.get('ref');
      const text = (ref === null || ref === repo.branch ? repo.files : snapshots.get(ref))?.get(path);
      return text === undefined ? json(404, { message: 'not found' }) : json(200, { content: encode(text), sha: blobSha(text) });
    }
    const body = JSON.parse(options.body);
    if (method === 'DELETE') {
      if (!repo.files.has(path)) return json(404, { message: 'file not found' });
      if (body.sha !== blobSha(repo.files.get(path))) return json(422, { message: 'sha does not match' });
      repo.files.delete(path);
      repo.commits++;
      return json(200, { content: null, commit: { sha: headOf(repo) } });
    }
    if (method === 'POST' && repo.files.has(path)) return json(422, { message: 'repository file already exists' });
    if (method === 'PUT' && (!repo.files.has(path) || body.sha !== blobSha(repo.files.get(path)))) return json(422, { message: 'sha does not match' });
    const content = decode(body.content);
    repo.files.set(path, content);
    repo.history.set(path, [new Date(clock.now).toISOString(), ...(repo.history.get(path) ?? [])]);
    repo.committed = true;
    repo.commits++;
    return json(method === 'POST' ? 201 : 200, { content: { path, sha: blobSha(content) } });
  }

  return {
    fetch,
    requests,
    token(name) {
      tokens.add(name);
      return name;
    },
    /** Creates a repository; pass files to give it a first commit, or nothing for one with no commits. */
    repo(path, files, branch = 'main') {
      const date = new Date(clock.now).toISOString();
      const repo = { files: new Map(Object.entries(files ?? {})), committed: Boolean(files), commits: files ? 1 : 0, branch, history: new Map() };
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
      repo.commits++;
    },
    remove(path) {
      repos.delete(path);
    },
    /** Make the requests for commits that `fails(url)` picks out fail with 500. */
    failCommits(fails) {
      commitsFail = fails;
    },
    /** Give the tree this many entries a page instead of 1000. */
    treePageSize(size) {
      treePage = size;
    },
    url: (path) => `${origin}/${path}.git`,
  };
}
