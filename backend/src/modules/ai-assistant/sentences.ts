/**
 * An already-checked answer cut into sentences, so that it can be released and spoken one at a time (S1b B1). **The pieces joined give
 * back the answer exactly**: nothing is added, dropped or reordered, and every piece has a word in it. A sentence ends at `. ? ! ।` (and
 * `॥`) followed by a space or the end, or at a line break; a full stop inside a number (62.5), after an abbreviation (e.g. i.e. Dr.
 * mg.) or after a list number ("1.") does not end one; a very long sentence is cut at a comma or a space so that the voice can start.
 */
const MAX_LENGTH = 240;
const ABBREVIATIONS = new Set(['e.g', 'i.e', 'etc', 'vs', 'dr', 'mr', 'mrs', 'ms', 'approx', 'no', 'fig', 'st', 'mg', 'mcg', 'ml', 'kg', 'cm', 'mm', 'hr', 'hrs', 'min', 'al']);

function endsHere(text: string, index: number): boolean {
  const char = text[index];
  if (char === '\n') return true;
  if (!'.?!।॥'.includes(char)) return false;
  // swallow closing quotes and brackets after the mark
  let next = index + 1;
  while (next < text.length && ')"\'”’]'.includes(text[next])) next++;
  if (next < text.length && !/\s/u.test(text[next])) return false; // a mark inside a word or number (62.5, a.m)
  if (char === '.') {
    const before = text.slice(Math.max(0, index - 6), index).toLowerCase();
    const word = /([a-z.]+)$/u.exec(before)?.[1] ?? '';
    if (word && ABBREVIATIONS.has(word.replace(/^\.+/, ''))) return false;
    const lineStart = text.lastIndexOf('\n', index) + 1;
    if (/^\s*\d{1,2}$/u.test(text.slice(lineStart, index))) return false; // "1." of a numbered list
    if (/\b[A-Z]$/u.test(text.slice(Math.max(0, index - 2), index))) return false; // an initial: "A. Rao"
  }
  return true;
}

function cutLong(piece: string): string[] {
  const out: string[] = [];
  let rest = piece;
  while (rest.length > MAX_LENGTH) {
    const window = rest.slice(0, MAX_LENGTH);
    let cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '), window.lastIndexOf('، '), window.lastIndexOf(' – '));
    if (cut < MAX_LENGTH / 3) cut = window.lastIndexOf(' ');
    if (cut < MAX_LENGTH / 3) cut = MAX_LENGTH - 1;
    out.push(rest.slice(0, cut + 1));
    rest = rest.slice(cut + 1);
  }
  if (rest !== '') out.push(rest);
  return out;
}

export function splitSentences(text: string): string[] {
  const pieces: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (!endsHere(text, i)) continue;
    let end = i + 1;
    while (end < text.length && ')"\'”’]'.includes(text[end])) end++;
    while (end < text.length && /[ \t\r\n]/u.test(text[end]) && text[end - 1] !== '\n') end++; // the spaces after the mark stay with it
    pieces.push(text.slice(start, end));
    start = end;
    i = end - 1;
  }
  if (start < text.length) pieces.push(text.slice(start));
  // a piece with nothing to say (only spaces, line breaks or marks) is joined to its neighbour: the pieces still add up to the text
  const merged: string[] = [];
  let carry = '';
  for (const piece of pieces) {
    if (!/[\p{L}\p{N}]/u.test(piece)) {
      if (merged.length > 0) merged[merged.length - 1] += piece;
      else carry += piece;
      continue;
    }
    merged.push(carry + piece);
    carry = '';
  }
  if (merged.length === 0 && carry !== '') merged.push(carry);
  return merged.flatMap(cutLong);
}
