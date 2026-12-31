// The app's state with a vault that syncs: what the 5-second sync does to
// the note that is open. Real React, the real sync code, a stand-in GitLab.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';

import { fakeGitLab } from './fake-gitlab.mjs';
import { container } from './fakes/page.mjs';
import * as FS from './fakes/file-system.mjs';
import * as Storage from './fakes/storage.mjs';

const { default: React, act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { AppProvider, useApp } = await import('@/context/AppContext');
const { forgetDeletedNotes, trashEntry } = await import('@/lib/deleted-notes');
const GitSync = await import('@/lib/provider-sync');
const { vaultFileUri } = await import('@/lib/sync-state');

const VAULT = 'file:///data/vaults/Notes/';
const PROJECT = 'me/notes';
const NOTE = vaultFileUri(VAULT, 'Note.md');

let app;
let root;
let gitlab;
let project;
let realFetch;

function Probe() {
  app = useApp();
  return null;
}

async function type(text) {
  for (const letter of text) await act(async () => { app.setContent(app.content + letter); });
}

/** Let the 5-second sync fire and run to its end. */
async function sync() {
  await act(async () => { mock.timers.tick(5_000); });
  for (let i = 0; i < 50; i++) await act(async () => { await new Promise((done) => setImmediate(done)); });
}

/** Let the timer tick for this many seconds, and each sync it starts run to its end. */
async function waitSeconds(seconds) {
  for (let passed = 0; passed < seconds; passed += 5) await sync();
}

/** The note is changed on another device and pushed. */
function desktopWrites(text) {
  project.files.set('Note.md', text);
  project.commits++;
}

/** A note is made on another device and pushed. */
function desktopMakes(path, text) {
  project.files.set(path, text);
  project.commits++;
}

/** The notes on a vault's saved list of deletions. */
const saved = async (vault) => Object.keys(JSON.parse(await FS.readFile(`${vault}.noteriv/deleted.json`))?.notes ?? {});

const notes = () => Object.fromEntries(Object.entries(FS.snapshot(VAULT)).filter(([path]) => !path.startsWith('.noteriv/')));

beforeEach(async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  FS.reset();
  forgetDeletedNotes();
  gitlab = fakeGitLab();
  const token = gitlab.token('glpat-api', ['api']);
  realFetch = globalThis.fetch;
  globalThis.fetch = gitlab.fetch;
  project = gitlab.project(PROJECT, { 'Note.md': 'first version' });

  const vault = { id: 'v1', name: 'Notes', path: VAULT, gitRemote: gitlab.url(PROJECT), gitProvider: 'gitlab', gitBranch: 'main', autoSync: true, lastOpened: 0 };
  await Storage.setItem(Storage.KEYS.VAULTS, [vault]);
  await Storage.setItem(Storage.KEYS.ACTIVE_VAULT, vault.id);
  await Storage.setItem(Storage.KEYS.SETUP_COMPLETE, true);
  await Storage.setItem(Storage.KEYS.GIT_TOKEN(vault.id), token);
  await Storage.removeItem(Storage.KEYS.SETTINGS);

  root = createRoot(container());
  await act(async () => { root.render(React.createElement(AppProvider, null, React.createElement(Probe))); });
  // The pull that runs when the vault opens brings the note down.
  for (let i = 0; i < 50; i++) await act(async () => { await new Promise((done) => setImmediate(done)); });
  assert.equal(await FS.readFile(NOTE), 'first version');
  await act(async () => { await app.setCurrentFile(NOTE); });
  assert.equal(app.content, 'first version');
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  mock.timers.reset();
  globalThis.fetch = realFetch;
});

test('a newer version pulled by sync shows in the open note', async () => {
  desktopWrites('changed on the desktop');
  await sync();
  assert.equal(app.content, 'changed on the desktop');
  assert.equal(app.isDirty, false);
});

test('the next edit builds on the pulled version, so the desktop change survives', async () => {
  desktopWrites('changed on the desktop');
  await sync();
  await type(' and on the phone');
  await sync();
  assert.equal(project.files.get('Note.md'), 'changed on the desktop and on the phone');
});

test('sync uploads what is in the editor, not what was last saved', async () => {
  await type(' typed and not saved yet');
  await sync();
  assert.equal(project.files.get('Note.md'), 'first version typed and not saved yet');
  assert.equal(app.isDirty, false);
});

test('unsaved text meets a remote change: both are kept', async () => {
  await type(' typed on the phone');
  desktopWrites('changed on the desktop');
  await sync();
  assert.equal(app.content, 'first version typed on the phone');
  const kept = Object.values(notes());
  assert.ok(kept.includes('first version typed on the phone'), JSON.stringify(notes()));
  assert.ok(kept.includes('changed on the desktop'), JSON.stringify(notes()));
});

test('a note typed on a phone with no room left is not emptied, on the phone or on the server', async () => {
  FS.fillPhone();
  await type(' typed with no room left');
  await sync();
  assert.equal(await FS.readFile(NOTE), 'first version');
  assert.equal(project.files.get('Note.md'), 'first version');
  // The text waits in the editor, and goes up once it can be saved.
  assert.equal(app.isDirty, true);
  FS.fillPhone(false);
  await sync();
  assert.equal(project.files.get('Note.md'), 'first version typed with no room left');
  assert.equal(app.isDirty, false);
});

test('two pulls in a day over unsaved text keep both versions of the server', async () => {
  for (const n of [1, 2]) {
    globalThis.fetch = async (input, options) => {
      const answer = await gitlab.fetch(input, options);
      // Typed while the newer version comes down, after the sync saved the editor's text.
      if (String(input).includes('/raw')) app.setContent(`typed ${n}`);
      return answer;
    };
    desktopWrites(`desktop ${n}`);
    await sync();
    globalThis.fetch = gitlab.fetch;
    await sync();
  }
  assert.equal(app.content, 'typed 2');
  const kept = Object.values(notes());
  for (const text of ['typed 2', 'desktop 1', 'desktop 2']) assert.ok(kept.includes(text), JSON.stringify(notes()));
});

test('a note opened under its decoded path, in a vault with a space in its name, gets its conflict copy beside it', async () => {
  const SPACED = 'file:///data/vaults/My%20Notes/';
  gitlab.project('me/spaced', { 'Trips/To do.md': 'first version' });
  const spaced = { id: 'v2', name: 'My Notes', path: SPACED, gitRemote: gitlab.url('me/spaced'), gitProvider: 'gitlab', gitBranch: 'main', autoSync: true, lastOpened: 0 };
  await Storage.setItem(Storage.KEYS.VAULTS, [...await Storage.getItem(Storage.KEYS.VAULTS), spaced]);
  await Storage.setItem(Storage.KEYS.GIT_TOKEN(spaced.id), 'glpat-api');
  await act(async () => { await app.switchVault('v2'); });
  await sync();
  // The editor gets the path back from the router decoded.
  await act(async () => { await app.setCurrentFile('file:///data/vaults/My Notes/Trips/To do.md'); });
  assert.equal(app.content, 'first version');
  globalThis.fetch = async (input, options) => {
    const answer = await gitlab.fetch(input, options);
    if (String(input).includes('/raw')) app.setContent('typed meanwhile');
    return answer;
  };
  gitlab.commit('me/spaced', 'Trips/To do.md', 'from the desktop', '2025-02-01T00:00:00Z');
  await sync();
  assert.deepEqual(Object.keys(FS.snapshot(SPACED)).filter((path) => !path.startsWith('.noteriv/')), ['Trips/To do.md', `Trips/To do (conflict ${new Date().toISOString().slice(0, 10)}).md`]);
});

test('a sync a screen asks for and the 5-second sync never run at the same moment', async () => {
  // Three notes that only the phone has, and a server slow enough that the
  // screen's sync is still uploading when the timer fires. Two syncs side by
  // side would each create the same files, and GitLab turns the second down:
  // "A file with this name already exists", shown as "Sync failed" right
  // after a remote was connected.
  const GitSync = await import('@/lib/provider-sync');
  for (const name of ['One.md', 'Two.md', 'Three.md']) FS.writeFile(vaultFileUri(VAULT, name), `# ${name}\n`);

  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  const plain = gitlab.fetch;
  globalThis.fetch = async (input, options = {}) => {
    if (options.method === 'POST' || options.method === 'PUT') await gate;
    return plain(input, options);
  };
  const settle = async () => {
    for (let i = 0; i < 50; i++) await act(async () => { await new Promise((done) => setImmediate(done)); });
  };

  let pending;
  await act(async () => {
    pending = app.syncGit(() => GitSync.sync(VAULT, 'glpat-api', gitlab.url(PROJECT), 'main', 'gitlab'));
  });
  await settle();
  // The timer fires twice while the first upload is still on its way.
  await act(async () => { mock.timers.tick(5_000); });
  await settle();
  await act(async () => { mock.timers.tick(5_000); });
  await settle();
  open();
  let result;
  await act(async () => { result = await pending; });
  await settle();

  assert.deepEqual(result.errors, []);
  assert.equal(result.pushed, 3);
  const created = gitlab.requests.filter((request) => request.startsWith('POST '));
  assert.equal(created.length, 3, created.join('\n'));
  for (const name of ['One.md', 'Two.md', 'Three.md']) assert.equal(project.files.get(name), `# ${name}\n`);

  // And the timer syncs again afterwards, with nothing left to do.
  await sync();
  assert.equal(gitlab.requests.filter((request) => request.startsWith('POST ')).length, 3);
});

test('the pull of a vault that just got its remote waits for the sync that connected it', async () => {
  // What the settings screen does when a remote is saved: the vault gets its
  // remote and is synced in one turn. A vault that gets a remote also sets
  // off a pull of its own, and until 1.2.0 that pull ran beside the sync, so
  // the screen reported part of the notes ("Pulled: 1" for three).
  const GitSync = await import('@/lib/provider-sync');
  const { updateVault } = await import('@/lib/vault');
  const settle = async () => {
    for (let i = 0; i < 50; i++) await act(async () => { await new Promise((done) => setImmediate(done)); });
  };
  // The app opens on a vault that has no remote yet.
  await act(async () => { root.unmount(); });
  FS.reset();
  await Storage.setItem(Storage.KEYS.VAULTS, [{ id: 'v1', name: 'Notes', path: VAULT, autoSync: true, lastOpened: 0 }]);
  root = createRoot(container());
  await act(async () => { root.render(React.createElement(AppProvider, null, React.createElement(Probe))); });
  await settle();
  assert.equal(app.vault.gitRemote ?? null, null);
  project.files.set('Second.md', 'another note');
  project.files.set('Third.md', 'and one more');
  project.commits++;
  gitlab.requests.length = 0;

  // The screen saves the remote and starts its sync; the app draws again and
  // sets off the vault's own pull while that sync is still on the network.
  let reachServer;
  let pending;
  await act(async () => {
    pending = app.syncGit(async () => {
      await updateVault('v1', { gitRemote: gitlab.url(PROJECT), gitProvider: 'gitlab', gitBranch: 'main' });
      await app.refreshVaults();
      await new Promise((resolve) => { reachServer = resolve; });
      return GitSync.sync(VAULT, 'glpat-api', gitlab.url(PROJECT), 'main', 'gitlab');
    });
  });
  await settle();
  assert.equal(app.vault.gitRemote, gitlab.url(PROJECT));
  reachServer();
  let result;
  await act(async () => { result = await pending; });
  await settle();

  assert.deepEqual(result.errors, []);
  assert.equal(result.pulled, 3);
  assert.deepEqual(Object.keys(notes()).sort(), ['Note.md', 'Second.md', 'Third.md']);
  // One sync reads each note once, to pull it; push then knows from the
  // tree that the server has what the phone has. A pull running beside it
  // would read them a second time.
  const reads = gitlab.requests.filter((request) => request.startsWith('GET ') && request.includes('/raw'));
  assert.equal(reads.length, 3, reads.join('\n'));
});

test('each sync shows how far it has got, and is remembered with when it ended and how', async () => {
  const { gitSyncStatus } = await import('@/lib/sync-progress');
  // The pull when the vault opened is the first one kept.
  const opened = gitSyncStatus.get().last.v1;
  assert.equal(opened.ok, true);
  assert.equal(opened.message, 'Pulled: 1, Pushed: 0');

  const stages = [];
  const unsubscribe = gitSyncStatus.subscribe(() => {
    const stage = gitSyncStatus.get().running?.progress.stage;
    if (stage && stages.at(-1) !== stage) stages.push(stage);
  });
  desktopWrites('changed on the desktop');
  await sync();
  unsubscribe();
  // Nothing changed here, so push has nothing to send, and no stage of its own.
  assert.deepEqual(stages.filter((stage) => stage !== 'dates'), ['start', 'pull']);
  assert.equal(gitSyncStatus.get().running, null);
  const worked = gitSyncStatus.get().last.v1;
  assert.equal(worked.ok, true);
  assert.equal(worked.message, 'Pulled: 1, Pushed: 0');
  assert.ok(worked.at >= opened.at);
  assert.equal(worked.lastOk, worked.at);
  assert.deepEqual(await Storage.getItem(Storage.KEYS.GIT_LAST_SYNC('v1')), worked);

  // A sync that fails shows as failed, beside the last one that worked.
  gitlab.remove(PROJECT);
  await sync();
  const failed = gitSyncStatus.get().last.v1;
  assert.equal(failed.ok, false);
  assert.match(failed.message, /^Sync failed: Failed to get repository tree: repository not found \(404\)/);
  assert.equal(failed.lastOk, worked.at);
});

test('a vault set to sync every minute syncs a minute after the last sync ended', async () => {
  await act(async () => { await app.updateSettings({ gitSyncSeconds: 60 }); });
  assert.equal((await Storage.getItem(Storage.KEYS.SETTINGS)).gitSyncSeconds, 60);
  desktopWrites('changed on the desktop');
  await waitSeconds(55);
  assert.equal(app.content, 'first version');
  await sync();
  assert.equal(app.content, 'changed on the desktop');

  // The next one is a minute after that one ended.
  desktopWrites('changed again');
  await waitSeconds(55);
  assert.equal(app.content, 'changed on the desktop');
  await sync();
  assert.equal(app.content, 'changed again');
});

test('a sync tapped in settings puts the next automatic one off', async () => {
  const GitSync = await import('@/lib/provider-sync');
  await act(async () => { await app.updateSettings({ gitSyncSeconds: 30 }); });
  await waitSeconds(20);
  await act(async () => {
    await app.syncGit((onProgress) => GitSync.sync(VAULT, 'glpat-api', gitlab.url(PROJECT), 'main', 'gitlab', onProgress));
  });
  desktopWrites('changed on the desktop');
  // 45 seconds after the timer started, but 25 after the last sync.
  await waitSeconds(25);
  assert.equal(app.content, 'first version');
  await sync();
  assert.equal(app.content, 'changed on the desktop');
});

test('with auto-sync off the vault syncs only when asked, until it is on again', async () => {
  const GitSync = await import('@/lib/provider-sync');
  await act(async () => { await app.updateSettings({ gitSyncSeconds: 0 }); });
  desktopWrites('changed on the desktop');
  gitlab.requests.length = 0;
  await waitSeconds(120);
  assert.deepEqual(gitlab.requests, []);
  assert.equal(app.content, 'first version');

  await act(async () => {
    await app.syncGit((onProgress) => GitSync.sync(VAULT, 'glpat-api', gitlab.url(PROJECT), 'main', 'gitlab', onProgress));
  });
  assert.equal(app.content, 'changed on the desktop');

  await act(async () => { await app.updateSettings({ gitSyncSeconds: 5 }); });
  desktopWrites('changed again');
  await sync();
  assert.equal(app.content, 'changed again');
});

test('with auto-sync off, a vault opened while another one still syncs is pulled after it', async () => {
  const settle = async () => {
    for (let i = 0; i < 50; i++) await act(async () => { await new Promise((done) => setImmediate(done)); });
  };
  const SECOND = 'file:///data/vaults/Second/';
  gitlab.project('me/second', { 'Second.md': 'in the second vault' });
  const second = { id: 'v2', name: 'Second', path: SECOND, gitRemote: gitlab.url('me/second'), gitProvider: 'gitlab', gitBranch: 'main', autoSync: true, lastOpened: 0 };
  await Storage.setItem(Storage.KEYS.VAULTS, [...await Storage.getItem(Storage.KEYS.VAULTS), second]);
  await Storage.setItem(Storage.KEYS.GIT_TOKEN(second.id), 'glpat-api');
  await act(async () => { await app.updateSettings({ gitSyncSeconds: 0 }); });

  const GitSync = await import('@/lib/provider-sync');
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  globalThis.fetch = async (input, options) => {
    if (String(input).includes('me%2Fnotes')) await gate;
    return gitlab.fetch(input, options);
  };
  let first;
  await act(async () => {
    first = app.syncGit((onProgress) => GitSync.sync(VAULT, 'glpat-api', gitlab.url(PROJECT), 'main', 'gitlab', onProgress));
  });
  await settle();
  await act(async () => { await app.switchVault('v2'); });
  await settle();
  const read = () => FS.readFile(vaultFileUri(SECOND, 'Second.md'));
  assert.equal(await read(), null);

  open();
  await act(async () => { await first; });
  // It looks every quarter of a second whether its turn has come.
  await act(async () => { await new Promise((done) => setTimeout(done, 400)); });
  await settle();
  assert.equal(await read(), 'in the second vault');
});

test('the chosen time is kept, and a saved one that is not on the list is 5 seconds', async () => {
  const { loadSettings } = await import('@/lib/settings');
  for (const seconds of [0, 30, 900]) {
    await Storage.setItem(Storage.KEYS.SETTINGS, { gitSyncSeconds: seconds });
    assert.equal((await loadSettings()).gitSyncSeconds, seconds);
  }
  for (const odd of [7, -5, '60', null]) {
    await Storage.setItem(Storage.KEYS.SETTINGS, { gitSyncSeconds: odd, fontSize: 20 });
    const settings = await loadSettings();
    assert.equal(settings.gitSyncSeconds, 5, String(odd));
    assert.equal(settings.fontSize, 20);
  }
  // As saved by a version that had no choice.
  await Storage.setItem(Storage.KEYS.SETTINGS, { gitSyncInterval: 0 });
  assert.equal((await loadSettings()).gitSyncSeconds, 5);
});

/** The vault's notes, without those in the trash. */
const kept = () => Object.keys(notes()).filter((path) => !path.startsWith('.trash/')).sort();
const deletions = () => gitlab.requests.filter((request) => request.startsWith('DELETE '));
const turnDeletions = (on) => act(async () => { await app.updateSettings({ gitSyncDeletions: on }); });
/** The app is closed, and opened again: what it knew is what it had saved. */
async function restart() {
  await act(async () => { root.unmount(); });
  forgetDeletedNotes();
  root = createRoot(container());
  await act(async () => { root.render(React.createElement(AppProvider, null, React.createElement(Probe))); });
  for (let i = 0; i < 50; i++) await act(async () => { await new Promise((done) => setImmediate(done)); });
}

test('with Sync deletions on, a note deleted in the app is deleted on the remote; off, it comes back', async () => {
  desktopMakes('Other.md', 'other');
  await sync();
  assert.deepEqual(kept(), ['Note.md', 'Other.md']);

  assert.equal(await app.trashEntry(vaultFileUri(VAULT, 'Other.md')), true);
  assert.deepEqual(kept(), ['Note.md']);
  await sync();
  assert.deepEqual(kept(), ['Note.md', 'Other.md']);
  assert.deepEqual(deletions(), []);

  await turnDeletions(true);
  assert.equal((await Storage.getItem(Storage.KEYS.SETTINGS)).gitSyncDeletions, true);
  await app.trashEntry(vaultFileUri(VAULT, 'Other.md'));
  await sync();
  assert.equal(project.files.has('Other.md'), false);
  assert.deepEqual(kept(), ['Note.md']);
  assert.equal(deletions().length, 1);
});

test('with Sync deletions on, a note deleted just before the app is closed is not brought back by the pull when it opens', async () => {
  desktopMakes('Other.md', 'other');
  await sync();
  await turnDeletions(true);
  await app.trashEntry(vaultFileUri(VAULT, 'Other.md'));
  await restart();
  assert.deepEqual(kept(), ['Note.md']);
  assert.equal(project.files.get('Other.md'), 'other');

  await sync();
  assert.equal(project.files.has('Other.md'), false);
});

test('with Sync deletions on, a note that is gone without being deleted in the app comes back', async () => {
  desktopMakes('Other.md', 'other');
  await sync();
  await turnDeletions(true);
  FS.deleteFile(vaultFileUri(VAULT, 'Other.md'));
  await sync();
  assert.deepEqual(kept(), ['Note.md', 'Other.md']);
  assert.equal(project.files.get('Other.md'), 'other');
  assert.deepEqual(deletions(), []);
});

test('with Sync deletions on, a note or folder renamed in the app moves on the remote, and one restored from the trash stays', async () => {
  desktopMakes('Ideas/Old.md', 'old');
  desktopMakes('Ideas/Second.md', 'second');
  desktopMakes('Lists/Third.md', 'third');
  desktopMakes('Other.md', 'other');
  await sync();
  await turnDeletions(true);
  assert.equal(await app.renameEntry(vaultFileUri(VAULT, 'Ideas/Old.md'), 'New.md'), true);
  assert.equal(await app.renameEntry(`${vaultFileUri(VAULT, 'Ideas')}/`, 'Plans'), true);
  assert.equal(await app.renameEntry(vaultFileUri(VAULT, 'Other.md'), 'Note.md'), false);
  await app.trashEntry(vaultFileUri(VAULT, 'Other.md'));
  await app.trashEntry(vaultFileUri(VAULT, 'Lists/Third.md'));
  for (const item of FS.listTrash(VAULT)) assert.equal(await app.restoreEntry(item.path), true);
  await sync();
  // A note from a folder is restored to the vault's own folder, and stays where it was as well.
  const all = { 'Lists/Third.md': 'third', 'Note.md': 'first version', 'Other.md': 'other', 'Plans/New.md': 'old', 'Plans/Second.md': 'second', 'Third.md': 'third' };
  assert.deepEqual(Object.fromEntries([...project.files].sort()), all);
  assert.deepEqual(kept(), Object.keys(all));
});

test('a note deleted before Sync deletions was turned off is not sent once it is on again, in this vault or another', async () => {
  desktopMakes('Other.md', 'other');
  await sync();
  await turnDeletions(true);
  // A second vault, which is not opened in between, with a deletion waiting.
  const second = { id: 'v2', name: 'Second', path: 'file:///data/vaults/Second/', gitRemote: gitlab.url('me/second'), gitProvider: 'gitlab', gitBranch: 'main', autoSync: true, lastOpened: 0 };
  const secondProject = gitlab.project('me/second', { 'Diary.md': 'diary', 'Keep.md': 'keep' });
  await Storage.setItem(Storage.KEYS.VAULTS, [...await Storage.getItem(Storage.KEYS.VAULTS), second]);
  await Storage.setItem(Storage.KEYS.GIT_TOKEN('v2'), await Storage.getItem(Storage.KEYS.GIT_TOKEN('v1')));
  await GitSync.sync(second.path, 'glpat-api', second.gitRemote, 'main', 'gitlab', undefined, { sendDeletions: true });
  await trashEntry(second.path, vaultFileUri(second.path, 'Diary.md'), { remote: second.gitRemote, branch: 'main' });
  await app.trashEntry(vaultFileUri(VAULT, 'Other.md'));
  assert.deepEqual([await saved(VAULT), await saved(second.path)], [['Other.md'], ['Diary.md']]);

  await turnDeletions(false);
  await turnDeletions(true);
  await sync();
  assert.deepEqual(kept(), ['Note.md', 'Other.md']);
  await act(async () => { await app.switchVault('v2'); });
  await waitSeconds(10);
  assert.equal(await FS.readFile(vaultFileUri(second.path, 'Diary.md')), 'diary');
  assert.deepEqual([project.files.get('Other.md'), secondProject.files.get('Diary.md')], ['other', 'diary']);
  assert.deepEqual(deletions(), []);

  // What is deleted from now on is sent.
  await app.trashEntry(vaultFileUri(second.path, 'Diary.md'));
  await sync();
  assert.deepEqual([...secondProject.files.keys()], ['Keep.md']);
  assert.equal(project.files.get('Other.md'), 'other');
});

test('a note made again under the name of a deleted one, opened and then lost, is not deleted on the remote', async () => {
  desktopMakes('Other.md', 'other');
  await sync();
  await turnDeletions(true);
  await app.trashEntry(vaultFileUri(VAULT, 'Other.md'));
  FS.writeFile(vaultFileUri(VAULT, 'Other.md'), 'other');
  await act(async () => { await app.setCurrentFile(vaultFileUri(VAULT, 'Other.md')); });
  await act(async () => { await app.setCurrentFile(null); });
  FS.deleteFile(vaultFileUri(VAULT, 'Other.md'));
  await sync();
  assert.deepEqual(kept(), ['Note.md', 'Other.md']);
  assert.deepEqual(deletions(), []);
});
