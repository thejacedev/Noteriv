// With Sync deletions on, Git sync deletes on the server what was deleted or
// renamed in the app, and nothing else, with GitHub, Gitea and GitLab alike.
// A test in which a note must stay also deletes one in the app where it can:
// a sync that never got as far as deleting would pass otherwise.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { forgetCreatedDates } from '@/lib/created-dates';
import { forgetDeletedNotes, renameEntry, restoreEntry, trashEntry } from '@/lib/deleted-notes';
import { REQUESTS } from '@/lib/in-time';
import { vaultFileUri } from '@/lib/sync-state';

import { gitServer, isAbout, KINDS } from './git-server.mjs';
import * as FS from './fakes/file-system.mjs';
import { device } from './fakes/file-times-native.mjs';

const VAULT = 'file:///data/vaults/My%20Notes/';
const ON = { sendDeletions: true };
const uri = (path, vault = VAULT) => vaultFileUri(vault, path);
const write = (path, text) => FS.writeFile(uri(path), text);
/** The vault's notes, without the app's own files and the trash. */
const notes = (vault = VAULT) => Object.fromEntries(Object.entries(FS.snapshot(vault)).filter(([path]) => !path.startsWith('.')).sort());

const TIMEOUT = REQUESTS.timeout;
let realFetch;
/** Requests of an app that was closed, let go once the tests are done with it. */
let hung;

beforeEach(() => {
  FS.reset();
  forgetCreatedDates();
  forgetDeletedNotes();
  device.hasModule = true;
  realFetch = globalThis.fetch;
  hung = [];
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  for (const letGo of hung) letGo(new TypeError('Network request failed'));
  if (hung.length > 0) await new Promise((done) => setTimeout(done, 20));
  REQUESTS.timeout = TIMEOUT;
});

/** A server with these notes, all of them on the phone too, and what the app does in that vault. */
async function synced(kind, files, vault = VAULT) {
  const server = gitServer(kind, vault, files);
  const to = { remote: server.url, branch: 'main' };
  const phone = {
    ...server,
    sync: () => server.sync(undefined, ON),
    pull: () => server.pull(undefined, ON),
    push: () => server.push(undefined, ON),
    syncOff: () => server.sync(),
    trash: (path) => trashEntry(vault, uri(path, vault), to),
    rename: (path, name) => renameEntry(vault, uri(path, vault), name, to),
    /** How many deletions the server was asked for. */
    deletions: () => server.requests.filter((request) => request.startsWith('DELETE ')).length,
    /** The server's notes by these names, those it has. */
    has: (...paths) => Object.fromEntries(paths.filter((path) => server.read(path) !== undefined).map((path) => [path, server.read(path)])),
    online() {
      globalThis.fetch = server.fetch;
    },
    /** Requests that `picks` picks out go through `answer`, which can still ask the server. */
    on(picks, answer) {
      globalThis.fetch = (input, options = {}) => {
        const ask = () => server.fetch(input, options);
        return picks(String(input), options.method ?? 'GET') ? answer(ask) : ask();
      };
    },
  };
  phone.online();
  assert.deepEqual(await phone.sync(), { pulled: Object.keys(files).length, pushed: 0, errors: [] });
  assert.deepEqual(notes(vault), Object.fromEntries(Object.entries(files).sort()));
  return phone;
}

const isDeletion = (_url, method) => method === 'DELETE';
const uploads = (path) => (url, method) => ['PUT', 'POST'].includes(method) && isAbout(url, path);
const refused = async () => new Response('{"message":"refused"}', { status: 403 });
const unreachable = async () => { throw new TypeError('Network request failed'); };
/** The app is closed and opened again: it knows of deletions what it had saved. */
const restart = () => forgetDeletedNotes();
const list = async () => JSON.parse(await FS.readFile(uri('.noteriv/deleted.json')))?.notes ?? null;

for (const kind of KINDS) {
  test(`${kind}: a note and a folder deleted in the app are deleted on the server, and nothing is left to send`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b', 'Ideas/One.md': 'one', 'Ideas/Deep/Two.md': 'two' });
    await phone.trash('A.md');
    await phone.trash('Ideas');
    assert.deepEqual(Object.keys(await list()).sort(), ['A.md', 'Ideas/Deep/Two.md', 'Ideas/One.md']);
    assert.deepEqual(await phone.sync(), { pulled: 0, pushed: 3, errors: [] });
    assert.deepEqual(phone.has('A.md', 'B.md', 'Ideas/One.md', 'Ideas/Deep/Two.md'), { 'B.md': 'b' });
    assert.deepEqual(notes(), { 'B.md': 'b' });
    assert.equal(await list(), null);
    assert.deepEqual(await phone.sync(), { pulled: 0, pushed: 0, errors: [] });
    assert.equal(phone.deletions(), 3);
  });

  test(`${kind}: a change that lands on the server just before the deletion is kept, and comes to the phone`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    await phone.trash('A.md');
    await phone.trash('B.md');
    let raced = false;
    phone.on(isDeletion, (ask) => {
      if (!raced) phone.write('A.md', 'a, and an hour of work');
      raced = true;
      return ask();
    });
    const result = await phone.sync();
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /^Delete A\.md: /);
    assert.deepEqual(phone.has('A.md', 'B.md'), { 'A.md': 'a, and an hour of work' });
    await phone.sync();
    assert.deepEqual(notes(), { 'A.md': 'a, and an hour of work' });
    assert.deepEqual(phone.has('A.md'), notes());
    assert.equal(phone.deletions(), 2);
  });

  test(`${kind}: a note deleted here and changed on another device since comes back changed`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    await phone.trash('A.md');
    await phone.trash('B.md');
    phone.write('A.md', 'a, from the desktop');
    assert.deepEqual(await phone.sync(), { pulled: 1, pushed: 1, errors: [] });
    assert.deepEqual([phone.has('A.md', 'B.md'), notes()], [{ 'A.md': 'a, from the desktop' }, { 'A.md': 'a, from the desktop' }]);
    // The same when the change lands between the pull and the push.
    await phone.trash('A.md');
    await phone.pull();
    phone.write('A.md', 'a, from the desktop again');
    assert.deepEqual(await phone.push(), { pulled: 0, pushed: 0, errors: [] });
    // Nor is it deleted once that change is taken back: the other device wants the note.
    phone.write('A.md', 'a, from the desktop');
    await phone.sync();
    assert.deepEqual([phone.has('A.md'), notes()], [{ 'A.md': 'a, from the desktop' }, { 'A.md': 'a, from the desktop' }]);
    assert.equal(phone.deletions(), 1);
  });

  test(`${kind}: a renamed note goes from its old name once the server has the new one`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b', 'Ideas/One.md': 'one', 'Ideas/Two.md': 'two' });
    await phone.rename('A.md', 'A new name.md');
    await phone.rename('Ideas', 'Plans');
    const from = phone.requests.length;
    assert.deepEqual(await phone.sync(), { pulled: 0, pushed: 6, errors: [] });
    const writes = phone.requests.slice(from).map((request) => request.split(' ')[0]).filter((method, n, all) => ['PUT', 'POST', 'DELETE'].includes(method) && !phone.requests[from + n].includes('graphql'));
    assert.deepEqual(writes.slice(0, 3).includes('DELETE'), false);
    assert.deepEqual(writes.slice(3), ['DELETE', 'DELETE', 'DELETE']);
    const all = { 'A new name.md': 'a', 'B.md': 'b', 'Plans/One.md': 'one', 'Plans/Two.md': 'two' };
    assert.deepEqual(phone.has('A.md', 'Ideas/One.md', 'Ideas/Two.md', ...Object.keys(all)), all);
    assert.deepEqual(notes(), all);
  });

  test(`${kind}: a renamed note whose upload is refused stays on the server under its old name until it is taken`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'Ideas/One.md': 'one', 'Ideas/Two.md': 'two' });
    await phone.rename('A.md', 'New.md');
    await phone.rename('Ideas', 'Plans');
    phone.on((url, method) => uploads('New.md')(url, method) || uploads('Plans/Two.md')(url, method), refused);
    for (let n = 0; n < 2; n++) assert.equal((await phone.sync()).errors.length, 2);
    // The one that was taken is the control: its old name is gone.
    assert.deepEqual(phone.has('A.md', 'New.md', 'Ideas/One.md', 'Plans/One.md', 'Ideas/Two.md', 'Plans/Two.md'), { 'A.md': 'a', 'Plans/One.md': 'one', 'Ideas/Two.md': 'two' });
    assert.equal(phone.deletions(), 1);
    assert.deepEqual(notes(), { 'New.md': 'a', 'Plans/One.md': 'one', 'Plans/Two.md': 'two' });
    restart();
    phone.online();
    assert.deepEqual(await phone.sync(), { pulled: 0, pushed: 4, errors: [] });
    assert.deepEqual(phone.has('A.md', 'New.md', 'Ideas/Two.md', 'Plans/Two.md'), { 'New.md': 'a', 'Plans/Two.md': 'two' });
  });

  test(`${kind}: a note renamed to the name of another one waits until the server has its text there, not the other's`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    await phone.trash('B.md');
    await phone.rename('A.md', 'B.md');
    phone.on(uploads('B.md'), refused);
    await phone.sync();
    assert.deepEqual(phone.has('A.md', 'B.md'), { 'A.md': 'a', 'B.md': 'b' });
    assert.equal(phone.deletions(), 0);
    phone.online();
    await phone.sync();
    assert.deepEqual([phone.has('A.md', 'B.md'), notes()], [{ 'B.md': 'a' }, { 'B.md': 'a' }]);
  });

  test(`${kind}: a note edited and renamed before a sync leaves its old name, and edited and deleted comes back as the server has it`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    write('A.md', 'a, edited');
    write('B.md', 'b, edited');
    await phone.rename('A.md', 'New.md');
    await phone.trash('B.md');
    assert.deepEqual((await phone.sync()).errors, []);
    assert.deepEqual((await phone.sync()).errors, []);
    assert.deepEqual([phone.has('A.md', 'B.md', 'New.md'), notes()], [{ 'B.md': 'b', 'New.md': 'a, edited' }, { 'B.md': 'b', 'New.md': 'a, edited' }]);
  });

  test(`${kind}: a note renamed twice, and one renamed and then deleted, leave none of their names behind`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b', 'C.md': 'c' });
    await phone.rename('A.md', 'A2.md');
    await phone.rename('A2.md', 'A3.md');
    await phone.rename('B.md', 'B2.md');
    await phone.trash('B2.md');
    // Renamed there and back: nothing changed.
    await phone.rename('C.md', 'C2.md');
    await phone.rename('C2.md', 'C.md');
    assert.deepEqual((await phone.sync()).errors, []);
    assert.deepEqual([phone.has('A.md', 'A2.md', 'A3.md', 'B.md', 'B2.md', 'C.md'), notes()], [{ 'A3.md': 'a', 'C.md': 'c' }, { 'A3.md': 'a', 'C.md': 'c' }]);
    assert.equal(phone.deletions(), 2);
  });

  test(`${kind}: a renamed note that is then lost comes back under its old name`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    await phone.rename('A.md', 'New.md');
    FS.deleteFile(uri('New.md'));
    await phone.trash('B.md');
    assert.deepEqual((await phone.sync()).errors, []);
    assert.deepEqual([phone.has('A.md', 'B.md'), notes()], [{ 'A.md': 'a' }, { 'A.md': 'a' }]);
    assert.equal(phone.deletions(), 1);
  });

  test(`${kind}: a note the app lost while it saved it is not deleted, and comes back`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    // On an iPhone the old file is removed before the new one takes its place.
    FS.deleteFile(uri('A.md'));
    write('.saving.noteriv-part', 'a, edited');
    await phone.trash('B.md');
    restart();
    assert.deepEqual(await phone.sync(), { pulled: 1, pushed: 1, errors: [] });
    assert.deepEqual([phone.has('A.md', 'B.md'), notes()], [{ 'A.md': 'a' }, { 'A.md': 'a' }]);
    assert.equal(phone.deletions(), 1);
  });

  test(`${kind}: a phone that finds none of its notes deletes only the one deleted in the app`, async () => {
    const files = Object.fromEntries(Array.from({ length: 12 }, (_, n) => [`Note ${n}.md`, `text ${n}`]));
    const phone = await synced(kind, files);
    await phone.trash('Note 3.md');
    FS.goBlind();
    await phone.sync();
    await phone.sync();
    FS.goBlind(false);
    await phone.sync();
    delete files['Note 3.md'];
    assert.deepEqual([phone.has(...Object.keys(files), 'Note 3.md'), notes()], [files, Object.fromEntries(Object.entries(files).sort())]);
    assert.equal(phone.deletions(), 1);
  });

  test(`${kind}: notes the phone cannot hold, by their number or by their name, are not deleted`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    const long = `${'Заметка '.repeat(20)}.md`;
    phone.write('New.md', 'new');
    phone.write(long, 'long');
    await phone.trash('A.md');
    FS.fillPhone();
    await phone.sync();
    await phone.sync();
    assert.deepEqual(phone.has('New.md', long), { 'New.md': 'new', [long]: 'long' });
    FS.fillPhone(false);
    await phone.sync();
    await phone.sync();
    assert.deepEqual(phone.has('A.md', 'B.md', 'New.md', long), { 'B.md': 'b', 'New.md': 'new', [long]: 'long' });
    assert.deepEqual(notes(), { 'B.md': 'b', 'New.md': 'new' });
    assert.equal(phone.deletions(), 1);
  });

  test(`${kind}: a note deleted and made again under its name is kept, with the same text or another`, async () => {
    const phone = await synced(kind, { 'Same.md': 'same', 'Other.md': 'other', 'B.md': 'b' });
    for (const path of ['Same.md', 'Other.md', 'B.md']) await phone.trash(path);
    write('Same.md', 'same');
    write('Other.md', 'made again');
    assert.deepEqual((await phone.sync()).errors, []);
    const all = { 'Other.md': 'made again', 'Same.md': 'same' };
    assert.deepEqual([phone.has('Same.md', 'Other.md', 'B.md'), notes()], [all, all]);
    // Lost after that, they come back: their deletions are not still waiting.
    FS.deleteFile(uri('Same.md'));
    FS.deleteFile(uri('Other.md'));
    restart();
    await phone.sync();
    assert.deepEqual([phone.has('Same.md', 'Other.md'), notes()], [all, all]);
    assert.equal(phone.deletions(), 1);
  });

  test(`${kind}: a note deleted with no connection is deleted on the server later, after a restart too`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    globalThis.fetch = unreachable;
    await phone.trash('A.md');
    assert.equal((await phone.sync()).unreachable, true);
    restart();
    assert.equal((await phone.sync()).unreachable, true);
    phone.online();
    assert.deepEqual(await phone.sync(), { pulled: 0, pushed: 1, errors: [] });
    assert.deepEqual([phone.has('A.md', 'B.md'), notes()], [{ 'B.md': 'b' }, { 'B.md': 'b' }]);
  });

  for (const what of ['the answer is lost', 'the app is closed before the answer']) {
    /** The server's answer to a deletion never gets here. When the app is closed, nothing that would follow happens either. */
    const end = () => (what === 'the answer is lost' ? unreachable() : new Promise((_, reject) => hung.push(reject)));
    test(`${kind}: a deletion the server made, when ${what}, is not made again on a note put back since`, async () => {
      const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
      await phone.trash('A.md');
      let asked;
      const reached = new Promise((resolve) => { asked = resolve; });
      phone.on(isDeletion, async (ask) => {
        await ask();
        asked();
        return end();
      });
      await Promise.race([phone.sync(), reached]);
      assert.deepEqual(phone.has('A.md', 'B.md'), { 'B.md': 'b' });
      restart();
      phone.online();
      // Another device takes it back from the history, with the text it had.
      phone.write('A.md', 'a');
      await phone.sync();
      await phone.sync();
      assert.deepEqual([phone.has('A.md', 'B.md'), notes()], [{ 'A.md': 'a', 'B.md': 'b' }, { 'A.md': 'a', 'B.md': 'b' }]);
      assert.equal(phone.deletions(), 1);
    });

    test(`${kind}: a note restored here after the server deleted it, when ${what}, is not deleted on the phone`, async () => {
      const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
      await phone.trash('A.md');
      let asked;
      const reached = new Promise((resolve) => { asked = resolve; });
      phone.on(isDeletion, async (ask) => {
        await ask();
        asked();
        return end();
      });
      await Promise.race([phone.sync(), reached]);
      restart();
      phone.online();
      assert.equal(await restoreEntry(VAULT, FS.listTrash(VAULT)[0].path), true);
      assert.deepEqual(await phone.sync(), { pulled: 0, pushed: 1, errors: [] });
      assert.deepEqual([phone.has('A.md', 'B.md'), notes()], [{ 'A.md': 'a', 'B.md': 'b' }, { 'A.md': 'a', 'B.md': 'b' }]);
      assert.equal(phone.deletions(), 1);
    });
  }

  test(`${kind}: a deletion the server refuses is asked for once, and the note comes back`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    await phone.trash('A.md');
    let asked = 0;
    phone.on(isDeletion, () => { asked++; return refused(); });
    assert.match((await phone.sync()).errors.join(), /^Delete A\.md: .*403/);
    assert.deepEqual(await phone.sync(), { pulled: 1, pushed: 0, errors: [] });
    assert.deepEqual([asked, notes()], [1, { 'A.md': 'a', 'B.md': 'b' }]);
  });

  test(`${kind}: deletions the server has no time for wait for the next sync`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b', 'C.md': 'c' });
    for (const path of ['A.md', 'B.md', 'C.md']) await phone.trash(path);
    let asked = 0;
    phone.on(isDeletion, (ask) => (++asked === 2 ? Promise.resolve(new Response('{}', { status: 429 })) : ask()));
    assert.equal((await phone.sync()).unreachable, true);
    assert.deepEqual(phone.has('A.md', 'B.md', 'C.md'), { 'B.md': 'b', 'C.md': 'c' });
    restart();
    phone.online();
    assert.deepEqual(await phone.sync(), { pulled: 0, pushed: 2, errors: [] });
    assert.deepEqual([phone.has('A.md', 'B.md', 'C.md'), notes()], [{}, {}]);
  });

  test(`${kind}: deletions wait too when the server has no time for the uploads before them`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    await phone.trash('A.md');
    write('B.md', 'b, edited');
    phone.on(uploads('B.md'), async () => new Response('{}', { status: 429 }));
    assert.equal((await phone.sync()).unreachable, true);
    assert.deepEqual([phone.deletions(), phone.has('A.md')], [0, { 'A.md': 'a' }]);
    phone.online();
    assert.deepEqual(await phone.sync(), { pulled: 0, pushed: 2, errors: [] });
    assert.deepEqual([phone.has('A.md', 'B.md'), notes()], [{ 'B.md': 'b, edited' }, { 'B.md': 'b, edited' }]);
  });

  test(`${kind}: with Sync deletions off nothing is deleted, and nothing is waiting when it is on again`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    await phone.trash('A.md');
    assert.deepEqual(await phone.syncOff(), { pulled: 1, pushed: 0, errors: [] });
    // Deleted while it is off, so not written down, and lost: neither is sent later.
    await trashEntry(VAULT, uri('B.md'), null);
    FS.deleteFile(uri('A.md'));
    assert.equal(await list(), null);
    assert.deepEqual(await phone.sync(), { pulled: 2, pushed: 0, errors: [] });
    assert.deepEqual([phone.has('A.md', 'B.md'), notes()], [{ 'A.md': 'a', 'B.md': 'b' }, { 'A.md': 'a', 'B.md': 'b' }]);
    assert.equal(phone.deletions(), 0);
    await phone.trash('A.md');
    assert.deepEqual(await phone.sync(), { pulled: 0, pushed: 1, errors: [] });
    assert.deepEqual(phone.has('A.md', 'B.md'), { 'B.md': 'b' });
  });

  test(`${kind}: a deletion counts for its own vault only`, async () => {
    const files = { 'A.md': 'a', 'B.md': 'b' };
    const second = 'file:///data/vaults/Second/';
    const other = await synced(kind, files, second);
    const phone = await synced(kind, files);
    await phone.trash('A.md');
    FS.deleteFile(uri('A.md', second));
    other.online();
    await other.sync();
    assert.deepEqual([other.has('A.md', 'B.md'), notes(second), other.deletions()], [files, files, 0]);
    phone.online();
    await phone.sync();
    assert.deepEqual([phone.has('A.md', 'B.md'), phone.deletions()], [{ 'B.md': 'b' }, 1]);
  });

  test(`${kind}: a deletion that waits is not sent to another repository`, async () => {
    const files = { 'A.md': 'a', 'B.md': 'b' };
    const phone = await synced(kind, files);
    await phone.trash('A.md');
    const elsewhere = gitServer(kind, VAULT, files, 'me/another');
    globalThis.fetch = elsewhere.fetch;
    assert.deepEqual((await elsewhere.sync(undefined, ON)).errors, []);
    assert.deepEqual([elsewhere.read('A.md'), notes()], ['a', files]);
    assert.equal(elsewhere.requests.filter((request) => request.startsWith('DELETE ')).length, 0);
  });

  test(`${kind}: a note restored from the trash before the sync stays, and so does its place in a folder`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'Ideas/Two.md': 'two', 'Ideas/100% #3 ü.md': 'three', 'Plans/One.md': 'one', 'B.md': 'b' });
    for (const path of ['A.md', 'Ideas/Two.md', 'Ideas/100% #3 ü.md', 'Plans', 'B.md']) await phone.trash(path);
    for (const name of ['A.md', 'Two.md', '100% #3 ü.md', 'Plans']) {
      assert.equal(await restoreEntry(VAULT, FS.listTrash(VAULT).find((item) => item.name === name).path), true);
    }
    // A note is restored to the vault's own folder, whichever it was in: here before the sync, so the old place is not deleted.
    assert.deepEqual(notes(), { '100% #3 ü.md': 'three', 'A.md': 'a', 'Plans/One.md': 'one', 'Two.md': 'two' });
    assert.deepEqual((await phone.sync()).errors, []);
    const all = { '100% #3 ü.md': 'three', 'A.md': 'a', 'Ideas/100% #3 ü.md': 'three', 'Ideas/Two.md': 'two', 'Plans/One.md': 'one', 'Two.md': 'two' };
    assert.deepEqual([phone.has(...Object.keys(all), 'B.md'), notes()], [all, all]);
    assert.equal(phone.deletions(), 1);
  });

  test(`${kind}: a list of deletions the phone has no room to save is removed, not left as it was`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    await phone.trash('A.md');
    await phone.trash('B.md');
    FS.fillPhone();
    // Put back, which needs no room, and then lost: the list saved before that still had it.
    assert.equal(await restoreEntry(VAULT, FS.listTrash(VAULT).find((item) => item.name === 'A.md').path), true);
    assert.equal(await list(), null);
    FS.deleteFile(uri('A.md'));
    restart();
    FS.fillPhone(false);
    await phone.sync();
    assert.deepEqual([phone.has('A.md', 'B.md'), notes()], [{ 'A.md': 'a', 'B.md': 'b' }, { 'A.md': 'a', 'B.md': 'b' }]);
    assert.equal(phone.deletions(), 0);
  });

  test(`${kind}: a phone that cannot save what it did deletes nothing until it can`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    await phone.trash('A.md');
    FS.fillPhone();
    for (let n = 0; n < 2; n++) assert.match((await phone.sync()).errors.join(), /^Delete A\.md: .*no room left/);
    assert.equal(phone.deletions(), 0);
    FS.fillPhone(false);
    assert.deepEqual(await phone.sync(), { pulled: 0, pushed: 1, errors: [] });
    assert.deepEqual([phone.has('A.md', 'B.md'), notes()], [{ 'B.md': 'b' }, { 'B.md': 'b' }]);
  });

  test(`${kind}: a note deleted on both sides, and made again elsewhere, comes to the phone`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b' });
    await phone.trash('A.md');
    phone.remove('A.md');
    // Only the pull when the vault opens runs in between.
    assert.deepEqual((await phone.pull()).errors, []);
    phone.write('A.md', 'a');
    await phone.sync();
    assert.deepEqual([phone.has('A.md', 'B.md'), notes()], [{ 'A.md': 'a', 'B.md': 'b' }, { 'A.md': 'a', 'B.md': 'b' }]);
    assert.equal(phone.deletions(), 0);
  });

  test(`${kind}: a note never synced and deleted does not delete one of its name on the server`, async () => {
    const phone = await synced(kind, { 'B.md': 'b' });
    write('Untitled.md', '');
    await phone.trash('Untitled.md');
    phone.write('Untitled.md', '');
    await phone.sync();
    assert.deepEqual([phone.has('Untitled.md', 'B.md'), notes()], [{ 'B.md': 'b', 'Untitled.md': '' }, { 'B.md': 'b', 'Untitled.md': '' }]);
    assert.equal(phone.deletions(), 0);
  });

  test(`${kind}: a note made again while the sync is about to delete it stays`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b', 'C.md': 'c' });
    for (const path of ['A.md', 'B.md', 'C.md']) await phone.trash(path);
    phone.on((url, method) => method === 'DELETE' && isAbout(url, 'A.md'), (ask) => {
      write('B.md', 'b');
      return ask();
    });
    assert.deepEqual((await phone.sync()).errors, []);
    phone.online();
    assert.deepEqual((await phone.sync()).errors, []);
    assert.deepEqual([phone.has('A.md', 'B.md', 'C.md'), notes()], [{ 'B.md': 'b' }, { 'B.md': 'b' }]);
    assert.equal(phone.deletions(), 2);
  });

  test(`${kind}: a note renamed to something that is not a note for sync stays on the server`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'Ideas/One.md': 'one', 'B.md': 'b' });
    await phone.rename('A.md', 'A.txt');
    await phone.rename('Ideas', '.Ideas');
    await phone.trash('B.md');
    assert.deepEqual((await phone.sync()).errors, []);
    assert.deepEqual(phone.has('A.md', 'Ideas/One.md', 'B.md'), { 'A.md': 'a', 'Ideas/One.md': 'one' });
    assert.deepEqual(notes(), { 'A.md': 'a', 'A.txt': 'a', 'Ideas/One.md': 'one' });
    assert.equal(phone.deletions(), 1);
  });

  test(`${kind}: a note deleted, or restored, while a sync runs`, async () => {
    const phone = await synced(kind, { 'A.md': 'a', 'B.md': 'b', 'C.md': 'c' });
    write('C.md', 'c, edited');
    await phone.trash('B.md');
    phone.on(uploads('C.md'), async (ask) => {
      // The note being uploaded is deleted, and the one waiting to be deleted is put back.
      await phone.trash('C.md');
      await restoreEntry(VAULT, FS.listTrash(VAULT).find((item) => item.name === 'B.md').path);
      return ask();
    });
    assert.deepEqual((await phone.sync()).errors, []);
    assert.deepEqual((await phone.sync()).errors, []);
    assert.deepEqual([phone.has('A.md', 'B.md', 'C.md'), notes()], [{ 'A.md': 'a', 'B.md': 'b' }, { 'A.md': 'a', 'B.md': 'b' }]);
    assert.equal(phone.deletions(), 1);
  });
}

test('gitlab: without the last commit of a note, which it would be deleted by, the note stays', async () => {
  const { fakeGitLab } = await import('./fake-gitlab.mjs');
  const gitlab = fakeGitLab();
  gitlab.withoutLastCommits();
  const token = gitlab.token('t', ['api']);
  const project = gitlab.project('me/notes', { 'A.md': 'a' });
  globalThis.fetch = gitlab.fetch;
  const GitSync = await import('@/lib/provider-sync');
  const sync = () => GitSync.sync(VAULT, token, gitlab.url('me/notes'), 'main', 'gitlab', undefined, ON);
  await sync();
  await trashEntry(VAULT, uri('A.md'), { remote: gitlab.url('me/notes'), branch: 'main' });
  assert.match((await sync()).errors.join(), /^Delete A\.md: The server does not say which version/);
  assert.deepEqual(await sync(), { pulled: 1, pushed: 0, errors: [] });
  assert.deepEqual([[...project.files], notes()], [[['A.md', 'a']], { 'A.md': 'a' }]);
  assert.equal(gitlab.requests.filter((request) => request.startsWith('DELETE ')).length, 0);
});

test('github: a Fresh Clone brings back what was deleted here, and one that is cut off deletes nothing', async () => {
  const files = Object.fromEntries(Array.from({ length: 6 }, (_, n) => [`Note ${n}.md`, `text ${n}`]));
  const phone = await synced('github', files);
  await phone.trash('Note 5.md');
  // The phone lost the others too.
  for (let n = 0; n < 5; n++) FS.deleteFile(uri(`Note ${n}.md`));
  let asked = 0;
  phone.on((url) => /\/contents\//.test(url), (ask) => (++asked > 2 ? unreachable() : ask()));
  const GitSync = await import('@/lib/provider-sync');
  const clone = () => GitSync.freshClone(VAULT, phone.token, phone.url, 'main', 'github');
  assert.equal((await clone()).unreachable, true);
  restart();
  phone.online();
  await phone.sync();
  assert.deepEqual([phone.has(...Object.keys(files)), notes(), phone.deletions()], [files, files, 0]);
});
