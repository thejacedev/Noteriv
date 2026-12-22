// Sync with GitHub (lib/github-sync.ts) against a GitHub in memory: the
// times the files it downloads get from their commits.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { DATING } from '@/lib/commit-times';
import * as GitHub from '@/lib/github-sync';
import { dateFolder, forgetCreatedDates, loadCreatedDates } from '@/lib/created-dates';
import { vaultFileUri } from '@/lib/sync-state';

import { fakeGitHub } from './fake-github.mjs';
import { clock } from './fakes/clock.mjs';
import * as FS from './fakes/file-system.mjs';
import { device } from './fakes/file-times-native.mjs';

const VAULT = 'file:///data/vaults/My%20Notes/';
const REPO = 'me/notes';
const uri = (path) => vaultFileUri(VAULT, path);
const devicePath = (path) => `/data/vaults/My Notes/${path}`;
const modified = (path) => FS.readFileEntry(uri(path)).modifiedAt;
const accessed = (path) => FS.accessTimeOf(devicePath(path));
const at = (iso) => Date.parse(iso);

let github;
let token;
let realFetch;

beforeEach(() => {
  FS.reset();
  forgetCreatedDates();
  device.hasModule = true;
  github = fakeGitHub();
  token = github.addToken('ghp_test');
  realFetch = globalThis.fetch;
  globalThis.fetch = github.fetch;
});

const DATING_DEFAULTS = { ...DATING };

afterEach(() => {
  globalThis.fetch = realFetch;
  github.releaseHung();
  Object.assign(DATING, DATING_DEFAULTS);
});

const clone = () => GitHub.freshClone(VAULT, token, github.remote(REPO), 'main');
const pull = () => GitHub.pull(VAULT, token, github.remote(REPO), 'main');
const sync = () => GitHub.sync(VAULT, token, github.remote(REPO), 'main');

test('a fresh clone gives each file the date of its last commit as modified and of its first as made', async () => {
  github.commit(REPO, 'Old.md', 'old', '2025-01-10T08:00:00Z');
  github.commit(REPO, 'Ideas/Edited.md', 'draft', '2025-02-01T09:00:00Z');
  github.commit(REPO, 'Ideas/Edited.md', 'final', '2025-03-05T10:30:00Z');
  github.commit(REPO, 'Ideas/picture.png', 'png', '2025-02-15T12:00:00Z');

  const result = await clone();
  assert.deepEqual(result.errors, []);
  assert.equal(result.pulled, 3);
  assert.equal(await FS.readFile(uri('Ideas/Edited.md')), 'final');
  assert.equal(modified('Old.md'), at('2025-01-10T08:00:00Z'));
  assert.equal(accessed('Old.md'), at('2025-01-10T08:00:00Z'));
  assert.equal(modified('Ideas/Edited.md'), at('2025-03-05T10:30:00Z'));
  assert.equal(accessed('Ideas/Edited.md'), at('2025-02-01T09:00:00Z'));
  assert.equal(modified('Ideas/picture.png'), at('2025-02-15T12:00:00Z'));
  // One request for the dates of all three files.
  assert.equal(github.graphqlRequests, 1);

  // The Created orders take the first commit.
  const dates = await loadCreatedDates(VAULT);
  await dateFolder(dates, `${VAULT}Ideas/`, FS.readDir(`${VAULT}Ideas/`, true));
  assert.equal(dates.get(uri('Ideas/Edited.md')), at('2025-02-01T09:00:00Z'));
});

test('a file with more commits than one page takes its first date from the last page', async () => {
  for (let day = 1; day <= 250; day++) {
    github.commit(REPO, 'Daily.md', `day ${day}`, new Date(Date.UTC(2024, 0, day)).toISOString());
  }
  github.commit(REPO, 'Once.md', 'once', '2025-05-05T05:05:00Z');
  await clone();
  assert.equal(modified('Daily.md'), Date.UTC(2024, 0, 250));
  assert.equal(accessed('Daily.md'), Date.UTC(2024, 0, 1));
  assert.equal(accessed('Once.md'), at('2025-05-05T05:05:00Z'));
  // Pages of 100: the second and third ask only about the file that has more.
  assert.equal(github.graphqlRequests, 3);
});

test('a pull gives a note changed elsewhere the date of that change, and a new note its first commit', async () => {
  github.commit(REPO, 'Shared.md', 'one', '2025-01-01T00:00:00Z');
  await clone();
  github.commit(REPO, 'Shared.md', 'two', '2025-06-01T00:00:00Z');
  github.commit(REPO, 'New.md', 'new', '2025-06-02T00:00:00Z');
  github.commit(REPO, 'New.md', 'newer', '2025-06-03T00:00:00Z');

  const result = await pull();
  assert.deepEqual(result.errors, []);
  assert.equal(await FS.readFile(uri('Shared.md')), 'two');
  assert.equal(modified('Shared.md'), at('2025-06-01T00:00:00Z'));
  assert.equal(accessed('Shared.md'), at('2025-01-01T00:00:00Z'));
  assert.equal(modified('New.md'), at('2025-06-03T00:00:00Z'));
  assert.equal(accessed('New.md'), at('2025-06-02T00:00:00Z'));
});

test('a pull leaves the times of notes it does not write, and asks GitHub nothing for them', async () => {
  github.commit(REPO, 'Untouched.md', 'same', '2025-01-01T00:00:00Z');
  await clone();
  const times = [modified('Untouched.md'), accessed('Untouched.md')];
  const requests = github.graphqlRequests;
  clock.advance(60_000);
  await pull();
  assert.deepEqual([modified('Untouched.md'), accessed('Untouched.md')], times);
  assert.equal(github.graphqlRequests, requests);
});

test('a note made on this phone keeps the time it was made when a pull brings a change to it', async () => {
  FS.writeFile(uri('Made here.md'), 'mine');
  const made = accessed('Made here.md');
  // Pushed a minute later, then changed on another device.
  github.commit(REPO, 'Made here.md', 'mine', new Date(made + 60_000).toISOString());
  await pull();
  github.commit(REPO, 'Made here.md', 'changed elsewhere', new Date(made + 120_000).toISOString());
  clock.advance(180_000);
  await pull();
  assert.equal(await FS.readFile(uri('Made here.md')), 'changed elsewhere');
  assert.equal(modified('Made here.md'), made + 120_000);
  assert.equal(accessed('Made here.md'), made);
});

/** Let real time pass for the code under test, which waits by Date.now() before it asks again. */
const later = (t, ms) => {
  const now = Date.now() + ms;
  t.mock.method(Date, 'now', () => now);
};

test('when GitHub does not give the dates, the files are still cloned, and get their dates on a sync after a while', async (t) => {
  github.commit(REPO, 'Note.md', 'text', '2025-01-01T00:00:00Z');
  github.breakGraphql();
  const before = clock.now;
  const result = await clone();
  assert.deepEqual(result.errors, []);
  assert.equal(await FS.readFile(uri('Note.md')), 'text');
  assert.ok(modified('Note.md') > before);

  // GitHub is back, but it is not asked again straight away; and a push keeps the list.
  github.graphqlFate(() => 'answer');
  const requests = github.graphqlRequests;
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(await pull(), { pulled: 0, pushed: 0, errors: [] });
  assert.equal(github.graphqlRequests, requests);
  assert.ok(modified('Note.md') > before);

  later(t, 16 * 60_000);
  assert.deepEqual(await pull(), { pulled: 0, pushed: 0, errors: [], dated: 1 });
  assert.equal(modified('Note.md'), at('2025-01-01T00:00:00Z'));
  assert.equal(accessed('Note.md'), at('2025-01-01T00:00:00Z'));
});

test('one request for dates that fails does not keep the other files from theirs', async (t) => {
  for (let n = 1; n <= 60; n++) github.commit(REPO, `Note ${String(n).padStart(2, '0')}.md`, `${n}`, `2025-01-${String((n % 28) + 1).padStart(2, '0')}T00:00:00Z`);
  // Three requests of 20 files; the first fails.
  github.graphqlFate((n) => (n === 1 ? 'fail' : 'answer'));
  await clone();
  assert.equal(github.graphqlRequests, 3);
  assert.ok(modified('Note 01.md') > at('2025-12-31T00:00:00Z'));
  assert.equal(modified('Note 21.md'), at('2025-01-22T00:00:00Z'));
  assert.equal(modified('Note 60.md'), at('2025-01-05T00:00:00Z'));

  later(t, 16 * 60_000);
  const result = await pull();
  assert.equal(result.dated, 20);
  assert.equal(modified('Note 01.md'), at('2025-01-02T00:00:00Z'));
  assert.equal(github.graphqlRequests, 4);
});

test('when GitHub is down, a sync stops asking for dates after two batches with no answer', async () => {
  for (let n = 1; n <= 100; n++) github.commit(REPO, `Note ${String(n).padStart(3, '0')}.md`, `${n}`, '2025-01-01T00:00:00Z');
  github.breakGraphql();
  const result = await clone();
  assert.deepEqual(result.errors, []);
  assert.equal(github.graphqlRequests, 2);
});

test('a file whose later page of commits does not come waits with all its dates, rather than take a wrong first one', async (t) => {
  for (let day = 1; day <= 250; day++) {
    github.commit(REPO, 'Daily.md', `day ${day}`, new Date(Date.UTC(2024, 0, day)).toISOString());
  }
  github.commit(REPO, 'Once.md', 'once', '2025-05-05T05:05:00Z');
  // The first page comes; the second, only about Daily.md, fails.
  github.graphqlFate((n) => (n === 2 ? 'fail' : 'answer'));
  const before = clock.now;
  await clone();
  assert.equal(modified('Once.md'), at('2025-05-05T05:05:00Z'));
  assert.ok(modified('Daily.md') > before);
  assert.ok(accessed('Daily.md') > before);

  later(t, 16 * 60_000);
  assert.equal((await pull()).dated, 1);
  assert.equal(modified('Daily.md'), Date.UTC(2024, 0, 250));
  assert.equal(accessed('Daily.md'), Date.UTC(2024, 0, 1));
});

test('a sync closed while it waited for dates leaves its files on the list, and the next one dates them', async () => {
  github.commit(REPO, 'Old.md', 'old', '2025-01-01T00:00:00Z');
  await clone();
  github.commit(REPO, 'New.md', 'new', '2025-06-01T00:00:00Z');
  const asked = github.graphqlRequests;
  github.graphqlFate((n) => (n === asked + 1 ? 'hang' : 'answer'));
  // This pull waits for an answer that does not come: the app is closed meanwhile.
  const closed = pull();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(github.graphqlRequests, asked + 1);
  assert.equal(await FS.readFile(uri('New.md')), 'new');
  assert.ok(modified('New.md') > at('2025-12-31T00:00:00Z'));

  assert.deepEqual(await pull(), { pulled: 0, pushed: 0, errors: [], dated: 1 });
  assert.equal(modified('New.md'), at('2025-06-01T00:00:00Z'));
  github.releaseHung();
  await closed;
});

test('a request for dates that never gets an answer is given up, and the sync ends', async () => {
  DATING.requestTimeout = 30;
  github.commit(REPO, 'Old.md', 'old', '2025-01-01T00:00:00Z');
  await clone();
  github.commit(REPO, 'New.md', 'new', '2025-06-01T00:00:00Z');
  const asked = github.graphqlRequests;
  github.graphqlFate((n) => (n === asked + 1 ? 'hang' : 'answer'));
  assert.deepEqual(await pull(), { pulled: 1, pushed: 0, errors: [] });
  assert.ok(modified('New.md') > at('2025-12-31T00:00:00Z'));
  // It waits for a later sync, like any file the server did not answer for.
  const state = JSON.parse(await FS.readFile(uri('.noteriv/sync-state.json')));
  assert.deepEqual(Object.keys(state.waiting), ['New.md']);
  assert.ok(state.waiting['New.md'].next > Date.now());
});

test('files get their dates a batch at a time, so what a cut-off sync already did stays done', async () => {
  for (let n = 1; n <= 40; n++) github.commit(REPO, `Note ${String(n).padStart(2, '0')}.md`, `${n}`, '2025-01-01T00:00:00Z');
  github.graphqlFate((n) => (n === 2 ? 'hang' : 'answer'));
  // The second batch of 20 never gets its answer: the app is closed then.
  const closed = clone();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(github.graphqlRequests, 2);
  assert.equal(modified('Note 01.md'), at('2025-01-01T00:00:00Z'));
  const state = JSON.parse(await FS.readFile(uri('.noteriv/sync-state.json')));
  assert.equal(Object.keys(state.waiting).length, 20);
  assert.ok(!('Note 01.md' in state.waiting));
  github.releaseHung();
  await closed;
});

test('a sync asks about a limited number of files, and the next syncs go on with the rest', async () => {
  DATING.filesPerSync = 2;
  DATING.filesPerBatch = 2;
  for (let n = 1; n <= 5; n++) github.commit(REPO, `Note ${n}.md`, `${n}`, '2025-01-01T00:00:00Z');
  await clone();
  const dated = () => [1, 2, 3, 4, 5].filter((n) => modified(`Note ${n}.md`) === at('2025-01-01T00:00:00Z')).length;
  assert.equal(dated(), 2);
  assert.equal((await pull()).dated, 2);
  assert.equal(dated(), 4);
  assert.equal((await pull()).dated, 1);
  assert.equal(dated(), 5);
  const requests = github.graphqlRequests;
  await pull();
  assert.equal(github.graphqlRequests, requests);
});

test('a note a cut-off pull wrote before it could note that gets its dates on the next pull', async () => {
  github.commit(REPO, 'Old.md', 'old', '2025-01-01T00:00:00Z');
  await clone();
  github.commit(REPO, 'New.md', 'new', '2025-06-01T00:00:00Z');
  // A pull wrote it and was closed before it saved what it had done.
  FS.writeFile(uri('New.md'), 'new');

  assert.deepEqual(await pull(), { pulled: 0, pushed: 0, errors: [], dated: 1 });
  assert.equal(modified('New.md'), at('2025-06-01T00:00:00Z'));
  assert.equal(accessed('New.md'), at('2025-06-01T00:00:00Z'));
});

test('a note edited while sync asks for its dates keeps the time of the edit, and gets its first date', async () => {
  github.commit(REPO, 'Note.md', 'one', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Note.md', 'two', '2025-02-01T00:00:00Z');
  github.whileAnswering(() => FS.writeFile(uri('Note.md'), 'two, and typed on the phone'));
  await clone();
  github.whileAnswering(() => {});
  assert.equal(await FS.readFile(uri('Note.md')), 'two, and typed on the phone');
  assert.ok(modified('Note.md') > at('2025-12-31T00:00:00Z'));
  assert.equal(accessed('Note.md'), at('2025-01-01T00:00:00Z'));
});

test('a wrong clock on one commit in the middle does not move the dates', async () => {
  github.commit(REPO, 'Note.md', 'one', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Note.md', 'two', '1970-01-02T00:00:00Z');
  github.commit(REPO, 'Note.md', 'three', '2036-01-01T00:00:00Z');
  github.commit(REPO, 'Note.md', 'four', '2025-03-01T00:00:00Z');
  await clone();
  assert.equal(modified('Note.md'), at('2025-03-01T00:00:00Z'));
  assert.equal(accessed('Note.md'), at('2025-01-01T00:00:00Z'));
});

test('on a phone that cannot set file times, as an iPhone, GitHub is not asked for dates', async () => {
  device.hasModule = false;
  github.commit(REPO, 'Note.md', 'text', '2025-01-01T00:00:00Z');
  const before = clock.now;
  await clone();
  assert.equal(github.graphqlRequests, 0);
  assert.ok(modified('Note.md') > before);
});

test('notes synced before the app dated them get their dates on the next pull, once, and only earlier ones', async () => {
  github.commit(REPO, 'Downloaded.md', 'from elsewhere', '2025-01-10T08:00:00Z');
  FS.writeFile(uri('Made here.md'), 'mine');
  const made = modified('Made here.md');
  github.commit(REPO, 'Made here.md', 'mine', new Date(made + 5_000).toISOString());
  // The first sync, by a version of the app that did not date notes.
  device.hasModule = false;
  await pull();
  device.hasModule = true;
  const downloaded = modified('Downloaded.md');
  assert.ok(downloaded > at('2025-01-10T08:00:00Z'));

  clock.advance(60_000);
  const result = await pull();
  assert.deepEqual(result, { pulled: 0, pushed: 0, errors: [], dated: 1 });
  assert.equal(modified('Downloaded.md'), at('2025-01-10T08:00:00Z'));
  assert.equal(accessed('Downloaded.md'), at('2025-01-10T08:00:00Z'));
  // Uploaded a few seconds after it was written: its own times are earlier and stay.
  assert.equal(modified('Made here.md'), made);
  assert.equal(accessed('Made here.md'), made);

  const requests = github.graphqlRequests;
  await pull();
  assert.equal(github.graphqlRequests, requests);
});

test('a note with changes of its own on the first sync that dates notes gets the date of its first commit, and keeps the time of the change', async () => {
  github.commit(REPO, 'Mine.md', 'from elsewhere', '2025-01-10T08:00:00Z');
  device.hasModule = false;
  await pull();
  device.hasModule = true;
  // The Created order has seen it, with the time it was downloaded.
  const dates = await loadCreatedDates(VAULT);
  await dateFolder(dates, VAULT, FS.readDir(VAULT, true));
  assert.ok(dates.get(uri('Mine.md')) > at('2025-12-31T00:00:00Z'));
  clock.advance(60_000);
  FS.writeFile(uri('Mine.md'), 'from elsewhere, edited here');
  const edited = modified('Mine.md');

  assert.deepEqual(await pull(), { pulled: 0, pushed: 0, errors: [], dated: 1 });
  assert.equal(modified('Mine.md'), edited);
  assert.equal(accessed('Mine.md'), at('2025-01-10T08:00:00Z'));
  // Only the access time changed, and the Created order has it at once.
  assert.equal(dates.get(uri('Mine.md')), at('2025-01-10T08:00:00Z'));
});
