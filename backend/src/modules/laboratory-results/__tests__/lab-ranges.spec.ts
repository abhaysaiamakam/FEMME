import { describe, expect, it } from 'vitest';

import { parsePrintedRange, positionInRange } from '../lab-ranges.js';

describe('reading a printed range (M5.5 stage B)', () => {
  it.each([
    ['12.0 - 15.0', { low: '12.0', high: '15.0', lowExclusive: false, highExclusive: false }],
    ['0.4–4.0', { low: '0.4', high: '4.0', lowExclusive: false, highExclusive: false }],
    ['4000 to 11000', { low: '4000', high: '11000', lowExclusive: false, highExclusive: false }],
    ['1,5 - 4,5', { low: '1.5', high: '4.5', lowExclusive: false, highExclusive: false }],
    ['<5', { low: null, high: '5', lowExclusive: false, highExclusive: true }],
    ['Up to 34', { low: null, high: '34', lowExclusive: false, highExclusive: false }],
    ['>40', { low: '40', high: null, lowExclusive: true, highExclusive: false }],
    ['>= 30', { low: '30', high: null, lowExclusive: false, highExclusive: false }],
  ])('reads %j', (text, range) => {
    expect(parsePrintedRange(text)).toEqual(range);
  });

  it.each(['Negative', 'see note', '15 - 12', '12 - ', 'Adult: 12-15; child: 11-14', '', null, 'x'.repeat(70)])('does not read %j', (text) => {
    expect(parsePrintedRange(text as string | null)).toBeNull();
  });

  it('says where a value falls against its own range, and nothing when either is not a plain number', () => {
    const range = parsePrintedRange('12.0 - 15.0');
    expect([positionInRange('11.9', range), positionInRange('12', range), positionInRange('15.0', range), positionInRange('15.1', range)]).toEqual(['BELOW', 'WITHIN', 'WITHIN', 'ABOVE']);
    expect([positionInRange('5', parsePrintedRange('<5')), positionInRange('4.9', parsePrintedRange('<5'))]).toEqual(['ABOVE', 'WITHIN']);
    expect([positionInRange('40', parsePrintedRange('>40')), positionInRange('40.1', parsePrintedRange('>40'))]).toEqual(['BELOW', 'WITHIN']);
    expect([positionInRange('Negative', range), positionInRange(null, range), positionInRange('13', null)]).toEqual(['NOT_READ', 'NOT_READ', 'NOT_READ']);
  });
});
