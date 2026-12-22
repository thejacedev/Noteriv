import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FILE_SORT_OPTIONS, sameFileUri, sortFiles } from '@/lib/file-sort';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '@/lib/settings';
import { KEYS, setItem } from './fakes/storage.mjs';

const file = (name, modifiedAt, createdAt) => ({ name, path: name, isDirectory: false, modifiedAt, createdAt });
const folder = (name) => ({ name, path: name, isDirectory: true });
const entries = [
  file('A.md', 300, 100),
  folder('Z folder'),
  file('B.md', 100, 150),
  file('C.md', 200, 200),
  folder('A folder'),
  file('D.md', undefined, undefined),
  file('E.md', 200, undefined),
];
const names = (mode) => sortFiles(entries, mode).map((entry) => entry.name);

test('both name orders keep folders first and retain the original default', () => {
  assert.equal(DEFAULT_SETTINGS.fileSortMode, 'name');
  assert.deepEqual(names('name'), ['A folder', 'Z folder', 'A.md', 'B.md', 'C.md', 'D.md', 'E.md']);
  assert.deepEqual(names('name-desc'), ['Z folder', 'A folder', 'E.md', 'D.md', 'C.md', 'B.md', 'A.md']);
});

test('modified date orders keep folders first, break ties by name, and put unknown dates last', () => {
  assert.deepEqual(names('modified-desc'), ['A folder', 'Z folder', 'A.md', 'C.md', 'E.md', 'B.md', 'D.md']);
  assert.deepEqual(names('modified-asc'), ['A folder', 'Z folder', 'B.md', 'C.md', 'E.md', 'A.md', 'D.md']);
});

test('created date orders go by the date the app keeps, and by the modified time where there is none', () => {
  assert.deepEqual(names('created-desc'), ['A folder', 'Z folder', 'C.md', 'E.md', 'B.md', 'A.md', 'D.md']);
  assert.deepEqual(names('created-asc'), ['A folder', 'Z folder', 'A.md', 'B.md', 'C.md', 'E.md', 'D.md']);
});

test('invalid metadata does not make the date comparator inconsistent', () => {
  const files = [file('A', NaN), file('B', 1), file('C', Infinity), file('D', 0)];
  assert.deepEqual(sortFiles(files, 'modified-asc').map((f) => f.name), ['B', 'A', 'C', 'D']);
  assert.deepEqual(sortFiles(files, 'modified-desc').map((f) => f.name), ['B', 'A', 'C', 'D']);
});

test('sorting does not mutate the source list', () => {
  const original = entries.map((entry) => entry.name);
  for (const { mode } of FILE_SORT_OPTIONS) names(mode);
  assert.deepEqual(entries.map((entry) => entry.name), original);
});

test('the sort setting survives a reload, including upgrades from old settings', async () => {
  await setItem(KEYS.SETTINGS, { fontSize: 20 });
  assert.equal((await loadSettings()).fileSortMode, 'name');
  assert.equal((await loadSettings()).fontSize, 20);
  await saveSettings({ ...DEFAULT_SETTINGS, fileSortMode: 'modified-desc' });
  assert.equal((await loadSettings()).fileSortMode, 'modified-desc');
});

test('an invalid stored sort mode falls back to name without losing other settings', async () => {
  await setItem(KEYS.SETTINGS, { fileSortMode: 'unknown', fontSize: 21 });
  const settings = await loadSettings();
  assert.equal(settings.fileSortMode, 'name');
  assert.equal(settings.fontSize, 21);
  assert.deepEqual(names('unknown'), names('name'));
});

test('a percent-encoded URI and its decoded form name the same file', () => {
  assert.ok(sameFileUri('file:///v/My%20note.md', 'file:///v/My note.md'));
  assert.ok(sameFileUri('file:///v/%D0%98%D0%B4%D0%B5%D0%B8.md', 'file:///v/Идеи.md'));
  assert.ok(sameFileUri('file:///v/100%25.md', 'file:///v/100%.md'));
  assert.ok(sameFileUri('file:///v/C%23%20notes.md', 'file:///v/C# notes.md'));
  assert.ok(!sameFileUri('file:///v/My%20note.md', 'file:///v/Other.md'));
  assert.ok(!sameFileUri('file:///v/sub/My%20note.md', 'file:///v/My note.md'));
});
