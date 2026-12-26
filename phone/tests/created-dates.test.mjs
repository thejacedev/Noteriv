// The created dates the phone keeps itself (lib/created-dates.ts), against a
// stand-in file system that answers like Android: a file's creation time is
// its modification time.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import * as FS from './fakes/file-system.mjs';
import { clock } from './fakes/clock.mjs';
import { device } from './fakes/file-times-native.mjs';

const {
  beforeNoteSave, createdProperty, dateFolder, forgetCreatedDates, loadCreatedDates, parsePropertyDate, withCreatedDates,
} = await import('@/lib/created-dates');
const { sortFiles } = await import('@/lib/file-sort');

const VAULT = 'file:///data/vaults/My%20Notes/';
const uri = (rel) => VAULT + rel.split('/').map(encodeURIComponent).join('/');
const RECORD = `${VAULT}.noteriv/created.json`;
const names = (entries, mode) => sortFiles(entries, mode).map((entry) => entry.name);

beforeEach(() => {
  FS.reset();
  forgetCreatedDates();
  device.hasModule = true;
});

test('property values that are dates, in the forms notes have them', () => {
  assert.equal(parsePropertyDate('2026-12-16T09:35'), new Date(2026, 11, 16, 9, 35).getTime());
  assert.equal(parsePropertyDate('2026-12-16'), new Date(2026, 11, 16).getTime());
  assert.equal(parsePropertyDate(' 2026-12-16 09:35:10 '), new Date(2026, 11, 16, 9, 35, 10).getTime());
  assert.equal(parsePropertyDate('2026-12-16T09:35:00Z'), Date.UTC(2026, 11, 16, 9, 35));
  assert.equal(parsePropertyDate('2026-12-16T09:35+02:00'), Date.UTC(2026, 11, 16, 7, 35));
  assert.equal(parsePropertyDate('2026-12-16T09:35:00.25-0530'), Date.UTC(2026, 11, 16, 15, 5, 0, 250));
  assert.equal(parsePropertyDate(new Date(Date.UTC(2026, 0, 2))), Date.UTC(2026, 0, 2));
  for (const no of ['2026-02-30', '2026-12-16T25:00', '2026-13-01', 'yesterday', '16.12.2026', '', 20261216, null, ['2026-12-16']]) {
    assert.equal(parsePropertyDate(no), undefined, String(no));
  }
});

test('the created property of a note, as the desktop fills it in', () => {
  const desktop = '---\ncreated: 2026-12-16T09:35\nmodified: 2026-12-17T10:00\n---\nText';
  assert.equal(createdProperty(desktop), new Date(2026, 11, 16, 9, 35).getTime());
  assert.equal(createdProperty('---\nCreated: 2025-01-02\n---\n'), new Date(2025, 0, 2).getTime());
  assert.equal(createdProperty('No properties, created: 2026-12-16'), undefined);
  assert.equal(createdProperty('---\ncreated: soon\n---\n'), undefined);
  assert.equal(createdProperty('---\ncreated: [2026-12-16\n---\n'), undefined);
});

test('a note keeps the date it was first seen with when it is edited, unlike the time Android gives', async () => {
  FS.writeFile(uri('First.md'), 'one');
  FS.writeFile(uri('Second.md'), 'two');
  const dates = await loadCreatedDates(VAULT);
  assert.equal(await dateFolder(dates, VAULT, FS.readDir(VAULT, true)), true);
  const first = dates.get(uri('First.md'));
  assert.ok(first < dates.get(uri('Second.md')));

  clock.advance(60_000);
  FS.writeFile(uri('First.md'), 'one, edited');
  const listed = FS.readDir(VAULT, true);
  assert.equal(await dateFolder(dates, VAULT, listed), false);
  assert.deepEqual(names(listed, 'created-desc'), ['First.md', 'Second.md']);
  assert.deepEqual(names(withCreatedDates(dates, listed), 'created-desc'), ['Second.md', 'First.md']);
  assert.deepEqual(names(withCreatedDates(dates, listed), 'modified-desc'), ['First.md', 'Second.md']);

  // The record is in the vault, keyed by the decoded path, and is there after a restart.
  assert.deepEqual(Object.keys(JSON.parse(await FS.readFile(RECORD)).dates), ['First.md', 'Second.md']);
  forgetCreatedDates();
  assert.equal((await loadCreatedDates(VAULT)).get(uri('First.md')), first);
});

test('a note seen for the first time takes its created property, and other files their earliest time', async () => {
  FS.writeFile(uri('From the desktop.md'), '---\ncreated: 2020-01-02T03:04\n---\nText');
  FS.writeFile(uri('Picture.png'), 'png');
  const dates = await loadCreatedDates(VAULT);
  await dateFolder(dates, VAULT, FS.readDir(VAULT, true));
  assert.equal(dates.get(uri('From the desktop.md')), new Date(2020, 0, 2, 3, 4).getTime());
  assert.equal(dates.get(uri('Picture.png')), FS.readFileEntry(uri('Picture.png')).modifiedAt);

  // A property written later does not change a date the note already has.
  FS.writeFile(uri('Picture.png'), 'png');
  FS.writeFile(uri('Later.md'), 'text');
  await dateFolder(dates, VAULT, FS.readDir(VAULT, true));
  const later = dates.get(uri('Later.md'));
  FS.writeFile(uri('Later.md'), '---\ncreated: 2001-01-01\n---\ntext');
  await dateFolder(dates, VAULT, FS.readDir(VAULT, true));
  assert.equal(dates.get(uri('Later.md')), later);
});

test('a note edited before the app first sees it gets the time its file was made, from the access time', async () => {
  FS.writeFile(uri('Old.md'), 'one');
  const made = FS.readFileEntry(uri('Old.md')).modifiedAt;
  clock.advance(60_000);
  FS.writeFile(uri('Newer.md'), 'two');
  clock.advance(60_000);
  FS.writeFile(uri('Old.md'), 'one, edited');
  const listed = FS.readDir(VAULT, true);
  // What Android gives as the creation time is the modification time.
  assert.deepEqual(names(listed, 'created-desc'), ['Old.md', 'Newer.md']);

  const dates = await loadCreatedDates(VAULT);
  await dateFolder(dates, VAULT, listed);
  assert.equal(dates.get(uri('Old.md')), made);
  assert.deepEqual(names(withCreatedDates(dates, listed), 'created-desc'), ['Newer.md', 'Old.md']);
  assert.deepEqual(names(withCreatedDates(dates, listed), 'modified-desc'), ['Old.md', 'Newer.md']);
});

test('a date later than one of the file\'s times moves back to it, once a session', async () => {
  FS.writeFile(uri('Old.md'), 'one');
  const made = FS.readFileEntry(uri('Old.md')).modifiedAt;
  clock.advance(60_000);
  FS.writeFile(uri('Old.md'), 'one, edited');
  // A date taken from the last edit, as a phone without access times takes it.
  FS.writeFile(RECORD, JSON.stringify({ version: 1, dates: { 'Old.md': made + 60_001 } }));
  const dates = await loadCreatedDates(VAULT);
  assert.equal(await dateFolder(dates, VAULT, FS.readDir(VAULT, true)), true);
  assert.equal(dates.get(uri('Old.md')), made);
  assert.equal(JSON.parse(await FS.readFile(RECORD)).dates['Old.md'], made);
  assert.equal(await dateFolder(dates, VAULT, FS.readDir(VAULT, true)), false);
});

test('a file sync gives earlier times is looked at again at once when sync asks, and one without a date is left for its listing', async () => {
  FS.writeFile(uri('Cloned.md'), 'one');
  const dates = await loadCreatedDates(VAULT);
  await dateFolder(dates, VAULT, FS.readDir(VAULT, true));
  const downloaded = dates.get(uri('Cloned.md'));
  // Given the times of its commits, as lib/commit-times.ts does.
  const firstCommit = downloaded - 86_400_000;
  FS.setTimesOf('/data/vaults/My Notes/Cloned.md', { modified: firstCommit + 3_600_000, accessed: firstCommit });
  // Looked at once this session already: a listing alone leaves it.
  assert.equal(await dateFolder(dates, VAULT, FS.readDir(VAULT, true)), false);
  assert.equal(dates.recheck(uri('Cloned.md')), true);
  assert.equal(dates.get(uri('Cloned.md')), firstCommit);

  // A note sync just wrote has no date yet: its listing gives it one, from its property too.
  FS.writeFile(uri('New.md'), '---\ncreated: 2020-05-01\n---\n');
  FS.setTimesOf('/data/vaults/My Notes/New.md', { accessed: firstCommit });
  assert.equal(dates.recheck(uri('New.md')), false);
  assert.equal(dates.get(uri('New.md')), undefined);
  await dateFolder(dates, VAULT, FS.readDir(VAULT, true));
  assert.equal(dates.get(uri('New.md')), new Date(2020, 4, 1).getTime());
});

test('a created property later than the file\'s own times does not win over them', async () => {
  FS.writeFile(uri('Stamped later.md'), '---\ncreated: 2099-01-01\n---\n');
  const dates = await loadCreatedDates(VAULT);
  await dateFolder(dates, VAULT, FS.readDir(VAULT, true));
  assert.equal(dates.get(uri('Stamped later.md')), FS.readFileEntry(uri('Stamped later.md')).modifiedAt);
});

test('without access times, as on an iPhone, a note gets the earlier of its creation and modification times', async () => {
  device.hasModule = false;
  FS.writeFile(uri('Old.md'), 'one');
  clock.advance(60_000);
  FS.writeFile(uri('Old.md'), 'one, edited');
  const edited = FS.readFileEntry(uri('Old.md')).modifiedAt;
  const dates = await loadCreatedDates(VAULT);
  await dateFolder(dates, VAULT, FS.readDir(VAULT, true));
  assert.equal(dates.get(uri('Old.md')), edited);
});

test('a file that sync downloaded again is as new as the download', async () => {
  FS.writeFile(uri('Synced.md'), 'one');
  clock.advance(60_000);
  // Sync writes the download beside the note and puts it in the note's place.
  FS.writeBytes(`${VAULT}.noteriv/download.part`, new TextEncoder().encode('two'));
  const downloaded = FS.statFile(`${VAULT}.noteriv/download.part`).mtimeMs;
  FS.replaceFile(`${VAULT}.noteriv/download.part`, uri('Synced.md'));
  const dates = await loadCreatedDates(VAULT);
  await dateFolder(dates, VAULT, FS.readDir(VAULT, true));
  assert.equal(dates.get(uri('Synced.md')), downloaded);
});

test('renaming a note or a folder takes the dates along', async () => {
  const dates = await loadCreatedDates(VAULT);
  dates.see(uri('Folder/A.md'), 1000);
  dates.see(uri('Folder/Sub/B.md'), 2000);
  dates.see(uri('Folder 2/C.md'), 3000);
  dates.see(uri('A.md'), 4000);

  dates.renamed(uri('Folder/A.md'), 'Z.md');
  assert.equal(dates.get(uri('Folder/Z.md')), 1000);
  assert.equal(dates.get(uri('Folder/A.md')), undefined);

  // The editor holds decoded paths; a folder's URI ends with "/".
  dates.renamed(`${uri('Folder')}/`, 'Новая папка');
  assert.equal(dates.get('file:///data/vaults/My Notes/Новая папка/Z.md'), 1000);
  assert.equal(dates.get(uri('Новая папка/Sub/B.md')), 2000);
  assert.equal(dates.get(uri('Folder 2/C.md')), 3000);
  assert.equal(dates.get(uri('A.md')), 4000);
});

test('files and folders gone from a listed folder lose their dates, and a failed listing changes nothing', async () => {
  FS.writeFile(uri('Kept.md'), 'k');
  FS.writeFile(uri('Kept folder/Deep/x.md'), 'x');
  const dates = await loadCreatedDates(VAULT);
  for (const rel of ['Kept.md', 'Gone.md', 'Kept folder/Deep/x.md', 'Kept folder/Gone.md', 'Gone folder/y.md']) dates.see(uri(rel), 1000);

  dates.forgetMissing(VAULT, []);
  assert.equal(dates.get(uri('Gone.md')), 1000);

  await dateFolder(dates, VAULT, FS.readDir(VAULT, true));
  assert.equal(dates.get(uri('Gone.md')), undefined);
  assert.equal(dates.get(uri('Gone folder/y.md')), undefined);
  assert.equal(dates.get(uri('Kept folder/Gone.md')), 1000);
  assert.equal(dates.get(uri('Kept folder/Deep/x.md')), 1000);

  await dateFolder(dates, uri('Kept folder'), FS.readDir(uri('Kept folder'), true));
  assert.equal(dates.get(uri('Kept folder/Gone.md')), undefined);
  assert.equal(dates.get(uri('Kept folder/Deep/x.md')), 1000);
});

test('a note saved before it is ever listed gets the date it had before the save', async () => {
  FS.writeFile(uri('Daily/2026-12-22.md'), '');
  const made = FS.readFileEntry(uri('Daily/2026-12-22.md')).modifiedAt;
  const dates = await loadCreatedDates(VAULT);
  clock.advance(60_000);
  beforeNoteSave(dates, 'file:///data/vaults/My Notes/Daily/2026-12-22.md', 'typed later');
  FS.writeFile(uri('Daily/2026-12-22.md'), 'typed later');
  assert.equal(dates.get(uri('Daily/2026-12-22.md')), made);

  const before = Date.now();
  beforeNoteSave(dates, uri('New.md'), 'text');
  assert.ok(dates.get(uri('New.md')) >= before);
  beforeNoteSave(dates, uri('Template.md'), '---\ncreated: 2024-05-06\n---\n');
  assert.equal(dates.get(uri('Template.md')), new Date(2024, 4, 6).getTime());

  beforeNoteSave(dates, uri('.noteriv/snippets/x.css'), 'css');
  beforeNoteSave(dates, 'file:///data/vaults/Other/Note.md', 'text');
  assert.deepEqual(Object.keys(JSON.parse(await FS.readFile(RECORD)).dates).sort(), ['Daily/2026-12-22.md', 'New.md', 'Template.md']);
});

test('a record that cannot be read starts again, and bad values in it are left out', async () => {
  FS.writeFile(RECORD, '{ not json');
  assert.equal((await loadCreatedDates(VAULT)).get(uri('A.md')), undefined);
  forgetCreatedDates();
  FS.writeFile(RECORD, JSON.stringify({ version: 1, dates: { 'A.md': 1000, 'B.md': 'soon', 'C.md': -5 } }));
  const dates = await loadCreatedDates(VAULT);
  assert.equal(dates.get(uri('A.md')), 1000);
  assert.equal(dates.get(uri('B.md')), undefined);
  assert.equal(dates.get(uri('C.md')), undefined);
});
