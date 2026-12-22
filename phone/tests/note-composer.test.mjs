// Merging notes in the Note Composer (lib/note-composer.ts).
//
// File URIs are percent-encoded, so with "Add heading for each file" a note
// named "Custom Source" was merged under "# Custom%20Source".
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { reset, writeFile } from '@/lib/file-system';
import { mergeNotes } from '@/lib/note-composer';

const vault = 'file:///data/vaults/Notes/';
const uri = (...segments) => vault + segments.map(encodeURIComponent).join('/');

beforeEach(reset);

test('headings carry the note name, not its percent-encoded URI', async () => {
  writeFile(uri('AppFollow', 'Custom Source.md'), 'one');
  writeFile(uri('Идеи для проекта.md'), 'two');
  const merged = await mergeNotes([uri('AppFollow', 'Custom Source.md'), uri('Идеи для проекта.md')], { addHeadings: true });
  assert.equal(merged, '# Custom Source\n\none\n\n---\n\n# Идеи для проекта\n\ntwo');
});

test('a literal percent escape in a note name is kept', async () => {
  writeFile(uri('100% %20 done.markdown'), 'text');
  assert.equal(await mergeNotes([uri('100% %20 done.markdown')], { addHeadings: true }), '# 100% %20 done\n\ntext');
});

test('without headings the contents are merged as before', async () => {
  writeFile(uri('Custom Source.md'), ' one ');
  writeFile(uri('Other.md'), 'two');
  assert.equal(await mergeNotes([uri('Custom Source.md'), uri('Other.md')], { addHeadings: false }), 'one\n\n---\n\ntwo');
});
