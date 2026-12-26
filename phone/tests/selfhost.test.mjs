import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import * as FS from './fakes/file-system.mjs';
import { getItem, KEYS, setItem } from './fakes/storage.mjs';
import { credentials } from '@/lib/selfhost-secrets';
import { createVault, deleteVault, getVaults, updateVault } from '@/lib/vault';
import { link, sync, newKey, disconnect } from '@/lib/selfhost-sync';
import { vaultFileUri } from '@/lib/sync-state';
import { container } from './fakes/page.mjs';

const url = 'https://sync.example.com';
const device = () => 'nd1_' + randomBytes(32).toString('hex');

test('refuses insecure, mistyped or overlapping sync destinations before upload', async () => {
  const key = await newKey();
  assert.match(key, /^nv1_[0-9a-f]{64}$/);
  assert.notEqual(await newKey(), key);
  const config = { url, token: device(), key };
  const vault = await createVault('Checks');
  await assert.rejects(link(vault, { ...config, url: 'http://sync.example.com' }, true), /HTTPS/);
  await assert.rejects(link(vault, { ...config, token: key }, true), /device token/);
  await updateVault(vault.id, { webdav: { url } });
  await assert.rejects(link(vault, config, true), /Disconnect/);
  await assert.rejects(credentials(vault.id));
  await deleteVault(vault.id);
});

test('a server that cannot be reached is said in plain words, with the reason', async t => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const vault = await createVault('Offline');
  const config = { url, token: device(), key: await newKey() };
  globalThis.fetch = async () => { throw new Error('no route to host'); };
  await assert.rejects(link(vault, config, false), /Could not reach the SelfHost server\..*\(no route to host\)/);
  globalThis.fetch = async () => ({ status: 200, arrayBuffer: async () => { throw new Error('connection lost'); } });
  await assert.rejects(link(vault, config, false), /Could not reach the SelfHost server\..*\(connection lost\)/);
  assert.equal((await getVaults()).find(v => v.id === vault.id).selfHost ?? null, null);
  await deleteVault(vault.id);
});

// Point SELFHOST_REPO at the standalone checkout to exercise the actual HTTP server.
const repo = process.env.SELFHOST_REPO;
test('phone and desktop interoperate with the self-hosted server', { skip: !repo }, async t => {
  const file = name => resolve(repo, name);
  assert.equal(readFileSync(file('client/sync.ts'), 'utf8'),
    readFileSync(new URL('../lib/selfhost-core.ts', import.meta.url), 'utf8'));
  const { createService } = await import(pathToFileURL(file('server/http.mjs')));
  const { connect } = await import(pathToFileURL(file('client/sync.ts')));
  const { platform } = await import(pathToFileURL(file('client/node.mjs')));
  const tokens = [device(), device(), device()];
  const server = createService({ filename: ':memory:', quota: 2_000_000,
    hashes: tokens.map(value => createHash('sha256').update(value).digest('hex')) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const actual = 'http://127.0.0.1:' + server.address().port;
  const realFetch = globalThis.fetch;
  t.after(async () => {
    globalThis.fetch = realFetch;
    await new Promise(done => server.close(done));
  });
  // Only the test transport translates the HTTPS origin to loopback.
  globalThis.fetch = (uri, opts) => realFetch(uri.replace(url, actual), opts);
  const key = await newKey();
  const a = await link(await createVault('PhoneA'), { url, token: tokens[0], key }, true);
  const first = vaultFileUri(a.path, 'Trip/猫 #1.md');
  FS.writeFile(first, 'secret');
  FS.writeBytes(vaultFileUri(a.path, 'Photo.png'), new Uint8Array([0, 255, 98]));
  assert.equal((await sync(a)).pushed, 2);
  const record = JSON.stringify(await getItem(KEYS.VAULTS));
  assert.ok(!record.includes(key) && !record.includes(tokens[0]));
  const b = await createVault('PhoneB');
  await assert.rejects(link(b, { url, token: tokens[1], key }, false), /already uses/);
  await assert.rejects(link(b, { url, token: tokens[1], key: await newKey() }, false), /missing/);
  const desktop = await connect(platform, { url: actual, token: tokens[2], key });
  const contents = new Map();
  await desktop.checkout(2, { async apply(path, expected, bytes) { contents.set(path, bytes); } });
  assert.equal(new TextDecoder().decode(contents.get('Trip/猫 #1.md')), 'secret');
  // Separate devices have separate vault registries.
  await setItem(KEYS.VAULTS, [b]);
  const linked = await link(b, { url, token: tokens[1], key }, false);
  assert.equal((await sync(linked)).pulled, 2);
  const second = vaultFileUri(b.path, 'Trip/猫 #1.md');
  assert.equal(await FS.readFile(second), 'secret');
  assert.deepEqual(FS.bytesOf(vaultFileUri(b.path, 'Photo.png')), new Uint8Array([0, 255, 98]));
  FS.writeFile(second, 'from B');
  await sync(linked);
  await sync(a);
  assert.equal(await FS.readFile(first), 'from B');
  await disconnect(linked);
  await assert.rejects(credentials(b.id));
  assert.equal((await getVaults())[0].selfHost, null);
  await setItem(KEYS.VAULTS, [a]);

  // Boot the real app context with two linked vaults. The active one and the
  // closed one must both sync on launch and on the foreground timer.
  const key2 = await newKey();
  const c = await link(await createVault('SecondVault'), { url, token: tokens[0], key: key2 }, true);
  const desktop2 = await connect(platform, { url: actual, token: tokens[2], key: key2 });
  await setItem(KEYS.SETUP_COMPLETE, true);
  FS.writeFile(first, 'changed while closed');
  FS.writeFile(vaultFileUri(c.path, 'new.md'), 'second vault');
  const { default: React, act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { AppProvider, useApp } = await import('@/context/AppContext');
  const root = createRoot(container());
  let app;
  function Probe() { app = useApp(); return null; }
  async function settled(revision) {
    for (let i = 0; i < 150; i++) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
      if (app.selfHostStatus[c.id]?.message.startsWith('Revision ' + revision + ' ')) return;
    }
    assert.fail(JSON.stringify(app.selfHostStatus));
  }
  t.mock.timers.enable({ apis: ['setInterval'] });
  try {
    await act(async () => root.render(React.createElement(AppProvider, null, React.createElement(Probe))));
    await settled(2);
    assert.equal((await desktop.history())[0].revision, 4);
    assert.equal((await desktop2.history())[0].revision, 2);
    FS.writeFile(first, 'another change');
    FS.writeFile(vaultFileUri(c.path, 'new.md'), 'second vault changed');
    await act(async () => { t.mock.timers.tick(60_000); });
    await settled(3);
    assert.equal((await desktop.history())[0].revision, 5);
    assert.equal((await desktop2.history())[0].revision, 3);
  } finally {
    await act(async () => root.unmount());
    t.mock.timers.reset();
  }
  await deleteVault(c.id);
  await deleteVault(a.id);
  await assert.rejects(credentials(a.id));
});

test('a file too large or with a name Windows cannot hold is left out and said; a changed file is read again', async () => {
  const { list } = await import('@/lib/selfhost-sync');
  const vault = await createVault('Listing');
  FS.writeFile(vaultFileUri(vault.path, 'fine.md'), 'one');
  FS.writeFile(vaultFileUri(vault.path, 'Why?.md'), 'question');
  FS.writeBytes(vaultFileUri(vault.path, 'clip.mp4'), new Uint8Array(32 * 1024 * 1024 + 1));
  FS.writeFile(vaultFileUri(vault.path, 'tool.exe'), 'not a kind that syncs');
  const first = await list(vault.id, vault.path);
  assert.deepEqual([...first.files.keys()], ['fine.md']);
  assert.deepEqual([...first.skipped.keys()].sort(), ['Why?.md', 'clip.mp4']);
  assert.match(first.skipped.get('Why?.md'), /Windows/);
  assert.match(first.skipped.get('clip.mp4'), /32 MiB/);
  const again = await list(vault.id, vault.path);
  assert.equal(again.files.get('fine.md'), first.files.get('fine.md'));
  FS.writeFile(vaultFileUri(vault.path, 'fine.md'), 'two');
  const changed = await list(vault.id, vault.path);
  assert.equal(changed.files.get('fine.md'), createHash('sha256').update('two').digest('hex'));
  await deleteVault(vault.id);
});
