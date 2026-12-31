// What a Git sync must never do, with GitHub, Gitea and GitLab alike: write
// over a text nobody has kept, on the server or on the phone. Here the
// server fails in the middle, the phone has no room left, and both sides
// change a note at the same time.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { forgetCreatedDates, loadCreatedDates } from '@/lib/created-dates';
import { vaultFileUri } from '@/lib/sync-state';
import { writeWhole } from '@/lib/write-whole';

import { asksForList, gitServer, isAbout, KINDS } from './git-server.mjs';
import * as FS from './fakes/file-system.mjs';
import { device } from './fakes/file-times-native.mjs';

const VAULT = 'file:///data/vaults/My%20Notes/';
const uri = (path) => vaultFileUri(VAULT, path);
const write = (path, text) => FS.writeFile(uri(path), text);
/** The vault's notes, without the app's own files. */
const notes = () => Object.fromEntries(Object.entries(FS.snapshot(VAULT)).filter(([path]) => !path.startsWith('.noteriv/')));
const copies = () => Object.keys(notes()).filter((path) => path.includes('(conflict ')).sort();
const today = () => new Date().toISOString().slice(0, 10);

let realFetch;

beforeEach(() => {
  FS.reset();
  forgetCreatedDates();
  device.hasModule = true;
  realFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A server with these notes, all of them on the phone too. */
async function synced(kind, files) {
  const server = gitServer(kind, VAULT, files);
  globalThis.fetch = server.fetch;
  assert.deepEqual((await server.sync()).errors, []);
  return server;
}

/** The first request that `picks` picks out is answered with an error. */
function failOnce(server, picks) {
  let failed = false;
  globalThis.fetch = (input, options) => {
    if (failed || !picks(String(input))) return server.fetch(input, options);
    failed = true;
    return Promise.resolve(new Response('{}', { status: 500 }));
  };
}

for (const kind of KINDS) {
  for (const [what, picks] of [['the list of files', asksForList], ['the note', (url) => isAbout(url, 'Plan.md')]]) {
    test(`${kind}: a pull that fails on ${what} does not let the push write over the change made elsewhere`, async () => {
      const server = await synced(kind, { 'Plan.md': 'plan' });
      write('Plan.md', 'plan, from the phone');
      server.write('Plan.md', 'plan, from the desktop');
      failOnce(server, picks);
      const failed = await server.sync();
      assert.equal(failed.errors.length, 1);
      assert.equal(failed.pushed, 0);
      assert.equal(server.read('Plan.md'), 'plan, from the desktop');
      assert.equal(notes()['Plan.md'], 'plan, from the phone');

      // The next sync gets both, and keeps both.
      assert.deepEqual((await server.sync()).errors, []);
      assert.equal(server.read('Plan.md'), 'plan, from the phone');
      assert.equal(server.read(`Plan (conflict ${today()}).md`), 'plan, from the desktop');
      assert.equal(notes()[`Plan (conflict ${today()}).md`], 'plan, from the desktop');
    });
  }

  test(`${kind}: a change made elsewhere between the pull and the push is not written over`, async () => {
    const server = await synced(kind, { 'Plan.md': 'plan' });
    write('Plan.md', 'plan, from the phone');
    await server.pull();
    server.write('Plan.md', 'plan, from the desktop');
    assert.deepEqual(await server.push(), { pulled: 0, pushed: 0, errors: [] });
    assert.equal(server.read('Plan.md'), 'plan, from the desktop');
    await server.sync();
    assert.equal(server.read('Plan.md'), 'plan, from the phone');
    assert.equal(server.read(`Plan (conflict ${today()}).md`), 'plan, from the desktop');
  });

  test(`${kind}: a note made on both sides under one name keeps both texts`, async () => {
    const server = await synced(kind, { 'Old.md': 'old' });
    await server.pull();
    write('New.md', 'new, from the phone');
    server.write('New.md', 'new, from the desktop');
    await server.push();
    assert.equal(server.read('New.md'), 'new, from the desktop');
    await server.sync();
    assert.deepEqual([server.read('New.md'), server.read(copies()[0])], ['new, from the phone', 'new, from the desktop']);
  });

  test(`${kind}: every conflict of a day keeps its own copy, and one text is kept once`, async () => {
    const server = await synced(kind, { 'Plan.md': 'plan' });
    for (const n of [1, 2, 3]) {
      write('Plan.md', `phone ${n}`);
      server.write('Plan.md', `desktop ${n}`);
      await server.sync();
    }
    assert.deepEqual(copies(), [`Plan (conflict ${today()} 2).md`, `Plan (conflict ${today()} 3).md`, `Plan (conflict ${today()}).md`]);
    assert.deepEqual([server.read(copies()[2]), server.read(copies()[0]), server.read(copies()[1])], ['desktop 1', 'desktop 2', 'desktop 3']);
    write('Plan.md', 'phone 4');
    server.write('Plan.md', 'desktop 2');
    await server.sync();
    assert.equal(copies().length, 3);
    assert.equal(server.read('Plan.md'), 'phone 4');
  });

  test(`${kind}: a phone with no room left leaves the notes on the server as they are`, async () => {
    const server = await synced(kind, { 'Plan.md': 'plan', 'Other.md': 'other' });
    server.write('Plan.md', 'plan, and more from the desktop');
    server.write('New.md', 'new from the desktop');
    FS.fillPhone();
    for (let n = 0; n < 2; n++) {
      const result = await server.sync();
      assert.deepEqual([result.pulled, result.pushed], [0, 0]);
      assert.deepEqual(result.errors.sort(), ['New.md', 'Plan.md'].map((path) => `Pull ${path}: It could not be saved on the phone, which may have no room left.`));
    }
    assert.deepEqual([server.read('Plan.md'), server.read('New.md')], ['plan, and more from the desktop', 'new from the desktop']);
    // What the phone had is still whole, and nothing half written is left.
    assert.deepEqual(notes(), { 'Plan.md': 'plan', 'Other.md': 'other' });

    FS.fillPhone(false);
    assert.deepEqual(await server.sync(), { pulled: 2, pushed: 0, errors: [] });
    assert.deepEqual(notes(), { 'Plan.md': 'plan, and more from the desktop', 'New.md': 'new from the desktop', 'Other.md': 'other' });
  });

  test(`${kind}: a conflict the phone has no room to keep waits, and neither side is written over`, async () => {
    const server = await synced(kind, { 'Plan.md': 'plan' });
    write('Plan.md', 'plan, from the phone');
    server.write('Plan.md', 'plan, from the desktop');
    FS.fillPhone();
    await server.sync();
    assert.equal(server.read('Plan.md'), 'plan, from the desktop');
    assert.deepEqual(notes(), { 'Plan.md': 'plan, from the phone' });
    FS.fillPhone(false);
    await server.sync();
    assert.equal(server.read('Plan.md'), 'plan, from the phone');
    assert.equal(server.read(copies()[0]), 'plan, from the desktop');
  });

  test(`${kind}: a note saved on the phone while its new version downloads is not written over`, async () => {
    const server = await synced(kind, { 'Plan.md': 'plan' });
    server.write('Plan.md', 'plan, from the desktop');
    globalThis.fetch = async (input, options = {}) => {
      const answer = await server.fetch(input, options);
      if (isAbout(input, 'Plan.md') && (options.method ?? 'GET') === 'GET') write('Plan.md', 'plan, typed meanwhile');
      return answer;
    };
    await server.pull();
    assert.equal(notes()['Plan.md'], 'plan, typed meanwhile');
    assert.equal(notes()[copies()[0]], 'plan, from the desktop');
  });

  test(`${kind}: a note whose name is too long for the phone stays on the server`, async () => {
    const long = `${'ä'.repeat(130)}.md`;
    const server = await synced(kind, { 'Plan.md': 'plan' });
    server.write(long, 'text');
    for (let n = 0; n < 2; n++) assert.deepEqual((await server.sync()).errors, [`Pull ${long}: It could not be saved on the phone, which may have no room left.`]);
    assert.equal(server.read(long), 'text');
  });

  test(`${kind}: a folder on the phone with the name of a note on the server is left alone`, async () => {
    const server = await synced(kind, { 'Plan.md': 'plan' });
    write('Trips.md/Rome.md', 'rome');
    server.write('Trips.md', 'trips');
    const [error] = (await server.pull()).errors;
    assert.match(error, /^Pull Trips\.md: The phone has something by this name/);
    assert.equal(notes()['Trips.md/Rome.md'], 'rome');
  });
}

test('an upload to GitHub names the branch that is synced', async () => {
  const server = gitServer('github', VAULT, { 'Old.md': 'old' });
  const branches = [];
  globalThis.fetch = (input, options = {}) => {
    if (options.method === 'PUT') branches.push(JSON.parse(options.body).branch);
    return server.fetch(input, options);
  };
  write('New.md', 'new');
  await server.sync();
  write('Old.md', 'old, changed');
  await server.sync();
  assert.deepEqual(branches, ['main', 'main']);
});

test('a phone with no room left keeps what it knew of the last sync', async () => {
  const server = await synced('gitea', { 'Plan.md': 'plan', 'Gone.md': 'gone' });
  const record = await FS.readFile(uri('.noteriv/sync-state.json'));
  server.write('Plan.md', 'plan, changed');
  FS.fillPhone();
  await server.sync();
  assert.equal(await FS.readFile(uri('.noteriv/sync-state.json')), record);
  // With nothing known, a note deleted elsewhere would look new here, and go back up.
  FS.fillPhone(false);
  server.remove('Gone.md');
  await server.sync();
  assert.deepEqual([notes()['Gone.md'], server.read('Gone.md')], [undefined, undefined]);
});

test('a note is written whole or not at all, and keeps the time it was made', () => {
  const path = '/data/vaults/My Notes/Plan.md';
  assert.equal(writeWhole(uri('Plan.md'), 'plan'), true);
  const made = FS.accessTimeOf(path);
  assert.equal(writeWhole(uri('Plan.md'), 'plan, longer'), true);
  assert.deepEqual(notes(), { 'Plan.md': 'plan, longer' });
  assert.equal(FS.accessTimeOf(path), made);
  assert.ok(FS.readFileEntry(uri('Plan.md')).modifiedAt > made);
  FS.fillPhone();
  assert.equal(writeWhole(uri('Plan.md'), 'plan, longer still'), false);
  assert.equal(writeWhole(uri('New.md'), 'new'), false);
  assert.deepEqual(notes(), { 'Plan.md': 'plan, longer' });
  FS.fillPhone(false);
  write('Folder/Note.md', 'note');
  assert.equal(writeWhole(uri('Folder'), 'text'), false);
  assert.deepEqual(notes(), { 'Plan.md': 'plan, longer', 'Folder/Note.md': 'note' });
});

test('on an iPhone, where a new file is made now, a note keeps the date it was made when sync replaces it', async () => {
  device.hasModule = false;
  const server = await synced('gitea', { 'Plan.md': 'plan' });
  const made = FS.readFileEntry(uri('Plan.md')).modifiedAt;
  const dates = await loadCreatedDates(VAULT);
  server.write('Plan.md', 'plan, changed');
  await server.sync();
  assert.ok(FS.readFileEntry(uri('Plan.md')).modifiedAt > made);
  assert.equal(dates.get(uri('Plan.md')), made);
});
