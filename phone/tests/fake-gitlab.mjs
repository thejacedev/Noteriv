// A GitLab that lives in memory, for the endpoints the phone app calls. The
// statuses and bodies are the ones a real GitLab 19.5 gave when the same
// requests were sent to it on 2026-11-16:
//   - an unknown token is 401 everywhere;
//   - a token may always read its own description, whatever its scopes;
//   - reading needs the api or read_api scope, writing needs api, and the
//     refusal is 403 "insufficient_scope" (read_repository and
//     write_repository open git over HTTPS, not this API);
//   - an account without push rights on a protected branch gets 403
//     "You are not allowed to push into this branch", with the api scope or not;
//   - a token also has a role in the project (asked again of GitLab 19.6 on
//     2026-11-24, with project access tokens of every role): the project's
//     description is readable by all of them and carries the role as
//     permissions.project_access.access_level; Guest (10) gets a bare
//     403 "403 Forbidden" for the branch, the tree and the files of a private
//     project; Reporter (20) reads and never writes; Developer (30) writes
//     unless the branch is protected, which a new project's default branch
//     is; Maintainer (40) writes. A branch says so itself in can_push. A
//     project with no commits has no branch (404 "Branch Not Found") and
//     takes its first file from a Maintainer only;
//   - a project with no commits reports empty_repo and answers 404
//     "Tree Not Found" for its tree, the status it also gives for a branch
//     that does not exist and that a missing project gives too.
// The commits of one file are what gitlab.com gave on 2026-12-23: newest
// first, per_page at a time, with X-Next-Page empty on the last page and no
// count of them; a path with no commits gives an empty list.
// A file is listed in the tree under the sha of its Git blob, which a raw
// file carries in X-Gitlab-Blob-Id (gitlab.com, 2026-12-23). The tree and a
// raw file can be asked for by the commit the branch is at as well. A raw
// file also names the last commit that changed it, in X-Gitlab-Last-Commit-Id,
// and a deletion that gives that as last_commit_id is refused once another
// commit changed the file.
import { clock } from './fakes/clock.mjs';
import { blobSha } from './fakes/git-blob.mjs';

/** The commit that last changed a file: a new one each time it is written, whatever its text. */
const lastCommit = (project, path) => blobSha(JSON.stringify([path, project.files.get(path), project.history.get(path)?.length]));

export function fakeGitLab(origin = 'https://gitlab.example') {
  const tokens = new Map();
  const projects = new Map();
  const requests = [];
  /** Requests for commits that fail: a test sets it to pick them out by their URL. */
  let commitsFail = () => false;
  /** The files of the commits given out, by sha. */
  const snapshots = new Map();
  /** Whether a raw file names the last commit that changed it. */
  let namesCommits = true;

  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const insufficient = () => json(403, { error: 'insufficient_scope', error_description: 'The request requires higher privileges than provided by the access token.', scope: 'api' });

  async function fetch(input, options = {}) {
    const url = new URL(String(input));
    const method = options.method ?? 'GET';
    requests.push(`${method} ${url.pathname}${url.search}`);
    if (url.origin !== origin) throw new TypeError('Network request failed');
    if (!url.pathname.startsWith('/api/v4/')) return json(404, { error: '404 Not Found' });

    const held = tokens.get(options.headers?.['PRIVATE-TOKEN']);
    if (!held) return json(401, { message: '401 Unauthorized' });
    const { scopes, role } = held;
    const route = url.pathname.slice('/api/v4'.length);
    if (route === '/personal_access_tokens/self') return json(200, { scopes, granular: false, active: true });

    const canRead = scopes.includes('api') || scopes.includes('read_api');
    const canWrite = scopes.includes('api');
    const match = route.match(/^\/projects\/([^/]+)(\/.*)?$/);
    if (!match) return json(404, { error: '404 Not Found' });
    if (!canRead) return insufficient();
    const project = projects.get(decodeURIComponent(match[1]));
    if (!project) return json(404, { message: '404 Project Not Found' });
    const rest = match[2] ?? '';

    if (rest === '') {
      return json(200, { default_branch: project.branch, empty_repo: project.commits === 0, permissions: { project_access: { access_level: role }, group_access: null } });
    }

    /** The files at a branch or a commit, or undefined when it is not there. */
    const filesAt = (ref) => (project.commits > 0 && ref === project.branch ? project.files : snapshots.get(ref));

    // Everything below is the repository itself, which Guest may not see in a private project.
    if (role < 20 && !project.public) return json(403, { message: '403 Forbidden' });
    const mayPush = role >= 40 || (role >= 30 && !project.protected && project.commits > 0);

    const asked = rest.match(/^\/repository\/branches\/([^/]+)$/);
    if (asked) {
      if (project.commits === 0 || decodeURIComponent(asked[1]) !== project.branch) return json(404, { message: '404 Branch Not Found' });
      const id = blobSha(JSON.stringify([project.commits, [...project.files].sort()]));
      snapshots.set(id, new Map(project.files));
      return json(200, { name: project.branch, commit: { id }, default: true, protected: project.protected, can_push: mayPush });
    }

    if (rest === '/repository/tree') {
      const files = filesAt(url.searchParams.get('ref'));
      if (!files) return json(404, { message: '404 Tree Not Found' });
      const perPage = Number(url.searchParams.get('per_page') ?? 20);
      const page = Number(url.searchParams.get('page') ?? 1);
      const all = [...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, content]) => ({ id: blobSha(content), path, type: 'blob' }));
      return json(200, all.slice((page - 1) * perPage, page * perPage));
    }

    if (rest === '/repository/commits') {
      if (commitsFail(url)) return json(500, { message: '500 Internal Server Error' });
      const dates = url.searchParams.get('ref_name') === project.branch ? project.history.get(url.searchParams.get('path')) ?? [] : [];
      const perPage = Number(url.searchParams.get('per_page') ?? 20);
      const page = Number(url.searchParams.get('page') ?? 1);
      const response = json(200, dates.slice((page - 1) * perPage, page * perPage).map((authored_date) => ({ authored_date })));
      response.headers.set('X-Next-Page', page * perPage < dates.length ? String(page + 1) : '');
      return response;
    }

    const file = rest.match(/^\/repository\/files\/([^/]+)(\/raw)?$/);
    if (!file) return json(404, { error: '404 Not Found' });
    const path = decodeURIComponent(file[1]);
    if (file[2]) {
      const text = filesAt(url.searchParams.get('ref'))?.get(path);
      if (text === undefined) return json(404, { message: '404 File Not Found' });
      const headers = { 'X-Gitlab-Blob-Id': blobSha(text) };
      if (namesCommits) headers['X-Gitlab-Last-Commit-Id'] = lastCommit(project, path);
      return new Response(text, { status: 200, headers });
    }
    if (method !== 'POST' && method !== 'PUT' && method !== 'DELETE') return json(405, { message: '405 Method Not Allowed' });
    if (!canWrite) return insufficient();
    if (!mayPush) return json(403, { message: '403 Forbidden - You are not allowed to push into this branch' });
    if (method === 'DELETE') {
      if (!project.files.has(path)) return json(400, { message: "A file with this name doesn't exist" });
      const known = JSON.parse(options.body).last_commit_id;
      if (known && known !== lastCommit(project, path)) return json(400, { message: 'You are attempting to delete a file that has been previously updated.' });
      project.files.delete(path);
      project.commits++;
      return new Response(null, { status: 204 });
    }
    if (method === 'POST' && project.files.has(path)) return json(400, { message: 'A file with this name already exists' });
    if (method === 'PUT' && !project.files.has(path)) return json(400, { message: "A file with this name doesn't exist" });
    project.files.set(path, JSON.parse(options.body).content);
    project.history.set(path, [new Date(clock.now).toISOString(), ...(project.history.get(path) ?? [])]);
    project.commits++;
    return json(method === 'POST' ? 201 : 200, { file_path: path, branch: 'main' });
  }

  return {
    fetch,
    requests,
    /**
     * Registers a token and returns it. The role is the access level it has
     * in every project here: 10 Guest, 20 Reporter, 30 Developer,
     * 40 Maintainer, 50 Owner (a personal token on one's own project).
     */
    token(name, scopes, role = 50) {
      tokens.set(name, { scopes, role });
      return name;
    },
    /**
     * Creates a private project whose default branch is protected, as GitLab
     * makes them; pass files to give it a first commit, or nothing for a
     * project with no commits. Set `protected` or `public` on the result to
     * change that.
     */
    project(path, files, branch = 'main') {
      const project = { files: new Map(Object.entries(files ?? {})), commits: files ? 1 : 0, branch, protected: true, public: false, history: new Map() };
      for (const file of project.files.keys()) project.history.set(file, [new Date(clock.now).toISOString()]);
      projects.set(path, project);
      return project;
    },
    /** A commit that writes a file, authored at a time given as an ISO date. */
    commit(projectPath, path, content, authoredDate) {
      const project = projects.get(projectPath);
      project.files.set(path, content);
      project.history.set(path, [authoredDate, ...(project.history.get(path) ?? [])]);
      project.commits++;
    },
    remove(path) {
      projects.delete(path);
    },
    /** Leave out the last commit of a raw file, as a proxy that drops headers it does not know would. */
    withoutLastCommits() {
      namesCommits = false;
    },
    /** Make the requests for commits that `fails(url)` picks out fail with 500. */
    failCommits(fails) {
      commitsFail = fails;
    },
    url: (path) => `${origin}/${path}.git`,
  };
}
