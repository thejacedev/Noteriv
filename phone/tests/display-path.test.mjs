import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displayPath } from '@/lib/display-path';

test('Quick Open paths show spaces instead of percent escapes', () => {
  assert.equal(displayPath('AppFollow/Custom%20Source.md'), 'AppFollow/Custom Source.md');
  assert.equal(displayPath('Cursed%20-%20OMSK%20social%20club.md'), 'Cursed - OMSK social club.md');
});

test('paths show Unicode in both folder and filename', () => {
  const relative = ['Фотографии', 'Идеи для проекта.md'].map(encodeURIComponent).join('/');
  assert.equal(displayPath(relative), 'Фотографии/Идеи для проекта.md');
});

test('decodes reserved characters and literal percent escapes only once', () => {
  const relative = ['notes', '100% # + %20 %2F.md'].map(encodeURIComponent).join('/');
  assert.equal(displayPath(relative), 'notes/100% # + %20 %2F.md');
});

test('leaves plain paths intact and preserves malformed segments', () => {
  assert.equal(displayPath('folder/Note+1.md'), 'folder/Note+1.md');
  assert.equal(displayPath('bad%ZZ/Good%20Note.md'), 'bad%ZZ/Good Note.md');
  assert.equal(displayPath('bad%E0%A4/Good%20Note.md'), 'bad%E0%A4/Good Note.md');
  assert.equal(displayPath(''), '');
});
