import { describe, expect, it } from 'vitest';

import { isCalendarDay, readDateSuggestions, readRowHints } from '../extraction-hints.js';

const entry = { kind: 'COLLECTED', printed: '12 Mar 2026', date: '2026-03-12', readings: [], sourcePage: 1, evidence: 'Collected: 12 Mar 2026', note: null };

describe('extraction hints (M5.3 stage C)', () => {
  it('reads a well-formed date suggestion and an ambiguous one with both readings', () => {
    const ambiguous = { ...entry, kind: 'REPORTED', printed: '03/04/2026', date: null, readings: ['2026-03-04', '2026-04-03'] };
    expect(readDateSuggestions({ dates: [entry, ambiguous] })).toEqual([entry, ambiguous]);
  });

  it.each([
    ['an unknown kind', { ...entry, kind: 'BORN' }],
    ['a date that is not a calendar day', { ...entry, date: '2026-02-31' }],
    ['a date together with readings', { ...entry, readings: ['2026-03-04'] }],
    ['three readings', { ...entry, date: null, readings: ['2026-03-04', '2026-04-03', '2026-05-06'] }],
    ['no printed text', { ...entry, printed: '' }],
    ['a page of zero', { ...entry, sourcePage: 0 }],
    ['an over-long evidence line', { ...entry, evidence: 'x'.repeat(241) }],
  ])('drops %s, never repairs it', (_name, bad) => {
    expect(readDateSuggestions({ dates: [bad] })).toEqual([]);
  });

  it('keeps one suggestion per kind and ignores a service that sends none', () => {
    expect(readDateSuggestions({ dates: [entry, { ...entry, date: '2026-03-13' }] })).toHaveLength(1);
    expect(readDateSuggestions({})).toEqual([]);
    expect(readDateSuggestions(null)).toEqual([]);
    expect(readDateSuggestions({ dates: 'x' })).toEqual([]);
  });

  it('recognises only real calendar days', () => {
    expect(['2026-03-12', '2024-02-29'].every(isCalendarDay)).toBe(true);
    expect(['2026-02-29', '2026-13-01', '26-03-12', '2026-3-12', '1850-01-01', '2101-01-01', 7, null].some(isCalendarDay)).toBe(false);
  });

  it('reads a confidence level with reasons, and nothing from a malformed one', () => {
    expect(readRowHints({ confidence: 'HIGH', confidenceReasons: ['a', 'b'], readingNotes: ['n'] })).toEqual({ confidence: { level: 'HIGH', reasons: ['a', 'b'] }, notes: ['n'] });
    expect(readRowHints({ confidence: 'CERTAIN', confidenceReasons: ['a'] }).confidence).toBeNull();
    expect(readRowHints({ confidence: 'LOW', confidenceReasons: [1] }).confidence).toBeNull();
    expect(readRowHints({})).toEqual({ confidence: null, notes: [] });
    expect(readRowHints(undefined)).toEqual({ confidence: null, notes: [] });
  });
});
