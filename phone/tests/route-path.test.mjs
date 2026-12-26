// What a page does with the file path it was opened with (lib/route-path.ts).
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { routedUri } from '@/lib/route-path';
import { vaultFileUri } from '@/lib/sync-state';

import * as FS from './fakes/file-system.mjs';

const VAULT = 'file:///data/vaults/My%20Notes/';
/** As the router gives a parameter to a page: decoded once, or as it was when it cannot be. */
const routed = (uri) => { try { return decodeURIComponent(uri); } catch { return uri; } };

beforeEach(() => FS.reset());

test('a page opens the file it was given, whatever its name', () => {
  for (const name of ['Plain.md', 'My note.md', 'C# notes.md', '50% ünï.md', 'what?.md', 'a%20b.md', '😀/x & y=1.md']) {
    const uri = vaultFileUri(VAULT, name);
    FS.writeFile(uri, name);
    assert.equal(routedUri(routed(uri)), uri, name);
  }
});

test('a path that was not encoded, or has no file yet, stays as it came', () => {
  assert.equal(routedUri('file:///data/vaults/My Notes/New note.md'), 'file:///data/vaults/My Notes/New note.md');
  const uri = vaultFileUri(VAULT, 'My note.md');
  FS.writeFile(uri, 'text');
  assert.equal(routedUri(uri), uri);
  assert.equal(routedUri('Notes/Plan.md'), 'Notes/Plan.md');
});
