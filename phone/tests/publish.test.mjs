// The page a note is published as (lib/publish.ts).
//
// Up to 1.3.0 its converter never came back from a heading with nothing
// behind its #s ("## "), so publishing such a note froze the app.
import { describe, it } from 'node:test';

import { generatePublishHTML } from '@/lib/publish';

import { expect } from './expect.mjs';
import { randomNotes } from './random-notes.mjs';

describe('generatePublishHTML', () => {
  it('comes back for every line that starts like a block and holds nothing', () => {
    for (const line of ['## ', '# ', '- ', '* ', '1. ', '> ', '>', '```', '---', '|', '| |', '***bold*** first', '--- and text']) {
      expect(typeof generatePublishHTML(line, 'T')).toBe('string');
      expect(typeof generatePublishHTML(`before\n${line}\nafter`, 'T')).toBe('string');
    }
  });

  it('writes an empty heading and reads on', () => {
    const page = generatePublishHTML('## \ntext', 'T');
    expect(page).toContain('<h2></h2>');
    expect(page).toContain('<p>text</p>');
  });

  it('writes headings, lists and paragraphs as before', () => {
    const page = generatePublishHTML('# Title\n\ntext\n\n- a\n- b', 'T');
    expect(page).toContain('<h1>Title</h1>');
    expect(page).toContain('<p>text</p>');
    expect(page).toContain('<li>a</li>');
    expect(page).toContain('<li>b</li>');
  });

  // The converter of 1.3.0 never came back from the 270th of these. A
  // converter that hangs again makes this test never end.
  it('comes back for 5000 random notes made of the characters blocks start with', () => {
    for (const note of randomNotes(5000)) {
      expect(typeof generatePublishHTML(note, 'T')).toBe('string');
    }
  });
});
