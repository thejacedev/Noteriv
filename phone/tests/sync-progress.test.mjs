// What the app shows of Git sync (lib/sync-progress.ts): how far a running
// sync has got, and how the last one ended and when.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { describeProgress, gitSyncStatus, loadLastSync, trackGitSync } from '@/lib/sync-progress';

import * as Storage from './fakes/storage.mjs';

const OK = { pulled: 2, pushed: 1, errors: [] };

beforeEach(async () => {
  gitSyncStatus.reset();
  await Storage.removeItem(Storage.KEYS.GIT_LAST_SYNC('v1'));
});

test('a progress reads as the stage and how many notes of it are done', () => {
  assert.equal(describeProgress({ stage: 'start', done: 0, total: 0 }), 'Asking the server for its files...');
  assert.equal(describeProgress({ stage: 'pull', done: 120, total: 900 }), 'Getting changes: 120 of 900 notes');
  assert.equal(describeProgress({ stage: 'push', done: 3, total: 900 }), 'Sending changes: 3 of 900 notes');
  assert.equal(describeProgress({ stage: 'dates', done: 20, total: 200 }), 'Getting dates of notes: 20 of 200');
});

test('a sync shows its progress while it runs, and is kept with the time it ended once it does', async (t) => {
  let now = 1_795_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const seen = [];
  const unsubscribe = gitSyncStatus.subscribe(() => {
    const running = gitSyncStatus.get().running;
    seen.push(running ? `${running.vaultId} ${running.progress.stage} ${running.progress.done}/${running.progress.total}` : 'ended');
  });
  const result = await trackGitSync('v1', async (onProgress) => {
    // Every note reports; within a fifth of a second only the first and the last of a stage show.
    for (let done = 0; done <= 3; done++) onProgress({ stage: 'pull', done, total: 3 });
    now += 250;
    onProgress({ stage: 'push', done: 1, total: 3 });
    now += 50;
    onProgress({ stage: 'push', done: 2, total: 3 });
    return OK;
  });
  unsubscribe();
  assert.equal(result, OK);
  assert.deepEqual(seen, [
    'v1 start 0/0',
    'v1 pull 0/3',
    'v1 pull 3/3',
    'v1 push 1/3',
    // The record of the ending, then the end of the progress.
    'v1 push 1/3',
    'ended',
  ]);
  const last = { at: now, ok: true, message: 'Pulled: 2, Pushed: 1', lastOk: now };
  assert.deepEqual(gitSyncStatus.get().last.v1, last);
  assert.deepEqual(await Storage.getItem(Storage.KEYS.GIT_LAST_SYNC('v1')), last);
});

test('a sync with errors is kept as failed, beside the last one that ended without', async (t) => {
  let now = 1_795_000_000_000;
  t.mock.method(Date, 'now', () => now);
  await trackGitSync('v1', async () => OK);
  const worked = now;
  now += 60_000;
  await trackGitSync('v1', async () => ({ pulled: 0, pushed: 0, errors: ['Pull failed: the server answered 502.'] }));
  assert.deepEqual(gitSyncStatus.get().last.v1, { at: now, ok: false, message: 'Sync failed: the server answered 502. Pulled: 0, Pushed: 0', lastOk: worked });
});

test('a sync that throws is kept as failed and the error goes on', async () => {
  await assert.rejects(trackGitSync('v1', async () => { throw new Error('Network request failed'); }), /Network request failed/);
  const last = gitSyncStatus.get().last.v1;
  assert.equal(last.ok, false);
  assert.equal(last.message, 'Sync failed: Network request failed. Pulled: 0, Pushed: 0');
  assert.equal(last.lastOk, null);
  assert.equal(gitSyncStatus.get().running, null);
});

test('the last sync is read back after the app starts again, and a record that cannot be read counts as none', async () => {
  const saved = { at: 1_795_000_000_000, ok: false, message: 'Sync failed: timeout. Pulled: 0, Pushed: 0', lastOk: 1_794_000_000_000 };
  await Storage.setItem(Storage.KEYS.GIT_LAST_SYNC('v1'), saved);
  await loadLastSync('v1');
  assert.deepEqual(gitSyncStatus.get().last.v1, saved);

  gitSyncStatus.reset();
  await Storage.setItem(Storage.KEYS.GIT_LAST_SYNC('v1'), { at: 'yesterday' });
  await loadLastSync('v1');
  assert.equal(gitSyncStatus.get().last.v1, undefined);
});

test('the next sync after a restart keeps the time of the last one that worked', async (t) => {
  await Storage.setItem(Storage.KEYS.GIT_LAST_SYNC('v1'), { at: 1_794_000_000_000, ok: true, message: 'Pulled: 0, Pushed: 0', lastOk: 1_794_000_000_000 });
  t.mock.method(Date, 'now', () => 1_795_000_000_000);
  await trackGitSync('v1', async () => ({ pulled: 0, pushed: 0, errors: ['Pull failed: offline.'] }));
  assert.equal(gitSyncStatus.get().last.v1.lastOk, 1_794_000_000_000);
});
