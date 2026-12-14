// The note preview's block parser: it cuts a note into headings, lists,
// tables, code blocks and paragraphs. It lives apart from
// components/MarkdownPreview.tsx, which draws the blocks, so that it can be
// run and tested without a phone.

export type BlockNode =
  | { type: 'heading'; level: number; text: string; line: number }
  | { type: 'paragraph'; text: string; line: number }
  | { type: 'code_block'; language: string; code: string; line: number }
  | { type: 'blockquote'; lines: string[]; line: number }
  | { type: 'callout'; kind: string; title: string; fold: '+' | '-' | null; lines: string[]; line: number }
  | { type: 'hr'; line: number }
  | { type: 'ul'; items: { text: string; checked: boolean | null }[]; line: number }
  | { type: 'ol'; items: { text: string; num: number }[]; line: number }
  | { type: 'table'; headers: string[]; alignments: string[]; rows: string[][]; line: number }
  | { type: 'math_block'; code: string; line: number }
  | { type: 'toc'; line: number }
  | { type: 'embed'; name: string; line: number }
  | { type: 'footnote_def'; id: string; text: string; line: number }
  | { type: 'definition_list'; items: { term: string; definition: string }[]; line: number };

export function parseBlocks(content: string): BlockNode[] {
  const lines = content.split('\n');
  const blocks: BlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Empty line
    if (line.trim() === '') {
      i++;
      continue;
    }

    // Code block (fenced)
    if (line.trimStart().startsWith('```')) {
      const indent = line.indexOf('`');
      const lang = line.trim().substring(3).trim();
      const codeLines: string[] = [];
      const startLine = i;
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      blocks.push({ type: 'code_block', language: lang, code: codeLines.join('\n'), line: startLine });
      continue;
    }

    // Math block ($$)
    if (line.trim() === '$$') {
      const codeLines: string[] = [];
      const startLine = i;
      i++;
      while (i < lines.length && lines[i].trim() !== '$$') {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing $$
      blocks.push({ type: 'math_block', code: codeLines.join('\n'), line: startLine });
      continue;
    }

    // File embed block ![[name]]
    const embedMatch = line.trim().match(/^!\[\[(.+?)\]\]$/);
    if (embedMatch) {
      blocks.push({ type: 'embed', name: embedMatch[1], line: i });
      i++;
      continue;
    }

    // TOC
    if (line.trim() === '[TOC]') {
      blocks.push({ type: 'toc', line: i });
      i++;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2],
        line: i,
      });
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(\*{3,}|-{3,}|_{3,})\s*$/.test(line.trim())) {
      blocks.push({ type: 'hr', line: i });
      i++;
      continue;
    }

    // Table
    if (i + 1 < lines.length && /^\|(.+)\|$/.test(line.trim()) && /^\|[\s\-:|]+\|$/.test(lines[i + 1].trim())) {
      const headers = line.trim().slice(1, -1).split('|').map((h) => h.trim());
      const alignRow = lines[i + 1].trim().slice(1, -1).split('|').map((a) => a.trim());
      const alignments = alignRow.map((a) => {
        if (a.startsWith(':') && a.endsWith(':')) return 'center';
        if (a.endsWith(':')) return 'right';
        return 'left';
      });
      const rows: string[][] = [];
      const startLine = i;
      i += 2;
      while (i < lines.length && /^\|(.+)\|$/.test(lines[i].trim())) {
        rows.push(lines[i].trim().slice(1, -1).split('|').map((c) => c.trim()));
        i++;
      }
      blocks.push({ type: 'table', headers, alignments, rows, line: startLine });
      continue;
    }

    // Callout: `> [!type]`, a `+` or `-` straight after it for one that can be
    // folded, then the title. The desktop reads the header the same way
    // (CALLOUT_HEADER in desktop/src/components/markdown/callout-folds.ts).
    const calloutMatch = line.match(/^>\s*\[!(\w+)\]([+-])?\s*(.*)$/);
    if (calloutMatch) {
      const kind = calloutMatch[1].toLowerCase();
      const fold = (calloutMatch[2] as '+' | '-' | undefined) ?? null;
      const title = calloutMatch[3] || kind.charAt(0).toUpperCase() + kind.slice(1);
      const contentLines: string[] = [];
      const startLine = i;
      i++;
      while (i < lines.length && lines[i].startsWith('>')) {
        contentLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'callout', kind, title, fold, lines: contentLines, line: startLine });
      continue;
    }

    // Blockquote
    if (line.startsWith('>')) {
      const quoteLines: string[] = [];
      const startLine = i;
      while (i < lines.length && lines[i].startsWith('>')) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines, line: startLine });
      continue;
    }

    // Unordered list / Task list
    if (/^[\s]*[-*+]\s/.test(line)) {
      const items: { text: string; checked: boolean | null }[] = [];
      const startLine = i;
      while (i < lines.length && /^[\s]*[-*+]\s/.test(lines[i])) {
        const itemText = lines[i].replace(/^[\s]*[-*+]\s/, '');
        // Task list
        const taskMatch = itemText.match(/^\[([ xX])\]\s(.*)$/);
        if (taskMatch) {
          items.push({ text: taskMatch[2], checked: taskMatch[1] !== ' ' });
        } else {
          items.push({ text: itemText, checked: null });
        }
        i++;
      }
      blocks.push({ type: 'ul', items, line: startLine });
      continue;
    }

    // Ordered list
    if (/^[\s]*\d+[.)]\s/.test(line)) {
      const items: { text: string; num: number }[] = [];
      const startLine = i;
      while (i < lines.length && /^[\s]*\d+[.)]\s/.test(lines[i])) {
        const match = lines[i].match(/^[\s]*(\d+)[.)]\s(.*)$/);
        if (match) {
          items.push({ num: parseInt(match[1], 10), text: match[2] });
        }
        i++;
      }
      blocks.push({ type: 'ol', items, line: startLine });
      continue;
    }

    // Footnote definition [^id]: text
    const fnMatch = line.match(/^\[\^(\w+)\]:\s*(.+)$/);
    if (fnMatch) {
      blocks.push({ type: 'footnote_def', id: fnMatch[1], text: fnMatch[2], line: i });
      i++;
      continue;
    }

    // Definition list: Term followed by : Definition
    if (i + 1 < lines.length && lines[i + 1].match(/^:\s+/)) {
      const items: { term: string; definition: string }[] = [];
      const startLine = i;
      while (i < lines.length) {
        const term = lines[i];
        if (i + 1 >= lines.length || !lines[i + 1].match(/^:\s+/)) break;
        i++;
        const def = lines[i].replace(/^:\s+/, '');
        items.push({ term, definition: def });
        i++;
      }
      if (items.length > 0) {
        blocks.push({ type: 'definition_list', items, line: startLine });
        continue;
      }
    }

    // Paragraph (collect contiguous non-empty lines). No block above took
    // this line, so it is text whatever it starts with, and it is taken
    // before the test below is asked. That test only knows how a block
    // starts, not whether one follows: asked about this line too, it refused
    // "| not a table", "***bold*** first", "--- and text" and "## " with
    // nothing behind it, no line was taken, and the same line was looked at
    // again for ever.
    const startLine = i;
    const paraLines: string[] = [lines[i]];
    i++;
    while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,6}\s|```|>|\*{3,}|-{3,}|_{3,}|[-*+]\s|\d+[.)]\s|\|)/.test(lines[i]) && lines[i].trim() !== '$$') {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join('\n'), line: startLine });
  }

  return blocks;
}
