// Sync with GitHub (lib/github-sync.ts) against a GitHub in memory: the
// times the files it downloads get from their commits, and what it leaves
// alone.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { DATING } from '@/lib/commit-times';
import { forgetDeletedNotes, trashEntry } from '@/lib/deleted-notes';
import * as GitHub from '@/lib/github-sync';
import { REQUESTS } from '@/lib/in-time';
import { dateFolder, forgetCreatedDates, loadCreatedDates } from '@/lib/created-dates';
import { vaultFileUri } from '@/lib/sync-state';

import { fakeGitHub } from './fake-github.mjs';
import { clock } from './fakes/clock.mjs';
import * as FS from './fakes/file-system.mjs';
import { device } from './fakes/file-times-native.mjs';
import { keepAnswers } from './fakes/http-cache.mjs';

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
  forgetDeletedNotes();
  device.hasModule = true;
  github = fakeGitHub();
  token = github.addToken('ghp_test');
  realFetch = globalThis.fetch;
  globalThis.fetch = github.fetch;
});

const DATING_DEFAULTS = { ...DATING };
const REQUESTS_DEFAULTS = { ...REQUESTS };

afterEach(() => {
  globalThis.fetch = realFetch;
  github.releaseHung();
  Object.assign(DATING, DATING_DEFAULTS);
  Object.assign(REQUESTS, REQUESTS_DEFAULTS);
});

const clone = () => GitHub.freshClone(VAULT, token, github.remote(REPO), 'main');
const pull = () => GitHub.pull(VAULT, token, github.remote(REPO), 'main');
const sync = () => GitHub.sync(VAULT, token, github.remote(REPO), 'main');
/** Delete a note as the app does, with Sync deletions on. */
const deleteInApp = (path) => trashEntry(VAULT, uri(path), { remote: github.remote(REPO), branch: 'main' });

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
  REQUESTS.timeout = 30;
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

// What sync leaves alone: a note unchanged on both sides is not downloaded.

const reads = () => github.requests.filter((request) => request.startsWith('GET ') && request.includes('/contents/'));
const writes = () => github.requests.filter((request) => request.startsWith('PUT '));

test('a sync with nothing changed downloads no note, and an edit moves only that note', async () => {
  github.commit(REPO, 'One.md', 'one', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Two.md', 'two', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Ideas/Three.md', 'three', '2025-01-01T00:00:00Z');
  assert.deepEqual(await sync(), { pulled: 3, pushed: 0, errors: [] });
  assert.equal(reads().length, 3);

  github.requests.length = 0;
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(reads(), []);

  // Changed on GitHub: only that note is downloaded.
  github.commit(REPO, 'Two.md', 'two, changed', '2025-02-01T00:00:00Z');
  github.requests.length = 0;
  assert.deepEqual(await sync(), { pulled: 1, pushed: 0, errors: [] });
  assert.deepEqual(reads().map((request) => request.split('?')[0]), ['GET /repos/me/notes/contents/Two.md']);
  assert.equal(await FS.readFile(uri('Two.md')), 'two, changed');

  // Changed on the phone: uploaded over the text GitHub has, with nothing downloaded.
  FS.writeFile(uri('Ideas/Three.md'), 'three, edited here');
  github.requests.length = 0;
  assert.deepEqual(await sync(), { pulled: 0, pushed: 1, errors: [] });
  assert.deepEqual(reads(), []);
  assert.equal(github.file(REPO, 'Ideas/Three.md'), 'three, edited here');

  github.requests.length = 0;
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual([...reads(), ...writes()], []);
});

test('a sync with nothing changed is one request, for the commit the branch is at', async () => {
  github.commit(REPO, 'One.md', 'one', '2025-01-01T00:00:00Z');
  await sync();
  github.requests.length = 0;
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(github.requests, ['GET /repos/me/notes/git/ref/heads/main']);
  github.commit(REPO, 'One.md', 'one, changed', '2025-02-01T00:00:00Z');
  assert.deepEqual(await sync(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(await FS.readFile(uri('One.md')), 'one, changed');
});

test('a note deleted on the phone and on GitHub is forgotten, and the sync after is one request again', async () => {
  github.commit(REPO, 'One.md', 'one', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Two.md', 'two', '2025-01-01T00:00:00Z');
  await sync();
  FS.deleteFile(uri('Two.md'));
  github.remove(REPO, 'Two.md');
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
  github.requests.length = 0;
  await sync();
  assert.deepEqual(github.requests, ['GET /repos/me/notes/git/ref/heads/main']);
});

test('notes the phone lists nowhere, in a dot folder or with an upper-case extension, do not look deleted here', async () => {
  github.commit(REPO, 'One.md', 'one', '2025-01-01T00:00:00Z');
  github.commit(REPO, '.trash/Old.md', 'old', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Plan.MD', 'plan', '2025-01-01T00:00:00Z');
  assert.deepEqual(await sync(), { pulled: 3, pushed: 0, errors: [] });
  github.requests.length = 0;
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(github.requests, ['GET /repos/me/notes/git/ref/heads/main']);

  // Deleted here all the same, it comes back.
  FS.deleteFile(uri('.trash/Old.md'));
  assert.deepEqual(await sync(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(await FS.readFile(uri('.trash/Old.md')), 'old');
});

test('with deletions sent, a note deleted on the phone is deleted on GitHub, unless GitHub changed it since', async () => {
  const sendDeletions = () => GitHub.sync(VAULT, token, github.remote(REPO), 'main', undefined, { sendDeletions: true });
  github.commit(REPO, 'One.md', 'one', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Two.md', 'two', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Three.md', 'three', '2025-01-01T00:00:00Z');
  await sendDeletions();
  await deleteInApp('Two.md');
  await deleteInApp('Three.md');
  github.commit(REPO, 'Three.md', 'three, from the laptop', '2025-02-01T00:00:00Z');
  github.requests.length = 0;
  assert.deepEqual(await sendDeletions(), { pulled: 1, pushed: 1, errors: [] });
  assert.deepEqual(github.requests.filter((request) => request.startsWith('DELETE ')), ['DELETE /repos/me/notes/contents/Two.md']);
  assert.equal(github.file(REPO, 'Two.md'), undefined);
  assert.equal(await FS.readFile(uri('Two.md')), null);
  assert.equal(await FS.readFile(uri('Three.md')), 'three, from the laptop');

  // Without them, a note deleted on the phone comes back.
  await deleteInApp('One.md');
  await sync();
  assert.equal(await FS.readFile(uri('One.md')), 'one');
  assert.equal(github.file(REPO, 'One.md'), 'one');
});

test('with deletions sent, notes the phone lists nowhere, in a dot folder or with an upper-case extension, are not deleted on GitHub', async () => {
  const sendDeletions = () => GitHub.sync(VAULT, token, github.remote(REPO), 'main', undefined, { sendDeletions: true });
  github.commit(REPO, 'One.md', 'one', '2025-01-01T00:00:00Z');
  github.commit(REPO, '.trash/Old.md', 'old', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Plan.MD', 'plan', '2025-01-01T00:00:00Z');
  await sendDeletions();
  github.requests.length = 0;
  assert.deepEqual(await sendDeletions(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(github.requests, ['GET /repos/me/notes/git/ref/heads/main']);
  github.commit(REPO, 'One.md', 'one, from the laptop', '2025-02-01T00:00:00Z');
  assert.deepEqual(await sendDeletions(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(github.file(REPO, '.trash/Old.md'), 'old');
  assert.equal(github.file(REPO, 'Plan.MD'), 'plan');
  assert.equal(await FS.readFile(uri('.trash/Old.md')), 'old');
});

test('with deletions sent, a pull for a change elsewhere does not download the note deleted on the phone', async () => {
  const sendDeletions = () => GitHub.sync(VAULT, token, github.remote(REPO), 'main', undefined, { sendDeletions: true });
  github.commit(REPO, 'One.md', 'one', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Two.md', 'two', '2025-01-01T00:00:00Z');
  await sendDeletions();
  await deleteInApp('Two.md');
  github.commit(REPO, 'One.md', 'one, from the laptop', '2025-02-01T00:00:00Z');
  github.requests.length = 0;
  assert.deepEqual(await sendDeletions(), { pulled: 1, pushed: 1, errors: [] });
  assert.deepEqual(reads().map((request) => request.split('?')[0]), ['GET /repos/me/notes/contents/One.md']);
  assert.equal(github.file(REPO, 'Two.md'), undefined);
});

test('with deletions sent, a note changed on GitHub after the pull is not deleted, and comes back', async () => {
  github.commit(REPO, 'Plan.md', 'plan', '2025-01-01T00:00:00Z');
  await sync();
  await deleteInApp('Plan.md');
  github.commit(REPO, 'Plan.md', 'plan, from the laptop', '2025-02-01T00:00:00Z');
  assert.deepEqual(await GitHub.push(VAULT, token, github.remote(REPO), 'main', undefined, { sendDeletions: true }), { pulled: 0, pushed: 0, errors: [] });
  assert.equal(github.file(REPO, 'Plan.md'), 'plan, from the laptop');
  await GitHub.sync(VAULT, token, github.remote(REPO), 'main', undefined, { sendDeletions: true });
  assert.equal(await FS.readFile(uri('Plan.md')), 'plan, from the laptop');
});

test('a note changed on GitHub after the pull is left for the next pull, not sent back as it was', async () => {
  github.commit(REPO, 'Plan.md', 'plan', '2025-01-01T00:00:00Z');
  await sync();
  github.commit(REPO, 'Plan.md', 'plan, from the laptop', '2025-02-01T00:00:00Z');
  github.requests.length = 0;
  assert.deepEqual(await GitHub.push(VAULT, token, github.remote(REPO), 'main'), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual(writes(), []);
  assert.equal(github.file(REPO, 'Plan.md'), 'plan, from the laptop');
  await sync();
  assert.equal(await FS.readFile(uri('Plan.md')), 'plan, from the laptop');
});

test('a sync after a fresh clone downloads no note', async () => {
  github.commit(REPO, 'One.md', 'one', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Ideas/Two.md', 'two', '2025-01-01T00:00:00Z');
  await clone();
  github.requests.length = 0;
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
  assert.deepEqual([...reads(), ...writes()], []);
});

test('a sync with GitHub tells how far it has got, stage by stage', async () => {
  github.commit(REPO, 'One.md', 'one', '2025-01-01T00:00:00Z');
  // A name no other test uses: push still trusts SHAs it remembers from other syncs.
  FS.writeFile(uri('Progress.md'), 'from the phone');
  const seen = [];
  await GitHub.sync(VAULT, token, github.remote(REPO), 'main', (progress) => seen.push(`${progress.stage} ${progress.done}/${progress.total}`));
  assert.deepEqual(seen, ['pull 0/1', 'pull 1/1', 'dates 0/1', 'dates 1/1', 'push 0/1', 'push 1/1']);
  seen.length = 0;
  await GitHub.freshClone(VAULT, token, github.remote(REPO), 'main', (progress) => seen.push(`${progress.stage} ${progress.done}/${progress.total}`));
  assert.deepEqual(seen, ['pull 0/2', 'pull 1/2', 'pull 2/2', 'dates 0/2', 'dates 2/2']);
});

test('a note changed on GitHub and on the phone still keeps both', async () => {
  github.commit(REPO, 'Plan.md', 'plan', '2025-01-01T00:00:00Z');
  await sync();
  github.commit(REPO, 'Plan.md', 'plan, from the laptop', '2025-02-01T00:00:00Z');
  FS.writeFile(uri('Plan.md'), 'plan, from the phone');
  await pull();
  const copies = Object.keys(FS.snapshot(VAULT)).filter((path) => path.startsWith('Plan (conflict'));
  assert.equal(copies.length, 1);
  assert.equal(await FS.readFile(uri('Plan.md')), 'plan, from the phone');
  assert.equal(await FS.readFile(uri(copies[0])), 'plan, from the laptop');
});

test('a tree GitHub gives cut short is an error, and no note is taken for deleted', async () => {
  github.commit(REPO, 'One.md', 'one', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Two.md', 'two', '2025-01-01T00:00:00Z');
  await sync();
  github.commit(REPO, 'Two.md', 'two, changed', '2025-02-01T00:00:00Z');
  github.truncateTrees();
  const result = await sync();
  assert.match(result.errors[0], /Pull failed: Failed to get tree: GitHub gave only part of the list of files/);
  assert.equal(await FS.readFile(uri('One.md')), 'one');
  assert.equal(await FS.readFile(uri('Two.md')), 'two');
});

test('a note made again on the phone after it was deleted on GitHub is uploaded', async () => {
  github.commit(REPO, 'Today.md', 'as it was', '2025-01-01T00:00:00Z');
  await sync();
  github.remove(REPO, 'Today.md');
  await sync();
  assert.equal(await FS.readFile(uri('Today.md')), null);
  FS.writeFile(uri('Today.md'), 'made again');
  assert.deepEqual(await sync(), { pulled: 0, pushed: 1, errors: [] });
  assert.equal(github.file(REPO, 'Today.md'), 'made again');
});

test('an answer whose text stops coming halfway is given up as well, and the next sync goes on', async () => {
  REQUESTS.timeout = 30;
  github.commit(REPO, 'One.md', 'one', '2025-01-01T00:00:00Z');
  let stop = true;
  globalThis.fetch = (input, options) => {
    if (!stop || !String(input).includes('/git/trees/')) return github.fetch(input, options);
    stop = false;
    // Expo's fetch hands over the answer once its headers are in; the text comes after, and here never ends.
    return Promise.resolve(new Response(new ReadableStream({ start: (body) => body.enqueue(new TextEncoder().encode('{"tree":[')) }), { status: 200 }));
  };
  assert.equal((await sync()).errors[0], 'Pull failed: The server did not answer in time.');
  assert.deepEqual(await sync(), { pulled: 1, pushed: 0, errors: [] });
});

// A phone that loses its connection in the middle of a sync.

/** From the first request that `from(url, options)` picks out on, every request fails as without a connection, and is counted. */
function connectionLost(from) {
  const lost = { down: false, asked: 0 };
  globalThis.fetch = (input, options = {}) => {
    if (!lost.down && from(String(input), options)) lost.down = true;
    if (!lost.down) return github.fetch(input, options);
    lost.asked++;
    return Promise.reject(new TypeError('Network request failed'));
  };
  return lost;
}

test('a sync that loses GitHub stops there with one error, and the next one goes on', async () => {
  for (const name of ['A', 'B', 'C', 'D']) github.commit(REPO, `${name}.md`, name, '2025-01-01T00:00:00Z');
  FS.writeFile(uri('Written offline.md'), 'on the phone');
  const lost = connectionLost((url) => url.includes('/contents/C.md'));
  assert.deepEqual(await sync(), { pulled: 2, pushed: 0, errors: ['Pull failed: Could not reach the server: Network request failed'], unreachable: true });
  assert.equal(lost.asked, 1);

  // The notes it got have their dates asked for now.
  globalThis.fetch = github.fetch;
  assert.deepEqual(await sync(), { pulled: 2, pushed: 1, errors: [], dated: 2 });
  assert.equal(github.file(REPO, 'Written offline.md'), 'on the phone');
});

test('a push that loses GitHub stops at the first note it could not send', async () => {
  github.commit(REPO, 'A.md', 'a', '2025-01-01T00:00:00Z');
  await sync();
  FS.writeFile(uri('A.md'), 'a, edited here');
  for (const name of ['Lost one', 'Lost two']) FS.writeFile(uri(`${name}.md`), name);
  const lost = connectionLost((url, options) => options.method === 'PUT');
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: ['Push failed: Could not reach the server: Network request failed'], unreachable: true });
  assert.equal(lost.asked, 1);
});

test('a fresh clone that loses GitHub stops there with one error', async () => {
  for (const name of ['A', 'B', 'C', 'D']) github.commit(REPO, `${name}.md`, name, '2025-01-01T00:00:00Z');
  const lost = connectionLost((url) => url.includes('/contents/B.md'));
  assert.deepEqual(await clone(), { pulled: 1, pushed: 0, errors: ['Fresh clone failed: Could not reach the server: Network request failed'], unreachable: true });
  assert.equal(lost.asked, 1);
});

test('a fresh clone keeps the pictures of the vault, and gets those it lacks whole', async () => {
  const picture = Uint8Array.from({ length: 300 }, (_, n) => n % 256);
  FS.writeBytes(uri('Only here.png'), picture);
  FS.writeBytes(uri('Img/Both.png'), picture);
  github.commit(REPO, 'Note.md', 'note', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Img/Both.png', 'another picture', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Img/50% ünï.png', Buffer.from(picture), '2025-01-01T00:00:00Z');
  const large = Buffer.alloc(1_500_000, 7);
  github.commit(REPO, 'Large.pdf', large, '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Film.mp4', 'film', '2025-01-01T00:00:00Z');
  github.claimSize('Film.mp4', 90_000_000);
  FS.writeFile(uri('Not there.md'), 'made on the phone');

  assert.deepEqual(await clone(), { pulled: 3, pushed: 0, errors: ['Clone Film.mp4: The file is too large to download here.'] });
  assert.deepEqual(FS.bytesOf(uri('Only here.png')), picture);
  assert.deepEqual(FS.bytesOf(uri('Img/Both.png')), picture);
  assert.deepEqual(FS.bytesOf(uri('Img/50% ünï.png')), picture);
  assert.deepEqual(Buffer.from(FS.bytesOf(uri('Large.pdf'))), large);
  assert.equal(FS.fileExists(uri('Film.mp4')), false);
  // A file that is not a note does not keep the notes from being cleared.
  assert.equal(FS.fileExists(uri('Not there.md')), false);
});

test('a fresh clone takes the notes of GitHub and moves the others to the trash', async () => {
  github.commit(REPO, 'Plan.md', 'plan', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Gone.md', 'gone', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Caf\u00e9.md', 'coffee', '2025-01-01T00:00:00Z');
  await sync();
  github.remove(REPO, 'Gone.md');
  FS.writeFile(uri('Plan.md'), 'plan, with a change that is to go');
  FS.writeFile(uri('Ideas/Mine.md'), 'only on the phone');
  assert.deepEqual(await clone(), { pulled: 2, pushed: 0, errors: [] });
  const vault = FS.snapshot(VAULT);
  const trash = Object.keys(vault).filter((path) => path.startsWith('.trash/'));
  assert.deepEqual(trash.map((path) => vault[path]).sort(), ['gone', 'only on the phone']);
  assert.deepEqual(Object.keys(vault).filter((path) => !path.startsWith('.')).sort(), ['Caf\u00e9.md', 'Plan.md']);
  assert.equal(vault['Plan.md'], 'plan');
  const state = JSON.parse(vault['.noteriv/sync-state.json']);
  assert.deepEqual(Object.keys(state.files).sort(), ['Caf\u00e9.md', 'Plan.md']);
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
});

test('a fresh clone that loses GitHub leaves every note it did not get, and the next sync goes on as before', async () => {
  for (const name of ['A', 'B', 'C']) github.commit(REPO, `${name}.md`, name, '2025-01-01T00:00:00Z');
  await sync();
  FS.writeFile(uri('C.md'), 'C, edited on the phone');
  FS.writeFile(uri('Mine.md'), 'only on the phone');
  connectionLost((url) => url.includes('/contents/B.md'));
  assert.equal((await clone()).unreachable, true);
  const { 'A.md': a, 'B.md': b, 'C.md': c, 'Mine.md': mine } = FS.snapshot(VAULT);
  assert.deepEqual([a, b, c, mine], ['A', 'B', 'C, edited on the phone', 'only on the phone']);

  globalThis.fetch = github.fetch;
  assert.deepEqual((await sync()).errors, []);
  assert.equal(github.file(REPO, 'C.md'), 'C, edited on the phone');
  assert.equal(github.file(REPO, 'Mine.md'), 'only on the phone');
  assert.deepEqual(Object.keys(FS.snapshot(VAULT)).filter((path) => path.includes('conflict')), []);
});

test('a note over 1 MB comes from GitHub whole, not empty', async () => {
  const large = 'long ü\n'.repeat(200_000);
  github.commit(REPO, 'Large.md', 'short', '2025-01-01T00:00:00Z');
  await sync();
  github.commit(REPO, 'Large.md', large, '2025-02-01T00:00:00Z');
  assert.deepEqual((await sync()).errors, []);
  assert.equal(await FS.readFile(uri('Large.md')), large);
  assert.equal(github.file(REPO, 'Large.md'), large);
});

test('GitHub: a note that gets no answer in time does not keep the others from syncing', async () => {
  REQUESTS.timeout = 30;
  for (const name of ['A', 'B', 'C', 'D']) github.commit(REPO, `${name}.md`, name, '2025-01-01T00:00:00Z');
  FS.writeFile(uri('Mine.md'), 'on the phone');
  globalThis.fetch = (input, options) => (/\/contents\/[AB]\.md/.test(String(input)) ? new Promise(() => {}) : github.fetch(input, options));
  const result = await sync();
  assert.deepEqual(result.errors, ['Pull A.md: The server did not answer in time.', 'Pull B.md: The server did not answer in time.']);
  assert.deepEqual([result.pulled, result.pushed, result.unreachable], [2, 1, undefined]);
  assert.equal(github.file(REPO, 'Mine.md'), 'on the phone');
});

test('GitHub: an allowance that is used up stops a sync at once, a plain refusal does not', async () => {
  github.commit(REPO, 'Old.md', 'old', '2025-01-01T00:00:00Z');
  await sync();
  for (let n = 0; n < 5; n++) FS.writeFile(uri(`N${n}.md`), `n${n}`);
  const refuse = async (headers) => {
    let refused = 0;
    globalThis.fetch = (input, options = {}) => {
      if (options.method !== 'PUT') return github.fetch(input, options);
      refused++;
      return Promise.resolve(new Response('{"message":"refused"}', { status: 403, headers }));
    };
    await sync();
    return refused;
  };
  assert.equal(await refuse({ 'Retry-After': '60' }), 1);
  assert.equal(await refuse({ 'X-RateLimit-Remaining': '0' }), 1);
  assert.equal(await refuse({ 'X-RateLimit-Remaining': '4000' }), 5);
});

test('no request takes an answer the phone kept from before', async () => {
  github.commit(REPO, 'Plan.md', 'plan', '2025-01-01T00:00:00Z');
  const kept = keepAnswers(github.fetch);
  globalThis.fetch = kept.fetch;
  await sync();
  FS.writeFile(uri('New.md'), 'made on the phone');
  assert.deepEqual(await sync(), { pulled: 0, pushed: 1, errors: [] });
  // Told of the tree of a minute ago, the phone took its new note for one deleted on GitHub.
  assert.deepEqual(await sync(), { pulled: 0, pushed: 0, errors: [] });
  assert.equal(await FS.readFile(uri('New.md')), 'made on the phone');
  github.commit(REPO, 'Plan.md', 'plan, from the laptop', '2025-02-01T00:00:00Z');
  assert.deepEqual(await sync(), { pulled: 1, pushed: 0, errors: [] });
  assert.equal(await FS.readFile(uri('Plan.md')), 'plan, from the laptop');
  assert.equal(kept.given, 0);
});

test('a pull takes the notes of one commit, and those of a commit made meanwhile with the next', async () => {
  github.commit(REPO, 'A.md', 'a', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'B.md', 'b', '2025-01-01T00:00:00Z');
  let changeOnce = true;
  globalThis.fetch = (input, options) => {
    if (changeOnce && String(input).includes('/contents/A.md')) {
      changeOnce = false;
      github.commit(REPO, 'B.md', 'b, changed', '2025-02-01T00:00:00Z');
    }
    return github.fetch(input, options);
  };
  await pull();
  assert.equal(await FS.readFile(uri('B.md')), 'b');
  await pull();
  assert.equal(await FS.readFile(uri('B.md')), 'b, changed');
});

test('a fresh clone on a phone with no room says which files it could not save, and the next sync brings the notes', async () => {
  github.commit(REPO, 'One.md', 'one', '2025-01-01T00:00:00Z');
  github.commit(REPO, 'Two.md', 'two', '2025-01-01T00:00:00Z');
  FS.fillPhone();
  const result = await clone();
  assert.deepEqual([result.pulled, result.errors], [0, ['One.md', 'Two.md'].map((path) => `Clone ${path}: It could not be saved on the phone, which may have no room left.`)]);
  FS.fillPhone(false);
  assert.deepEqual(await sync(), { pulled: 2, pushed: 0, errors: [] });
  assert.equal(github.file(REPO, 'One.md'), 'one');
});
