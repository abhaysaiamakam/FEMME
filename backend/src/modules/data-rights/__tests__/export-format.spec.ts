import { describe, expect, it } from 'vitest';

import { csvCell, csvLine } from '../export/export-format.js';

describe('export CSV cells (M2.7)', () => {
  it('neutralises every start a spreadsheet would run, and leaves numbers as numbers', () => {
    for (const text of ['=1+1', '+cmd', '-cmd', '@SUM(A1)', '\tx', '\rx']) {
      expect(csvCell(text).replace(/^"/, ''), JSON.stringify(text)).toMatch(/^'/);
    }
    for (const [value, written] of [['-12.5', '-12.5'], ['+3', '"\'+3"'], [-4, '-4'], [60.1234, '60.1234'], ['plain', 'plain'], [true, 'true']] as const) {
      expect(csvCell(value)).toBe(written);
    }
  });

  it('quotes separators and line breaks, writes nothing for no value, and objects as JSON', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "x"')).toBe('"say ""x"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
    expect(csvLine(['a', null, 2])).toBe('a,,2\r\n');
  });
});
