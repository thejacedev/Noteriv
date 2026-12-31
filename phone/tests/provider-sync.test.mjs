import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { forgetDeletedNotes, trashEntry } from '@/lib/deleted-notes';
import { REQUESTS } from '@/lib/in-time';
import * as GitSync from '@/lib/provider-sync';
import { vaultFileUri } from '@/lib/sync-state';

import { fakeGitea } from './fake-gitea.mjs';
import { fakeGitLab } from './fake-gitlab.mjs';
import * as FS from './fakes/file-system.mjs';
import { device } from './fakes/file-times-native.mjs';
import { keepAnswers } from './fakes/http-cache.mjs';

const VAULT = 'file:///data/vaults/Notes/';
const PROJECT = 'me/notes';

let gitlab;
let api;
let realFetch;

const note = (path, content) => FS.writeFile(vaultFileUri(VAULT, path), content);
/** The vault's notes, without the sync bookkeeping file. */
const notes = () => Object.fromEntries(Object.entries(FS.snapshot(VAULT)).filter(([path]) => !path.startsWith('.noteriv/')));
// The app always passes a branch: "main" for a new vault, or the one the check found.
const sync = (token = api, branch = 'main') => GitSync.sync(VAULT, token, gitlab.url(PROJECT), branch, 'gitlab');
const check = (url, token = api) => GitSync.checkRemote(url, token, 'gitlab');
const problem = async (url, token = api) => {
  const result = await check(url, token);
  assert.equal(result.ok, false);
  return result.problem;
};

beforeEach(() => {
  FS.reset();
  forgetDeletedNotes();
  gitlab = fakeGitLab();
  api = gitlab.token('glpat-api', ['api']);
  realFetch = globalThis.fetch;
  globalThis.fetch = gitlab.fetch;
});

const REQUESTS_DEFAULTS = { ...REQUESTS };

afterEach(() => {
  globalThis.fetch = realFetch;
  Object.assign(REQUESTS, REQUESTS_DEFAULTS);
});

test('the provider is read from the host name, and a hint settles a host that does not say', () => {
  assert.equal(GitSync.detectProvider('https://gitlab.com/me/notes.git'), 'gitlab');
  assert.equal(GitSync.detectProvider('git@gitlab.com:me/notes.git'), 'gitlab');
  assert.equal(GitSync.detectProvider('https://gitlab.mycorp.example/team/notes'), 'gitlab');
  assert.equal(GitSync.detectProvider('https://github.com/me/notes'), 'github');
  assert.equal(GitSync.detectProvider('https://git.mycorp.example/team/notes.git'), null);
  assert.equal(GitSync.detectProvider('https://git.mycorp.example/team/notes.git', 'gitlab'), 'gitlab');
});

test('a self-hosted address without a hint is refused instead of guessed', async () => {
  const result = await GitSync.sync(VAULT, api, 'https://git.mycorp.example/team/notes.git', 'main');
  assert.equal(result.pulled + result.pushed, 0);
  assert.match(result.errors[0], /Unknown Git provider/);
});

test('the check passes an address and token that work', async () => {
  gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  assert.deepEqual(await check(gitlab.url(PROJECT)), { ok: true, branch: 'main' });
});

test('the check passes a project with no commits yet', async () => {
  gitlab.project(PROJECT);
  assert.deepEqual(await check(gitlab.url(PROJECT)), { ok: true, branch: 'main' });
});

test('the check finds the default branch, and syncing it works when it is not "main"', async () => {
  const project = gitlab.project(PROJECT, { 'README.md': '# notes\n' }, 'master');
  note('Inbox.md', 'from the phone\n');

  const found = await check(gitlab.url(PROJECT));
  assert.deepEqual(found, { ok: true, branch: 'master' });
  assert.deepEqual(await sync(api, found.branch), { pulled: 1, pushed: 1, errors: [] });
  assert.equal(project.files.get('Inbox.md'), 'from the phone\n');
});

test('a branch that is not there is named, and no note is touched', async () => {
  gitlab.project(PROJECT, { 'README.md': '# notes\n' }, 'master');
  note('Inbox.md', 'from the phone\n');

  const result = await sync(api, 'main');
  assert.equal(result.pulled + result.pushed, 0);
  assert.match(result.errors[0], /has no branch "main"/);
  assert.deepEqual(notes(), { 'Inbox.md': 'from the phone\n' });
});

test('the check names the scopes of a token that cannot use the API', async () => {
  gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  // The scopes the desktop guide asks for: right for git over HTTPS, refused by the API.
  const desktop = gitlab.token('glpat-desktop', ['read_repository', 'write_repository']);
  const refused = await problem(gitlab.url(PROJECT), desktop);
  assert.match(refused, /read_repository, write_repository/);
  assert.match(refused, /"api" scope/);

  // read_api can pull but never push, so it is refused up front as well.
  const readOnly = gitlab.token('glpat-read', ['read_api']);
  assert.match(await problem(gitlab.url(PROJECT), readOnly), /scope read_api\b.*"api" scope/);
});

test('the check tells a wrong token from a wrong address', async () => {
  gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  assert.match(await problem(gitlab.url(PROJECT), 'glpat-mistyped'), /rejected the token \(401\)/);
  assert.match(await problem(gitlab.url('me/other')), /repository not found \(404\)/);
  assert.match(await problem('my notes repo'), /does not look like a repository address/);
  assert.match(await problem('https://gitlab.example'), /does not look like a repository address/);
  assert.match(await problem('https://github.com/me/notes.git'), /GitHub address/);
});

test('the check explains a server that cannot be reached', async () => {
  // What fetch does on a phone for a refused connection, plain http on Android,
  // or a certificate the phone does not trust.
  const https = await problem('https://git.unreachable.example/me/notes.git');
  assert.match(https, /Could not reach https:\/\/git\.unreachable\.example \(Network request failed\)/);
  assert.match(https, /CA certificate/);
  assert.doesNotMatch(https, /should start with https/);

  const http = await problem('http://git.unreachable.example/me/notes.git');
  assert.match(http, /should start with https:\/\//);
});

test('the status line leads with the first error in full', () => {
  assert.equal(GitSync.describeResult({ pulled: 2, pushed: 1, errors: [] }), 'Pulled: 2, Pushed: 1');
  assert.equal(
    GitSync.describeResult({ pulled: 0, pushed: 0, errors: ['Pull failed: Could not read the repository: nope.', 'Push failed: Could not read the repository: nope.'] }),
    'Sync failed: Could not read the repository: nope (and 1 more). Pulled: 0, Pushed: 0',
  );
  assert.equal(
    GitSync.describeResult({ pulled: 3, pushed: 0, errors: ['Push a.md: Failed to write file a.md: no'] }),
    'Sync failed: Push a.md: Failed to write file a.md: no. Pulled: 3, Pushed: 0',
  );
});

test('a refused token is explained with the scope GitLab wants', async () => {
  const project = gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  note('Inbox.md', 'from the phone\n');

  const desktop = gitlab.token('glpat-desktop', ['read_repository', 'write_repository']);
  const refused = await sync(desktop);
  assert.equal(refused.pulled + refused.pushed, 0);
  assert.match(GitSync.describeResult(refused), /^Sync failed: Failed to get repository tree: .*\(403\).*"api" scope/);

  const readOnly = gitlab.token('glpat-read', ['read_api']);
  const half = await sync(readOnly);
  assert.equal(half.pulled, 1);
  assert.equal(half.pushed, 0);
  assert.match(half.errors[0], /Push Inbox\.md: Failed to write file Inbox\.md: .*"api" scope/);
  assert.equal(project.files.has('Inbox.md'), false);
});

test('the check turns away a token whose role cannot read a private repository', async () => {
  gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  // A project access token made with the Guest role: the "api" scope is there, and it can read nothing.
  const guest = gitlab.token('glpat-guest', ['api'], 10);
  const refused = await problem(gitlab.url(PROJECT), guest);
  assert.match(refused, /may not read the files/);
  assert.match(refused, /Guest role/);
  assert.match(refused, /Maintainer role/);
});

test('the check turns away a token that can read and never write', async () => {
  gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  const reporter = gitlab.token('glpat-reporter', ['api'], 20);
  const refused = await problem(gitlab.url(PROJECT), reporter);
  assert.match(refused, /may read this repository but not write to its branch "main"/);
  assert.match(refused, /Reporter role/);

  // In a public project Guest reads too, and still cannot write.
  gitlab.project('me/public', { 'README.md': '# notes\n' }).public = true;
  const guest = gitlab.token('glpat-guest', ['api'], 10);
  assert.match(await problem(gitlab.url('me/public'), guest), /not write to its branch "main".*Guest role/);
});

test('the check names the protected branch for a Developer, and passes once Developers may push', async () => {
  const project = gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  const developer = gitlab.token('glpat-developer', ['api'], 30);
  const refused = await problem(gitlab.url(PROJECT), developer);
  assert.match(refused, /not write to its branch "main"/);
  assert.match(refused, /branch is protected and the token has the Developer role/);
  assert.match(refused, /Protected branches/);

  project.protected = false;
  assert.deepEqual(await check(gitlab.url(PROJECT), developer), { ok: true, branch: 'main' });
  note('Inbox.md', 'from the phone\n');
  assert.deepEqual(await sync(developer), { pulled: 1, pushed: 1, errors: [] });
});

test('the check passes a Maintainer and an Owner', async () => {
  gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  assert.deepEqual(await check(gitlab.url(PROJECT), gitlab.token('glpat-maintainer', ['api'], 40)), { ok: true, branch: 'main' });
  assert.deepEqual(await check(gitlab.url(PROJECT), api), { ok: true, branch: 'main' });
});

test('a project with no commits has no branch to ask: only a role that can never write is turned away', async () => {
  gitlab.project(PROJECT);
  assert.match(await problem(gitlab.url(PROJECT), gitlab.token('glpat-guest', ['api'], 10)), /may not read the files/);
  const refused = await problem(gitlab.url(PROJECT), gitlab.token('glpat-reporter', ['api'], 20));
  assert.match(refused, /may read this repository but not write to it,/);
  assert.match(refused, /Reporter role/);
  assert.equal((await check(gitlab.url(PROJECT), gitlab.token('glpat-developer', ['api'], 30))).ok, true);
  assert.equal((await check(gitlab.url(PROJECT), gitlab.token('glpat-maintainer', ['api'], 40))).ok, true);
});

test('the check passes a server that does not tell the role', async () => {
  // An older or stricter GitLab may leave permissions out or refuse the branch question
  // for a reason of its own: a check that cannot ask must not block a remote that works.
  gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  const plain = gitlab.fetch;
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    if (url.pathname.includes('/repository/branches/')) return new Response('{"message":"500 Internal Server Error"}', { status: 500 });
    const response = await plain(input, options);
    if (!url.pathname.endsWith(encodeURIComponent(PROJECT))) return response;
    const { permissions, ...rest } = await response.json();
    return new Response(JSON.stringify(rest), { status: 200 });
  };
  assert.deepEqual(await check(gitlab.url(PROJECT)), { ok: true, branch: 'main' });
});

test('a refused push names the role and the branch protection, not the scope', async () => {
  const project = gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  // A vault connected before the check asked about roles: a Developer on a
  // project whose default branch only Maintainers may push to.
  const developer = gitlab.token('glpat-developer', ['api'], 30);
  note('Inbox.md', 'from the phone\n');

  const result = await sync(developer);
  assert.equal(result.pulled, 1);
  assert.equal(result.pushed, 0);
  assert.match(result.errors[0], /Push Inbox\.md: Failed to write file Inbox\.md: the token may not write to this branch \(403\)/);
  assert.match(result.errors[0], /Maintainer role/);
  assert.match(result.errors[0], /Protected branches/);
  assert.doesNotMatch(result.errors[0], /"api" scope/);
  assert.equal(notes()['Inbox.md'], 'from the phone\n');
  assert.equal(project.files.has('Inbox.md'), false);
});

test('a refused read points at the role as well', async () => {
  gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  const guest = gitlab.token('glpat-guest', ['api'], 10);
  const result = await sync(guest);
  assert.equal(result.pulled + result.pushed, 0);
  assert.match(GitSync.describeResult(result), /^Sync failed: Failed to get repository tree: the server refused this \(403: 403 Forbidden\)/);
  assert.match(result.errors[0], /Guest cannot read a private repository/);
});

test('notes sync both ways with a project that has commits', async () => {
  const project = gitlab.project(PROJECT, { 'README.md': '# notes\n', 'Projects/Plan 2026.md': 'plan\n' });
  note('Inbox.md', 'from the phone\n');
  note('Ünïcode/Café notes.md', 'é ü 日本語\n');

  const first = await sync();
  assert.deepEqual(first, { pulled: 2, pushed: 2, errors: [] });
  assert.deepEqual(notes(), {
    'Inbox.md': 'from the phone\n',
    'Projects/Plan 2026.md': 'plan\n',
    'README.md': '# notes\n',
    'Ünïcode/Café notes.md': 'é ü 日本語\n',
  });
  assert.equal(project.files.get('Ünïcode/Café notes.md'), 'é ü 日本語\n');

  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });

  // A note deleted on the server is removed here, because this copy was synced and not edited since.
  project.files.delete('Projects/Plan 2026.md');
  const afterDelete = await sync();
  assert.equal(afterDelete.pulled, 1);
  assert.equal('Projects/Plan 2026.md' in notes(), false);
});

test('more notes than one page of the tree are all pulled', async () => {
  const files = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`notes/n${String(i).padStart(3, '0')}.md`, `note ${i}\n`]));
  gitlab.project(PROJECT, files);
  const result = await sync();
  assert.equal(result.pulled, 120);
  assert.deepEqual(result.errors, []);
  assert.equal(Object.keys(notes()).length, 120);
});

test('a project with no commits takes the first notes instead of failing', async () => {
  const project = gitlab.project(PROJECT);
  note('First note.md', 'hello\n');
  note('Folder/Second note.md', 'second\n');

  assert.deepEqual(await sync(), { pulled: 0, pushed: 2, errors: [] });
  assert.deepEqual(Object.fromEntries(project.files), { 'First note.md': 'hello\n', 'Folder/Second note.md': 'second\n' });
  assert.deepEqual(notes(), { 'First note.md': 'hello\n', 'Folder/Second note.md': 'second\n' });
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
});

test('a project made again, empty, at the same address does not wipe the phone', async () => {
  gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  note('Keep me.md', 'synced once\n');
  await sync();

  // Same address, no commits: the notes here were all synced and are unchanged,
  // which is exactly what pull deletes when the remote "no longer has" them.
  const reborn = gitlab.project(PROJECT);
  const result = await sync();
  assert.deepEqual(result.errors, []);
  assert.equal(notes()['Keep me.md'], 'synced once\n');
  assert.equal(reborn.files.get('Keep me.md'), 'synced once\n');
});

test('a tree that is missing for any other reason is an error, never "no files"', async () => {
  gitlab.project(PROJECT, { 'README.md': '# notes\n' });
  note('Keep me.md', 'synced once\n');
  await sync();

  // The project is gone (deleted, moved, or the token lost access). With the
  // branch already known, the tree request is the first to see the 404.
  gitlab.remove(PROJECT);
  const result = await GitSync.pull(VAULT, api, gitlab.url(PROJECT), 'main', 'gitlab');
  assert.equal(result.pulled, 0);
  assert.match(result.errors[0], /Pull failed: Failed to get repository tree: repository not found \(404\)/);
  assert.deepEqual(notes(), { 'Keep me.md': 'synced once\n', 'README.md': '# notes\n' });
});

// Gitea and Forgejo go through the same pull and push, with their own API underneath.

function gitea() {
  const server = fakeGitea();
  const token = server.token('gitea-token');
  globalThis.fetch = server.fetch;
  const url = server.url(PROJECT);
  return { server, token, url, sync: (branch = 'main') => GitSync.sync(VAULT, token, url, branch, 'gitea') };
}

test('Gitea: the check finds the default branch and notes sync both ways', async () => {
  const { server, token, url, sync: syncGitea } = gitea();
  const repo = server.repo(PROJECT, { 'README.md': '# notes\n' }, 'trunk');
  note('Projects/Plan 2026.md', 'plan\n');

  const found = await GitSync.checkRemote(url, token, 'gitea');
  assert.deepEqual(found, { ok: true, branch: 'trunk' });
  assert.deepEqual(await syncGitea(found.branch), { pulled: 1, pushed: 1, errors: [] });
  assert.equal(repo.files.get('Projects/Plan 2026.md'), 'plan\n');

  note('Projects/Plan 2026.md', 'plan v2\n');
  assert.deepEqual(await syncGitea(found.branch), { pulled: 0, pushed: 1, errors: [] });
  assert.equal(repo.files.get('Projects/Plan 2026.md'), 'plan v2\n');
});

test('Gitea: a repository with no commits takes the first notes', async () => {
  const { server, sync: syncGitea } = gitea();
  const repo = server.repo(PROJECT);
  note('First note.md', 'hello\n');

  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 1, errors: [] });
  assert.equal(repo.files.get('First note.md'), 'hello\n');
  assert.deepEqual(notes(), { 'First note.md': 'hello\n' });
});

test('Gitea: a missing branch or repository is an error, never "no files"', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'README.md': '# notes\n' });
  note('Keep me.md', 'synced once\n');
  await syncGitea();
  const synced = { 'Keep me.md': 'synced once\n', 'README.md': '# notes\n' };

  const wrongBranch = await syncGitea('trunk');
  assert.match(wrongBranch.errors[0], /has no branch "trunk"/);
  assert.deepEqual(notes(), synced);

  server.remove(PROJECT);
  const gone = await syncGitea();
  assert.match(gone.errors[0], /repository not found \(404\)/);
  assert.deepEqual(notes(), synced);
});

// What sync leaves alone. Until the state named what the server has, every
// sync downloaded every note twice; a phone with a few hundred notes took
// minutes, and the next sync started seconds later.

const downloads = (server) => server.requests.filter((request) => request.startsWith('GET ') && request.includes('/contents/'));
const uploads = (server) => server.requests.filter((request) => /^(PUT|POST) /.test(request));
const state = async () => JSON.parse(await FS.readFile(vaultFileUri(VAULT, '.noteriv/sync-state.json')));

test('Gitea: a sync with nothing changed downloads no note, and a change on either side moves only that note', async () => {
  const { server, sync: syncGitea } = gitea();
  const repo = server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n', 'Ideas/Three.md': 'three\n' });
  assert.deepEqual(await syncGitea(), { pulled: 3, pushed: 0, errors: [] });
  assert.equal(downloads(server).length, 3);

  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(downloads(server), []);

  // Changed on the server: only that note is downloaded.
  server.commit(PROJECT, 'Two.md', 'two, changed\n', '2025-02-01T00:00:00Z');
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  assert.deepEqual(downloads(server).map((request) => request.split('?')[0]), ['GET /api/v1/repos/me/notes/contents/Two.md']);
  assert.equal(notes()['Two.md'], 'two, changed\n');

  // Changed on the phone: uploaded over the text the server has, with nothing downloaded.
  note('Ideas/Three.md', 'three, edited here\n');
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 1, errors: [] });
  assert.deepEqual(downloads(server), []);
  assert.equal(repo.files.get('Ideas/Three.md'), 'three, edited here\n');

  // The server named what it wrote, so the next sync has nothing to do.
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual([...downloads(server), ...uploads(server)], []);
});

test('Gitea: a note changed on both sides still keeps both, and one deleted on the server still goes', async () => {
  const { server, sync: syncGitea } = gitea();
  const repo = server.repo(PROJECT, { 'Plan.md': 'plan\n', 'Old.md': 'old\n' });
  await syncGitea();
  server.commit(PROJECT, 'Plan.md', 'plan, from the laptop\n', '2025-02-01T00:00:00Z');
  note('Plan.md', 'plan, from the phone\n');
  repo.files.delete('Old.md');

  const pulled = await GitSync.pull(VAULT, server.token('gitea-token'), server.url(PROJECT), 'main', 'gitea');
  assert.deepEqual(pulled.errors, []);
  const after = notes();
  assert.equal(after['Plan.md'], 'plan, from the phone\n');
  assert.deepEqual(Object.entries(after).filter(([path]) => path.startsWith('Plan (conflict')).map(([, text]) => text), ['plan, from the laptop\n']);
  assert.equal('Old.md' in after, false);
});

test('Gitea: a state saved by an older version, which names nothing, costs one download of each note, then none', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  await syncGitea();
  const saved = await state();
  delete saved.shas;
  delete saved.head;
  note('.noteriv/sync-state.json', JSON.stringify(saved));

  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [] });
  assert.equal(downloads(server).length, 2);
  assert.deepEqual(uploads(server), []);
  server.requests.length = 0;
  await syncGitea();
  assert.deepEqual(downloads(server), []);
});

// The commit the branch is at: while it is the one the last pull went
// through, the server has nothing new, and a sync with nothing to do is one
// request.

const BRANCH = 'GET /api/v1/repos/me/notes/branches/main';
const treeReads = (server) => server.requests.filter((request) => request.includes('/git/trees/'));

test('Gitea: a sync with nothing changed is one request, for the commit the branch is at', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'One.md': 'one\n', 'Ideas/Two.md': 'two\n' });
  await syncGitea();
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(server.requests, [BRANCH]);

  // A commit moves the branch: the tree is read again, and the note it changed downloaded.
  server.commit(PROJECT, 'Ideas/Two.md', 'two, changed\n', '2025-02-01T00:00:00Z');
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(treeReads(server).length, 1);
  assert.deepEqual(downloads(server).map((request) => request.split('?')[0]), ['GET /api/v1/repos/me/notes/contents/Ideas/Two.md']);
  assert.equal(notes()['Ideas/Two.md'], 'two, changed\n');
  server.requests.length = 0;
  await syncGitea();
  assert.deepEqual(server.requests, [BRANCH]);
});

test('Gitea: a note edited on the phone is sent with one read of the tree, and the commit it makes is read once', async () => {
  const { server, sync: syncGitea } = gitea();
  const repo = server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  await syncGitea();
  note('Two.md', 'two, edited here\n');
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 1, errors: [] });
  assert.deepEqual(server.requests.map((request) => request.split('?')[0]), [BRANCH, 'GET /api/v1/repos/me/notes/git/trees/main', 'PUT /api/v1/repos/me/notes/contents/Two.md']);
  assert.equal(repo.files.get('Two.md'), 'two, edited here\n');

  // The phone's own commit moved the branch: the tree is read once more, with nothing to download.
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [] });
  assert.equal(treeReads(server).length, 1);
  assert.deepEqual([...downloads(server), ...uploads(server)], []);
  server.requests.length = 0;
  await syncGitea();
  assert.deepEqual(server.requests, [BRANCH]);
});

test('Gitea: a note deleted on the phone comes back from the server, which did not change', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  await syncGitea();
  FS.deleteFile(vaultFileUri(VAULT, 'Two.md'));
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  assert.deepEqual(notes(), { 'One.md': 'one\n', 'Two.md': 'two\n' });
});

test('Gitea: a note deleted on both sides is forgotten, and the sync after is one request again', async () => {
  const { server, sync: syncGitea } = gitea();
  const repo = server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  await syncGitea();
  FS.deleteFile(vaultFileUri(VAULT, 'Two.md'));
  repo.files.delete('Two.md');
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(Object.keys((await state()).files), ['One.md']);
  server.requests.length = 0;
  await syncGitea();
  assert.deepEqual(server.requests, [BRANCH]);
});

test('Gitea: notes the phone lists nowhere, in a dot folder or with an upper-case extension, do not look deleted here', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'One.md': 'one\n', '.trash/Old.md': 'old\n', 'Plan.MD': 'plan\n' });
  await syncGitea();
  assert.deepEqual(notes(), { 'One.md': 'one\n', '.trash/Old.md': 'old\n', 'Plan.MD': 'plan\n' });
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(server.requests, [BRANCH]);

  // Deleted here all the same, it comes back.
  FS.deleteFile(vaultFileUri(VAULT, '.trash/Old.md'));
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(notes()['.trash/Old.md'], 'old\n');
});

test('Gitea: a note the server would not give is asked for again on the next sync, though nothing changed there', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  const fetchGitea = server.fetch;
  globalThis.fetch = (input, options) => (String(input).includes('/contents/Two.md')
    ? Promise.resolve(new Response(JSON.stringify({ message: 'internal server error' }), { status: 500 }))
    : fetchGitea(input, options));
  const failed = await syncGitea();
  assert.equal(failed.pulled, 1);
  assert.match(failed.errors[0], /^Pull Two\.md: /);
  assert.equal((await state()).head, undefined);

  globalThis.fetch = fetchGitea;
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  assert.deepEqual(notes(), { 'One.md': 'one\n', 'Two.md': 'two\n' });
});

test('Gitea: a server that does not say which commit the branch is at still syncs, reading the tree each time', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'One.md': 'one\n' });
  const fetchGitea = server.fetch;
  globalThis.fetch = (input, options) => (String(input).includes('/branches/')
    ? Promise.resolve(new Response(JSON.stringify({ message: 'not found' }), { status: 404 }))
    : fetchGitea(input, options));
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  server.commit(PROJECT, 'One.md', 'one, changed\n', '2025-02-01T00:00:00Z');
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(treeReads(server).length, 1);
  assert.equal(notes()['One.md'], 'one, changed\n');
});

test('Gitea: a note changed on the server after the pull is left for the next pull, not sent back as it was', async () => {
  // As when the laptop commits while the phone asks for dates, between pull and push.
  const { server, token, url, sync: syncGitea } = gitea();
  const repo = server.repo(PROJECT, { 'Plan.md': 'plan\n' });
  await syncGitea();
  server.commit(PROJECT, 'Plan.md', 'plan, from the laptop\n', '2025-02-01T00:00:00Z');
  server.requests.length = 0;
  assert.deepEqual(await GitSync.push(VAULT, token, url, 'main', 'gitea'), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(uploads(server), []);
  assert.equal(repo.files.get('Plan.md'), 'plan, from the laptop\n');
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(notes()['Plan.md'], 'plan, from the laptop\n');
});

// With deletions sent (Settings, Sync deletions), a note deleted on the
// phone is deleted on the server too, unless the server changed it since.

const SEND_DELETIONS = { sendDeletions: true };
/** Delete a note as the app does, with Sync deletions on. */
const deleteInApp = (path, remote) => trashEntry(VAULT, vaultFileUri(VAULT, path), { remote, branch: 'main' });
/** The vault's notes, without those in the trash. */
const kept = () => Object.fromEntries(Object.entries(notes()).filter(([path]) => !path.startsWith('.trash/')));

test('Gitea: with deletions sent, a note deleted on the phone is deleted on the server, and stays deleted', async () => {
  const { server, token, url } = gitea();
  const syncGitea = () => GitSync.sync(VAULT, token, url, 'main', 'gitea', undefined, SEND_DELETIONS);
  const repo = server.repo(PROJECT, { 'One.md': 'one\n', 'Ideas/Two.md': 'two\n' });
  await syncGitea();
  await deleteInApp('Ideas/Two.md', url);
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 1, errors: [] });
  assert.deepEqual(server.requests.map((request) => request.split('?')[0]), [BRANCH, 'GET /api/v1/repos/me/notes/git/trees/main', 'DELETE /api/v1/repos/me/notes/contents/Ideas/Two.md']);
  assert.deepEqual(Object.fromEntries(repo.files), { 'One.md': 'one\n' });
  assert.deepEqual(kept(), { 'One.md': 'one\n' });
  assert.deepEqual(Object.keys((await state()).files), ['One.md']);

  // The commit it made is read once, and then a sync is one request again.
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [] });
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(server.requests, [BRANCH]);
  assert.deepEqual(kept(), { 'One.md': 'one\n' });
});

test('Gitea: with deletions sent, notes the phone lists nowhere, in a dot folder or with an upper-case extension, are not deleted on the server', async () => {
  const { server, token, url } = gitea();
  const syncGitea = () => GitSync.sync(VAULT, token, url, 'main', 'gitea', undefined, SEND_DELETIONS);
  const repo = server.repo(PROJECT, { 'One.md': 'one\n', '.trash/Old.md': 'old\n', 'Plan.MD': 'plan\n' });
  await syncGitea();
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(server.requests, [BRANCH]);
  server.commit(PROJECT, 'One.md', 'one, from the laptop\n', '2025-02-01T00:00:00Z');
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  assert.deepEqual(Object.fromEntries(repo.files), { 'One.md': 'one, from the laptop\n', '.trash/Old.md': 'old\n', 'Plan.MD': 'plan\n' });
  assert.deepEqual(notes(), { 'One.md': 'one, from the laptop\n', '.trash/Old.md': 'old\n', 'Plan.MD': 'plan\n' });
});

test('Gitea: with deletions sent, a pull for a change elsewhere does not download the note deleted on the phone', async () => {
  const { server, token, url } = gitea();
  const syncGitea = () => GitSync.sync(VAULT, token, url, 'main', 'gitea', undefined, SEND_DELETIONS);
  const repo = server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  await syncGitea();
  await deleteInApp('Two.md', url);
  server.commit(PROJECT, 'One.md', 'one, from the laptop\n', '2025-02-01T00:00:00Z');
  server.requests.length = 0;
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 1, errors: [] });
  assert.deepEqual(downloads(server).map((request) => request.split('?')[0]), ['GET /api/v1/repos/me/notes/contents/One.md']);
  assert.deepEqual(Object.fromEntries(repo.files), { 'One.md': 'one, from the laptop\n' });
  assert.deepEqual(kept(), { 'One.md': 'one, from the laptop\n' });
});

test('Gitea: with deletions sent, a note deleted on the phone but changed on the server since comes back changed', async () => {
  const { server, token, url } = gitea();
  const syncGitea = () => GitSync.sync(VAULT, token, url, 'main', 'gitea', undefined, SEND_DELETIONS);
  const repo = server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  await syncGitea();
  await deleteInApp('Two.md', url);
  server.commit(PROJECT, 'Two.md', 'two, from the laptop\n', '2025-02-01T00:00:00Z');
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(notes()['Two.md'], 'two, from the laptop\n');
  assert.equal(repo.files.get('Two.md'), 'two, from the laptop\n');
});

test('Gitea: with deletions sent, a note changed on the server after the pull is not deleted, and comes back', async () => {
  const { server, token, url } = gitea();
  const repo = server.repo(PROJECT, { 'Plan.md': 'plan\n' });
  await GitSync.sync(VAULT, token, url, 'main', 'gitea', undefined, SEND_DELETIONS);
  await deleteInApp('Plan.md', url);
  server.commit(PROJECT, 'Plan.md', 'plan, from the laptop\n', '2025-02-01T00:00:00Z');
  assert.deepEqual(await GitSync.push(VAULT, token, url, 'main', 'gitea', undefined, SEND_DELETIONS), { pulled: 0, pushed: 0, errors: [] });
  assert.equal(repo.files.get('Plan.md'), 'plan, from the laptop\n');
  await GitSync.sync(VAULT, token, url, 'main', 'gitea', undefined, SEND_DELETIONS);
  assert.equal(notes()['Plan.md'], 'plan, from the laptop\n');
});

test('Gitea: with deletions sent, a state saved by an older version, which names nothing, still deletes the note on the server', async () => {
  const { server, token, url } = gitea();
  const syncGitea = () => GitSync.sync(VAULT, token, url, 'main', 'gitea', undefined, SEND_DELETIONS);
  const repo = server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  await syncGitea();
  const saved = await state();
  delete saved.shas;
  delete saved.head;
  note('.noteriv/sync-state.json', JSON.stringify(saved));
  await deleteInApp('Two.md', url);
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 1, errors: [] });
  assert.deepEqual(Object.fromEntries(repo.files), { 'One.md': 'one\n' });
  assert.deepEqual(kept(), { 'One.md': 'one\n' });
});

test('GitLab: with deletions sent, a note deleted on the phone is deleted on the server', async () => {
  const project = gitlab.project(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  const syncGitLab = () => GitSync.sync(VAULT, api, gitlab.url(PROJECT), 'main', 'gitlab', undefined, SEND_DELETIONS);
  await syncGitLab();
  // Edited here first: GitLab names nothing the phone uploads, so the deletion looks at the text the server has.
  note('Two.md', 'two, edited\n');
  await syncGitLab();
  await deleteInApp('Two.md', gitlab.url(PROJECT));
  assert.deepEqual(await syncGitLab(), { pulled: 0, pushed: 1, errors: [] });
  assert.deepEqual(Object.fromEntries(project.files), { 'One.md': 'one\n' });
  assert.deepEqual(kept(), { 'One.md': 'one\n' });
});

test('GitLab: a sync with nothing changed is one request, for the commit the branch is at', async () => {
  gitlab.project(PROJECT, { 'One.md': 'one\n' });
  await sync();
  gitlab.requests.length = 0;
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(gitlab.requests, ['GET /api/v4/projects/me%2Fnotes/repository/branches/main']);
  gitlab.commit(PROJECT, 'One.md', 'one, changed\n', '2025-02-01T00:00:00.000Z');
  assert.deepEqual(await sync(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(notes()['One.md'], 'one, changed\n');
});

test('Gitea: a note changed on the server while sync downloads it is downloaded again once it changes back', async () => {
  // The name kept for a note must be the name of the text the phone got,
  // not the one the tree listed a moment before: a server that went back to
  // the listed text would otherwise look unchanged, and the phone would keep
  // the other text for good. On a server that says which commit the branch
  // is at, both are asked for by that commit and cannot differ; this one
  // does not say.
  // Pulls alone: the push of a whole sync would look at the note again.
  const { server, token, url } = gitea();
  const pullGitea = () => GitSync.pull(VAULT, token, url, 'main', 'gitea');
  server.repo(PROJECT, { 'Plan.md': 'v1\n' });
  const fetchGitea = server.fetch;
  let changeOnce = true;
  globalThis.fetch = async (input, options) => {
    if (String(input).includes('/branches/')) return new Response('{"message":"not found"}', { status: 404 });
    if (changeOnce && String(input).includes('/contents/Plan.md')) {
      changeOnce = false;
      server.commit(PROJECT, 'Plan.md', 'v2\n', '2025-02-01T00:00:00Z');
    }
    return fetchGitea(input, options);
  };
  await pullGitea();
  assert.equal(notes()['Plan.md'], 'v2\n');

  server.commit(PROJECT, 'Plan.md', 'v1\n', '2025-03-01T00:00:00Z');
  await pullGitea();
  assert.equal(notes()['Plan.md'], 'v1\n');
});

test('Gitea: a pull takes the notes of one commit, and those of a commit made meanwhile with the next', async () => {
  const { server, token, url } = gitea();
  const pullGitea = () => GitSync.pull(VAULT, token, url, 'main', 'gitea');
  const repo = server.repo(PROJECT, { 'A.md': 'a\n', 'B.md': 'b\n', 'C.md': 'c\n' });
  const fetchGitea = server.fetch;
  let changeOnce = true;
  globalThis.fetch = async (input, options) => {
    if (changeOnce && String(input).includes('/contents/A.md')) {
      changeOnce = false;
      server.commit(PROJECT, 'B.md', 'b, changed\n', '2025-02-01T00:00:00Z');
      repo.files.delete('C.md');
    }
    return fetchGitea(input, options);
  };
  assert.deepEqual(await pullGitea(), { pulled: 3, pushed: 0, errors: [] });
  assert.deepEqual(notes(), { 'A.md': 'a\n', 'B.md': 'b\n', 'C.md': 'c\n' });
  assert.deepEqual(await pullGitea(), { pulled: 2, pushed: 0, errors: [] });
  assert.deepEqual(notes(), { 'A.md': 'a\n', 'B.md': 'b, changed\n' });
});

test('Gitea: no request takes an answer kept from before', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'One.md': 'one\n' });
  note('Mine.md', 'mine\n');
  const kept = keepAnswers(server.fetch);
  globalThis.fetch = kept.fetch;
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 1, errors: [] });
  server.commit(PROJECT, 'One.md', 'one, from the laptop\n', '2025-02-01T00:00:00Z');
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(notes()['One.md'], 'one, from the laptop\n');
  assert.equal(kept.given, 0);
});

test('GitLab: no request takes an answer kept from before', async () => {
  gitlab.project(PROJECT, { 'One.md': 'one\n' });
  const kept = keepAnswers(gitlab.fetch);
  globalThis.fetch = kept.fetch;
  assert.deepEqual(await sync(), { pulled: 1, pushed: 0, errors: [] });
  gitlab.commit(PROJECT, 'One.md', 'one, from the laptop\n', '2025-02-01T00:00:00Z');
  assert.deepEqual(await sync(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(notes()['One.md'], 'one, from the laptop\n');
  assert.equal(kept.given, 0);
});

test('GitLab: a file deleted while the list is read page by page does not make another note look deleted', async () => {
  const names = Array.from({ length: 150 }, (_, n) => `Note ${String(n).padStart(3, '0')}.md`);
  const project = gitlab.project(PROJECT, Object.fromEntries(names.map((name) => [name, `${name}\n`])));
  await sync();
  gitlab.commit(PROJECT, 'Note 149.md', 'changed\n', '2025-02-01T00:00:00Z');
  // The list gives 100 files a page. With one of page one gone, the first of page two moves up, and is on neither.
  globalThis.fetch = (input, options) => {
    if (String(input).includes('page=2')) project.files.delete('Note 000.md');
    return gitlab.fetch(input, options);
  };
  assert.deepEqual(await sync(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(Object.keys(notes()).length, 150);
  globalThis.fetch = gitlab.fetch;
  project.commits++;
  await sync();
  assert.equal(notes()['Note 000.md'], undefined);
  assert.equal(notes()['Note 100.md'], 'Note 100.md\n');
});

test('Gitea: notes past the first page of the tree all arrive, and none is taken for deleted', async () => {
  const { server, sync: syncGitea } = gitea();
  // Pages of 4 entries, folders counted: 2 folders and 10 notes take 3 pages.
  server.treePageSize(4);
  const files = Object.fromEntries(Array.from({ length: 10 }, (_, n) => [`${n < 5 ? 'Alpha' : 'Beta'}/Note ${n}.md`, `note ${n}\n`]));
  server.repo(PROJECT, files);
  assert.deepEqual(await syncGitea(), { pulled: 10, pushed: 0, errors: [] });
  assert.deepEqual(notes(), files);

  // A commit while the tree is read shifts nothing: the later pages are read
  // from the commit the first came from.
  server.commit(PROJECT, 'Beta/Note 9.md', 'note 9, changed\n', '2025-01-20T00:00:00Z');
  const fetchGitea = server.fetch;
  let pages = 0;
  server.requests.length = 0;
  globalThis.fetch = async (input, options) => {
    const answer = await fetchGitea(input, options);
    if (String(input).includes('/git/trees/') && ++pages === 1) server.commit(PROJECT, 'Alpha/0 First.md', 'first\n', '2025-02-01T00:00:00Z');
    return answer;
  };
  assert.deepEqual(await GitSync.pull(VAULT, server.token('gitea-token'), server.url(PROJECT), 'main', 'gitea'), { pulled: 1, pushed: 0, errors: [] });
  assert.deepEqual(notes(), { ...files, 'Beta/Note 9.md': 'note 9, changed\n' });
  const trees = server.requests.filter((request) => request.includes('/git/trees/'));
  assert.equal(trees.length, 3);
  assert.ok(trees.slice(1).every((request) => !request.includes('/git/trees/main')), trees.join('\n'));

  globalThis.fetch = fetchGitea;
  assert.equal((await syncGitea()).pulled, 1);
  assert.equal(notes()['Alpha/0 First.md'], 'first\n');
});

test('Gitea: a tree the server keeps cutting short is an error, and no note is taken for deleted', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  await syncGitea();
  server.commit(PROJECT, 'Two.md', 'two, changed\n', '2025-02-01T00:00:00Z');
  // Says there is more, and gives nothing more.
  const fetchGitea = server.fetch;
  globalThis.fetch = async (input, options) => {
    const answer = await fetchGitea(input, options);
    if (!String(input).includes('/git/trees/')) return answer;
    const tree = await answer.json();
    return new Response(JSON.stringify({ ...tree, tree: tree.page === 1 ? tree.tree : null, truncated: true }), { status: 200 });
  };
  const result = await syncGitea();
  assert.match(result.errors[0], /Pull failed: Failed to get repository tree: the server gave only part of the list of files/);
  assert.deepEqual(notes(), { 'One.md': 'one\n', 'Two.md': 'two\n' });
});

test('Gitea: a server that gives the first page of the tree whatever page is asked for is an error after the second request', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  await syncGitea();
  server.commit(PROJECT, 'Two.md', 'two, changed\n', '2025-02-01T00:00:00Z');
  server.treePageSize(1);
  const fetchGitea = server.fetch;
  globalThis.fetch = (input, options) => {
    const url = new URL(String(input));
    if (url.pathname.includes('/git/trees/')) url.searchParams.set('page', '1');
    return fetchGitea(url.href, options);
  };
  server.requests.length = 0;
  const result = await GitSync.pull(VAULT, server.token('gitea-token'), server.url(PROJECT), 'main', 'gitea');
  assert.match(result.errors[0], /the server gave only part of the list of files/);
  assert.equal(server.requests.filter((request) => request.includes('/git/trees/')).length, 2);
  assert.deepEqual(notes(), { 'One.md': 'one\n', 'Two.md': 'two\n' });
});

test('Gitea: a request that never gets an answer is given up, and the next sync goes on', async () => {
  REQUESTS.timeout = 30;
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  const fetchGitea = server.fetch;
  let hang = true;
  globalThis.fetch = (input, options) => {
    if (hang && String(input).includes('/contents/Two.md')) {
      hang = false;
      // A connection that stops answering: only the time limit ends it.
      return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    }
    return fetchGitea(input, options);
  };
  const first = await syncGitea();
  assert.equal(first.pulled, 1);
  assert.deepEqual(first.errors, ['Pull Two.md: The server did not answer in time.']);
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  assert.deepEqual(notes(), { 'One.md': 'one\n', 'Two.md': 'two\n' });
});

test('Gitea: an answer whose text stops coming halfway is given up too, and the next sync goes on', async () => {
  REQUESTS.timeout = 30;
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'One.md': 'one\n' });
  let stop = true;
  globalThis.fetch = (input, options) => {
    if (!stop || !String(input).includes('/git/trees/')) return server.fetch(input, options);
    stop = false;
    // Expo's fetch hands over the answer once its headers are in; the text comes after, and here never ends.
    return Promise.resolve(new Response(new ReadableStream({ start: (body) => body.enqueue(new TextEncoder().encode('{"tree":[')) }), { status: 200 }));
  };
  assert.deepEqual((await syncGitea()).errors[0], 'Pull failed: The server did not answer in time.');
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
});

/**
 * From the first request that `from(url, options)` picks out on, every
 * request fails as it does on a phone that lost its connection, and is
 * listed in `asked`.
 */
function connectionLost(fetchServer, from) {
  const lost = { down: false, asked: [] };
  globalThis.fetch = (input, options = {}) => {
    if (!lost.down && from(String(input), options)) lost.down = true;
    if (!lost.down) return fetchServer(input, options);
    lost.asked.push(`${options.method ?? 'GET'} ${decodeURIComponent(new URL(String(input)).pathname)}`);
    return Promise.reject(new TypeError('Network request failed'));
  };
  return lost;
}

/** A connection that stops answering: only the time limit ends it. */
const neverAnswer = (options) => new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted'))));

test('Gitea: a sync that loses the server stops there with one error, and the next one goes on', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'A.md': 'a\n', 'B.md': 'b\n', 'C.md': 'c\n', 'D.md': 'd\n', 'E.md': 'e\n' });
  note('Mine.md', 'only on the phone\n');
  const lost = connectionLost(server.fetch, (url) => url.includes('/contents/C.md'));
  const first = await syncGitea();
  assert.deepEqual(first, { pulled: 2, pushed: 0, errors: ['Pull failed: Could not reach the server: Network request failed'], unreachable: true });
  assert.equal(GitSync.describeResult(first), 'Sync failed: Could not reach the server: Network request failed. Pulled: 2, Pushed: 0');
  // Not the notes after it, nor their dates, nor the push.
  assert.deepEqual(lost.asked, ['GET /api/v1/repos/me/notes/contents/C.md']);

  // The notes it got have their dates asked for now.
  globalThis.fetch = server.fetch;
  assert.deepEqual(await syncGitea(), { pulled: 3, pushed: 1, errors: [], dated: 2 });
  assert.deepEqual(notes(), { 'A.md': 'a\n', 'B.md': 'b\n', 'C.md': 'c\n', 'D.md': 'd\n', 'E.md': 'e\n', 'Mine.md': 'only on the phone\n' });
});

test('Gitea: a server that cannot be reached at all is one error, not one for pull and one for push', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'A.md': 'a\n' });
  note('Mine.md', 'only on the phone\n');
  const lost = connectionLost(server.fetch, () => true);
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: ['Pull failed: Could not reach the server: Network request failed'], unreachable: true });
  assert.equal(lost.asked.length, 1);
});

test('Gitea: a push that loses the server stops at the first note it could not send', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'A.md': 'a\n' });
  await syncGitea();
  for (const name of ['B.md', 'C.md', 'D.md']) note(name, `${name}\n`);
  const lost = connectionLost(server.fetch, (url, options) => (options.method ?? 'GET') !== 'GET');
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: ['Push failed: Could not reach the server: Network request failed'], unreachable: true });
  assert.equal(lost.asked.length, 1);

  globalThis.fetch = server.fetch;
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 3, errors: [] });
});

/** Requests for these notes never get an answer. Returns the notes asked for, in order. */
function slowNotes(fetchServer, slow) {
  const asked = [];
  globalThis.fetch = (input, options) => {
    const name = String(input).match(/\/contents\/([^?]+)/)?.[1];
    if (name && (options.method ?? 'GET') === 'GET') asked.push(name);
    return slow.includes(name) ? neverAnswer(options) : fetchServer(input, options);
  };
  return asked;
}

test('Gitea: notes that get no answer in time do not keep the others from syncing while the server answers', async () => {
  REQUESTS.timeout = 30;
  const { server, sync: syncGitea } = gitea();
  const repo = server.repo(PROJECT, { 'A.md': 'a\n', 'B.md': 'b\n', 'C.md': 'c\n', 'D.md': 'd\n' });
  note('Mine.md', 'only on the phone\n');
  const asked = slowNotes(server.fetch, ['B.md', 'C.md']);
  const first = await syncGitea();
  assert.deepEqual(first, { pulled: 2, pushed: 1, errors: ['Pull B.md: The server did not answer in time.', 'Pull C.md: The server did not answer in time.'] });
  assert.deepEqual(asked, ['A.md', 'B.md', 'C.md', 'D.md']);
  assert.equal(repo.files.get('Mine.md'), 'only on the phone\n');

  // On a better connection they come too.
  globalThis.fetch = server.fetch;
  assert.equal((await syncGitea()).pulled, 2);
  assert.deepEqual(notes(), { 'A.md': 'a\n', 'B.md': 'b\n', 'C.md': 'c\n', 'D.md': 'd\n', 'Mine.md': 'only on the phone\n' });
});

test('Gitea: a server that stops answering stops the sync at the first note', async () => {
  REQUESTS.timeout = 30;
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'A.md': 'a\n', 'B.md': 'b\n', 'C.md': 'c\n', 'D.md': 'd\n' });
  note('Mine.md', 'only on the phone\n');
  let stopped = false;
  const asked = [];
  globalThis.fetch = (input, options) => {
    if (String(input).includes('/contents/B.md')) stopped = true;
    if (!stopped) return server.fetch(input, options);
    asked.push(new URL(String(input)).pathname);
    return neverAnswer(options);
  };
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: ['Pull failed: The server did not answer in time.'], unreachable: true });
  // The note, and the small question whether the server is still there.
  assert.deepEqual(asked, ['/api/v1/repos/me/notes/contents/B.md', '/api/v1/repos/me/notes']);
});

test('Gitea: a pull that gets nowhere ends after five notes, and what was written on the phone still goes up', async () => {
  REQUESTS.timeout = 20;
  const { server, sync: syncGitea } = gitea();
  const slow = Array.from({ length: 9 }, (_, n) => `Long ${n}.md`.replace(' ', '%20'));
  const repo = server.repo(PROJECT, Object.fromEntries(slow.map((name) => [decodeURIComponent(name), 'long'])));
  note('Mine.md', 'only on the phone\n');
  const asked = slowNotes(server.fetch, slow);
  const result = await syncGitea();
  assert.equal(asked.length, 5);
  assert.equal(result.errors.at(-1), 'Pull failed: The server did not answer in time.');
  assert.equal(result.unreachable, undefined);
  assert.equal(repo.files.get('Mine.md'), 'only on the phone\n');
});

test('Gitea: a server that says it got too many requests is not asked about the other notes', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, { 'Old.md': 'old\n' });
  await syncGitea();
  for (let n = 0; n < 20; n++) note(`N${n}.md`, `n${n}\n`);
  let refused = 0;
  const tooMany = (from) => (input, options = {}) => {
    if (!from(String(input), options)) return server.fetch(input, options);
    refused++;
    return Promise.resolve(new Response('{"message":"Too many requests"}', { status: 429 }));
  };
  globalThis.fetch = tooMany((url, options) => options.method === 'POST');
  const error = 'The server says it got too many requests (429). The next sync tries again.';
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [`Push failed: ${error}`], unreachable: true });
  assert.equal(refused, 1);

  // Said to the pull, there is no push either.
  refused = 0;
  globalThis.fetch = tooMany(() => true);
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [`Pull failed: ${error}`], unreachable: true });
  assert.equal(refused, 1);
  assert.deepEqual(await GitSync.checkRemote(server.url(PROJECT), 'gitea-token', 'gitea'), { ok: false, problem: error });

  globalThis.fetch = server.fetch;
  assert.equal((await syncGitea()).pushed, 20);
});

test('GitLab: a sync with nothing changed downloads no note; one the phone uploaded is read once more, as GitLab does not name it', async () => {
  const project = gitlab.project(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  const reads = () => gitlab.requests.filter((request) => request.startsWith('GET ') && request.includes('/raw'));
  await sync();
  gitlab.requests.length = 0;
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(reads(), []);

  note('Two.md', 'two, edited here\n');
  gitlab.requests.length = 0;
  assert.deepEqual(await sync(), { pulled: 0, pushed: 1, errors: [] });
  assert.deepEqual(reads(), []);
  assert.equal(project.files.get('Two.md'), 'two, edited here\n');

  gitlab.requests.length = 0;
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(reads().map((request) => request.split('?')[0]), ['GET /api/v4/projects/me%2Fnotes/repository/files/Two.md/raw']);
  gitlab.requests.length = 0;
  await sync();
  assert.deepEqual(reads(), []);
});

test('GitLab: a note the phone uploaded and the server then put back as it was comes back to the phone', async () => {
  // GitLab does not name what the phone uploads, so the name of the text
  // before it must not be kept: the text put back would look unchanged.
  const project = gitlab.project(PROJECT, { 'Plan.md': 'v1\n' });
  await sync();
  note('Plan.md', 'v2\n');
  assert.equal((await sync()).pushed, 1);
  gitlab.commit(PROJECT, 'Plan.md', 'v1\n', '2025-03-01T00:00:00Z');
  assert.equal(project.files.get('Plan.md'), 'v1\n');
  await sync();
  assert.equal(notes()['Plan.md'], 'v1\n');
});

test('Gitea: a sync tells how far it has got, note by note and stage by stage', async () => {
  const { server, token, url } = gitea();
  server.repo(PROJECT, { 'One.md': 'one\n', 'Two.md': 'two\n' });
  note('Mine.md', 'mine\n');
  const seen = [];
  const result = await GitSync.sync(VAULT, token, url, 'main', 'gitea', (progress) => seen.push(`${progress.stage} ${progress.done}/${progress.total}`));
  assert.deepEqual(result, { pulled: 2, pushed: 1, errors: [] });
  assert.deepEqual(seen, [
    'pull 0/2', 'pull 1/2', 'pull 2/2',
    // The two notes pull wrote get the dates of their commits.
    'dates 0/2', 'dates 2/2',
    // Only the note made here has anything to send.
    'push 0/1', 'push 1/1',
  ]);
});

// The times of notes a pull writes, from Gitea's commits (lib/commit-times.ts).

const modifiedOf = (path) => FS.readFileEntry(vaultFileUri(VAULT, path)).modifiedAt;
const accessedOf = (path) => FS.accessTimeOf(decodeURI(vaultFileUri(VAULT, path)).replace(/^file:\/\//, ''));

test('Gitea: notes a pull writes get the date of their last commit as modified and of their first as made', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, {});
  server.commit(PROJECT, 'Old.md', 'old\n', '2025-01-10T08:00:00+02:00');
  server.commit(PROJECT, 'Ideas/Edited.md', 'draft\n', '2025-02-01T09:00:00Z');
  server.commit(PROJECT, 'Ideas/Edited.md', 'final\n', '2025-03-05T10:30:00Z');
  // More commits than three pages of 50 hold: the first is on the fourth.
  for (let day = 1; day <= 160; day++) {
    server.commit(PROJECT, 'Daily.md', `day ${day}\n`, new Date(Date.UTC(2024, 0, day)).toISOString());
  }

  assert.deepEqual(await syncGitea(), { pulled: 3, pushed: 0, errors: [] });
  assert.equal(modifiedOf('Old.md'), Date.parse('2025-01-10T06:00:00Z'));
  assert.equal(accessedOf('Old.md'), Date.parse('2025-01-10T06:00:00Z'));
  assert.equal(modifiedOf('Ideas/Edited.md'), Date.parse('2025-03-05T10:30:00Z'));
  assert.equal(accessedOf('Ideas/Edited.md'), Date.parse('2025-02-01T09:00:00Z'));
  assert.equal(modifiedOf('Daily.md'), Date.UTC(2024, 0, 160));
  assert.equal(accessedOf('Daily.md'), Date.UTC(2024, 0, 1));

  // A note changed elsewhere gets the date of the change; the others keep theirs.
  server.commit(PROJECT, 'Old.md', 'old, changed\n', '2025-06-01T00:00:00Z');
  const edited = [modifiedOf('Ideas/Edited.md'), accessedOf('Ideas/Edited.md')];
  assert.deepEqual(await syncGitea(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(modifiedOf('Old.md'), Date.parse('2025-06-01T00:00:00Z'));
  assert.equal(accessedOf('Old.md'), Date.parse('2025-01-10T06:00:00Z'));
  assert.deepEqual([modifiedOf('Ideas/Edited.md'), accessedOf('Ideas/Edited.md')], edited);
});

test('Gitea: on a phone that cannot set file times, as an iPhone, notes keep the time they were written', async () => {
  device.hasModule = false;
  try {
    const { server, sync: syncGitea } = gitea();
    server.repo(PROJECT, {});
    server.commit(PROJECT, 'Old.md', 'old\n', '2025-01-10T08:00:00Z');
    await syncGitea();
    assert.ok(modifiedOf('Old.md') > Date.parse('2025-01-10T08:00:00Z'));
  } finally {
    device.hasModule = true;
  }
});

test('Gitea: notes synced before the app dated them get their dates on the next sync, once', async () => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, {});
  server.commit(PROJECT, 'Downloaded.md', 'from elsewhere\n', '2025-01-10T08:00:00Z');
  device.hasModule = false;
  try {
    await syncGitea();
  } finally {
    device.hasModule = true;
  }
  assert.ok(modifiedOf('Downloaded.md') > Date.parse('2025-01-10T08:00:00Z'));

  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [], dated: 1 });
  assert.equal(modifiedOf('Downloaded.md'), Date.parse('2025-01-10T08:00:00Z'));
  assert.equal(accessedOf('Downloaded.md'), Date.parse('2025-01-10T08:00:00Z'));
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [] });
});

test('GitLab: notes a pull writes get the date of their last commit as modified and of their first as made', async () => {
  gitlab.project(PROJECT, {});
  gitlab.commit(PROJECT, 'Old.md', 'old\n', '2025-01-10T08:00:00.000+02:00');
  gitlab.commit(PROJECT, 'Ideas/Edited.md', 'draft\n', '2025-02-01T09:00:00.000Z');
  gitlab.commit(PROJECT, 'Ideas/Edited.md', 'final\n', '2025-03-05T10:30:00.000Z');
  // More commits than two pages of 100 hold: the first is on the third.
  for (let day = 1; day <= 250; day++) {
    gitlab.commit(PROJECT, 'Daily.md', `day ${day}\n`, new Date(Date.UTC(2024, 0, day)).toISOString());
  }

  assert.deepEqual(await sync(), { pulled: 3, pushed: 0, errors: [] });
  assert.equal(modifiedOf('Old.md'), Date.parse('2025-01-10T06:00:00Z'));
  assert.equal(accessedOf('Old.md'), Date.parse('2025-01-10T06:00:00Z'));
  assert.equal(modifiedOf('Ideas/Edited.md'), Date.parse('2025-03-05T10:30:00Z'));
  assert.equal(accessedOf('Ideas/Edited.md'), Date.parse('2025-02-01T09:00:00Z'));
  assert.equal(modifiedOf('Daily.md'), Date.UTC(2024, 0, 250));
  assert.equal(accessedOf('Daily.md'), Date.UTC(2024, 0, 1));
  const pages = gitlab.requests.filter((request) => request.includes('/repository/commits') && request.includes('path=Daily.md'));
  assert.equal(pages.length, 3);
  assert.equal(gitlab.requests.filter((request) => request.includes('/repository/commits') && request.includes('path=Old.md')).length, 1);
});

test('GitLab: notes synced before the app dated them get their dates on the next sync, once', async () => {
  gitlab.project(PROJECT, {});
  gitlab.commit(PROJECT, 'Downloaded.md', 'from elsewhere\n', '2025-01-10T08:00:00.000Z');
  device.hasModule = false;
  try {
    await sync();
  } finally {
    device.hasModule = true;
  }
  assert.ok(modifiedOf('Downloaded.md') > Date.parse('2025-01-10T08:00:00Z'));

  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [], dated: 1 });
  assert.equal(modifiedOf('Downloaded.md'), Date.parse('2025-01-10T08:00:00Z'));
  assert.equal(accessedOf('Downloaded.md'), Date.parse('2025-01-10T08:00:00Z'));
  const asked = gitlab.requests.length;
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
  assert.equal(gitlab.requests.filter((request, i) => i >= asked && request.includes('/repository/commits')).length, 0);
});

/** Let real time pass for the code under test, which waits by Date.now() before it asks again. */
const later = (t, ms) => {
  const now = Date.now() + ms;
  t.mock.method(Date, 'now', () => now);
};

test('Gitea: a note whose oldest commits do not come waits with all its dates, and gets them on a sync after a while', async (t) => {
  const { server, sync: syncGitea } = gitea();
  server.repo(PROJECT, {});
  server.commit(PROJECT, 'Once.md', 'once\n', '2025-05-05T05:05:00Z');
  for (let day = 1; day <= 160; day++) {
    server.commit(PROJECT, 'Daily.md', `day ${day}\n`, new Date(Date.UTC(2024, 0, day)).toISOString());
  }
  // The newest page comes; the one with the oldest commits fails.
  server.failCommits((url) => url.searchParams.get('page') === '4');
  const before = Date.parse('2025-12-31T00:00:00Z');
  assert.deepEqual(await syncGitea(), { pulled: 2, pushed: 0, errors: [] });
  assert.equal(modifiedOf('Once.md'), Date.parse('2025-05-05T05:05:00Z'));
  assert.ok(modifiedOf('Daily.md') > before);
  assert.ok(accessedOf('Daily.md') > before);

  // Not asked again straight away, even once the server works.
  server.failCommits(() => false);
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [] });
  assert.ok(modifiedOf('Daily.md') > before);

  later(t, 16 * 60_000);
  assert.deepEqual(await syncGitea(), { pulled: 0, pushed: 0, errors: [], dated: 1 });
  assert.equal(modifiedOf('Daily.md'), Date.UTC(2024, 0, 160));
  assert.equal(accessedOf('Daily.md'), Date.UTC(2024, 0, 1));
});

test('GitLab: a note whose later page of commits does not come waits with all its dates, and gets them on a sync after a while', async (t) => {
  gitlab.project(PROJECT, {});
  gitlab.commit(PROJECT, 'Once.md', 'once\n', '2025-05-05T05:05:00.000Z');
  for (let day = 1; day <= 250; day++) {
    gitlab.commit(PROJECT, 'Daily.md', `day ${day}\n`, new Date(Date.UTC(2024, 0, day)).toISOString());
  }
  gitlab.failCommits((url) => url.searchParams.get('page') === '3');
  const before = Date.parse('2025-12-31T00:00:00Z');
  assert.deepEqual(await sync(), { pulled: 2, pushed: 0, errors: [] });
  assert.equal(modifiedOf('Once.md'), Date.parse('2025-05-05T05:05:00Z'));
  assert.ok(modifiedOf('Daily.md') > before);
  assert.ok(accessedOf('Daily.md') > before);

  gitlab.failCommits(() => false);
  later(t, 16 * 60_000);
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [], dated: 1 });
  assert.equal(modifiedOf('Daily.md'), Date.UTC(2024, 0, 250));
  assert.equal(accessedOf('Daily.md'), Date.UTC(2024, 0, 1));
});

test('GitLab: a file the server keeps failing for is asked about less and less often', async (t) => {
  gitlab.project(PROJECT, {});
  gitlab.commit(PROJECT, 'Note.md', 'text\n', '2025-01-01T00:00:00.000Z');
  gitlab.failCommits(() => true);
  const asks = () => gitlab.requests.filter((request) => request.includes('/repository/commits')).length;
  await sync();
  assert.equal(asks(), 1);
  // 15 minutes, then 30: a sync at 20 minutes after the second try asks nothing.
  later(t, 16 * 60_000);
  await sync();
  assert.equal(asks(), 2);
  t.mock.restoreAll();
  later(t, 16 * 60_000 + 20 * 60_000);
  await sync();
  assert.equal(asks(), 2);
  t.mock.restoreAll();
  later(t, 16 * 60_000 + 31 * 60_000);
  await sync();
  assert.equal(asks(), 3);
});
