// Notes made of the characters a block starts with, for tests that only ask
// that a parser comes back. A fixed seed gives the same notes on every run,
// so a note that fails can be found again.
const PIECES = [
  '#', '|', '-', '*', '_', '>', '$', '`', '1', '2', '0', '.', ')', ' ', ' ', '\t',
  'a', 'b', '[', ']', '(', '!', '=', '~', '^', ':', '+', '<', '\\', 'x',
];

export function randomNotes(count, seed = 1) {
  let state = seed >>> 0;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const line = () => {
    let text = '';
    const length = Math.floor(next() * 12);
    for (let i = 0; i < length; i++) text += PIECES[Math.floor(next() * PIECES.length)];
    return text;
  };
  const notes = [];
  for (let n = 0; n < count; n++) {
    const lines = [];
    const length = 1 + Math.floor(next() * 6);
    for (let i = 0; i < length; i++) lines.push(line());
    notes.push(lines.join('\n'));
  }
  return notes;
}
