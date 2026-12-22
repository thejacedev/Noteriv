// The Created orders in the app's state (context/AppContext.tsx), with a
// vault open and a stand-in file system that gives the modification time as
// the creation time, as Android does.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';

import { container } from './fakes/page.mjs';
import { clock } from './fakes/clock.mjs';
import * as FS from './fakes/file-system.mjs';
import * as Storage from './fakes/storage.mjs';

const { default: React, act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { AppProvider, useApp } = await import('@/context/AppContext');
const { forgetCreatedDates } = await import('@/lib/created-dates');

const VAULT = 'file:///data/vaults/Notes/';
const FIRST = `${VAULT}First.md`;
const SECOND = `${VAULT}Second.md`;

let app;
let root;

function Probe() {
  app = useApp();
  return null;
}

async function type(text) {
  for (const letter of text) await act(async () => { app.setContent(app.content + letter); });
}

/** Let the reads and writes the app started run to their end. */
async function settle() {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((done) => setImmediate(done)); });
}

async function openApp() {
  root = createRoot(container());
  await act(async () => { root.render(React.createElement(AppProvider, null, React.createElement(Probe))); });
  await settle();
}

const shown = () => app.files.map((file) => file.name);

beforeEach(async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  FS.reset();
  forgetCreatedDates();
  const vault = { id: 'v1', name: 'Notes', path: VAULT, gitRemote: null, gitBranch: 'main', autoSync: false, lastOpened: 0 };
  await Storage.setItem(Storage.KEYS.VAULTS, [vault]);
  await Storage.setItem(Storage.KEYS.ACTIVE_VAULT, vault.id);
  await Storage.setItem(Storage.KEYS.SETUP_COMPLETE, true);
  await Storage.setItem(Storage.KEYS.SETTINGS, { fileSortMode: 'created-desc' });
  FS.writeFile(FIRST, 'first');
  clock.advance(60_000);
  FS.writeFile(SECOND, 'second');
  await openApp();
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  mock.timers.reset();
});

test('editing a note does not move it in the Created order, and the order is there after a restart', async () => {
  assert.deepEqual(shown(), ['Second.md', 'First.md']);

  clock.advance(60_000);
  await act(async () => { await app.setCurrentFile(FIRST); });
  await type(' edited');
  await act(async () => { app.flushFile(); });
  assert.equal(await FS.readFile(FIRST), 'first edited');
  assert.deepEqual(shown(), ['Second.md', 'First.md']);

  await act(async () => { await app.updateSettings({ fileSortMode: 'modified-desc' }); });
  assert.deepEqual(shown(), ['First.md', 'Second.md']);
  await act(async () => { await app.updateSettings({ fileSortMode: 'created-asc' }); });
  assert.deepEqual(shown(), ['First.md', 'Second.md']);

  await act(async () => { root.unmount(); });
  forgetCreatedDates();
  await Storage.setItem(Storage.KEYS.SETTINGS, { fileSortMode: 'created-desc' });
  await openApp();
  assert.deepEqual(shown(), ['Second.md', 'First.md']);
});

test('a note made in the app goes on top, and keeps its place after its first save', async () => {
  clock.advance(60_000);
  const made = `${VAULT}Made%20on%20the%20phone.md`;
  FS.writeFile(made, '');
  await act(async () => { app.refreshFiles(); });
  await settle();
  assert.deepEqual(shown(), ['Made on the phone.md', 'Second.md', 'First.md']);

  clock.advance(60_000);
  await act(async () => { await app.setCurrentFile(`${VAULT}Made on the phone.md`); });
  await type('text');
  await act(async () => { await app.saveFile(); });
  await act(async () => { await app.setCurrentFile(SECOND); });
  await type('!');
  await act(async () => { app.flushFile(); });
  assert.deepEqual(shown(), ['Made on the phone.md', 'Second.md', 'First.md']);
  assert.equal(app.files.length, 3);
});
