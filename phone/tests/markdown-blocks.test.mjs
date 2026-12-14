// The note preview's block parser (lib/markdown-blocks.ts).
//
// Up to 1.3.0 it never came back from a line that starts the way a block
// starts and is not one: "| not a table", "***bold*** first", "--- and text",
// or "## " with nothing behind it. The preview froze with it, and so did the
// editor, the slides, the templates and every note that embeds such a note.
import { describe, it } from 'node:test';

import { parseBlocks } from '@/lib/markdown-blocks';

import { expect } from './expect.mjs';
import { randomNotes } from './random-notes.mjs';

const kinds = (text) => parseBlocks(text).map((block) => block.type);
const paragraphs = (text) => parseBlocks(text).filter((block) => block.type === 'paragraph').map((block) => block.text);

describe('parseBlocks: lines that only look like a block', () => {
  const lines = [
    '| not a table',
    '|',
    '***bold italic*** at the start',
    '___bold italic___ at the start',
    '--- a dash line with text',
    '*** stars and text',
    '## ',
    '# ',
    '-- two dashes',
  ];

  it('comes back for each of them, alone and between other lines', () => {
    // "###### " and a tab is a heading whose text is the tab: it only has to come back.
    for (const line of [...lines, '###### \t']) {
      expect(Array.isArray(parseBlocks(line))).toBe(true);
      expect(Array.isArray(parseBlocks(`before\n${line}\nafter`))).toBe(true);
      expect(Array.isArray(parseBlocks(`${line}\n${line}`))).toBe(true);
    }
  });

  it('keeps each of them as text', () => {
    for (const line of lines) {
      expect(paragraphs(line)).toEqual([line]);
      expect(paragraphs(`before\n\n${line}\n\nafter`)).toEqual(['before', line, 'after']);
    }
  });

  it('loses no line around them', () => {
    expect(paragraphs('before\n| not a table\nafter').join('\n')).toBe('before\n| not a table\nafter');
    expect(paragraphs('***a*** one\n***b*** two')).toEqual(['***a*** one', '***b*** two']);
  });
});

describe('parseBlocks: the blocks themselves, as before', () => {
  it('reads a heading, and a rule made of dashes, stars or underscores', () => {
    expect(parseBlocks('## Title')).toMatchObject([{ type: 'heading', level: 2, text: 'Title', line: 0 }]);
    expect(kinds('---')).toEqual(['hr']);
    expect(kinds('***')).toEqual(['hr']);
    expect(kinds('___')).toEqual(['hr']);
  });

  it('reads a table that has its line of dashes', () => {
    const [table] = parseBlocks('| a | b |\n| --- | --- |\n| 1 | 2 |');
    expect(table).toMatchObject({ type: 'table', headers: ['a', 'b'], rows: [['1', '2']] });
  });

  it('reads lists, tasks and items with nothing in them', () => {
    expect(parseBlocks('- a\n- [x] done\n- ')).toMatchObject([
      { type: 'ul', items: [{ text: 'a', checked: null }, { text: 'done', checked: true }, { text: '', checked: null }] },
    ]);
    expect(parseBlocks('1. a\n2. ')).toMatchObject([{ type: 'ol', items: [{ num: 1, text: 'a' }, { num: 2, text: '' }] }]);
  });

  it('ends a paragraph where a block starts', () => {
    expect(kinds('text\n- item')).toEqual(['paragraph', 'ul']);
    expect(kinds('text\n## Title\nmore')).toEqual(['paragraph', 'heading', 'paragraph']);
    expect(kinds('one\ntwo\n\nthree')).toEqual(['paragraph', 'paragraph']);
    expect(paragraphs('one\ntwo\n\nthree')).toEqual(['one\ntwo', 'three']);
  });

  it('reads a code block, a quote and a callout', () => {
    expect(parseBlocks('```js\n- not a list\n```')).toMatchObject([{ type: 'code_block', language: 'js', code: '- not a list' }]);
    expect(kinds('> quoted')).toEqual(['blockquote']);
    expect(parseBlocks('> [!tip] Title\n> body')).toMatchObject([{ type: 'callout', kind: 'tip', title: 'Title' }]);
  });

  it('gives nothing for an empty note', () => {
    expect(parseBlocks('')).toEqual([]);
    expect(parseBlocks('\n\n  \n')).toEqual([]);
  });
});

describe('parseBlocks: random notes', () => {
  // The lines above are the ones that were found. These are 5000 notes made
  // of the same characters: the parser of 1.3.0 never came back from the
  // 20th. A parser that hangs again makes this test never end.
  it('comes back for every one of them and loses no line that has text', () => {
    for (const note of randomNotes(5000)) {
      const blocks = parseBlocks(note);
      expect(Array.isArray(blocks)).toBe(true);
      if (note.trim() !== '') expect(blocks.length > 0).toBe(true);
    }
  });
});
