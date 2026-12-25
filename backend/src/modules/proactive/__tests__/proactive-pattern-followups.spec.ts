import { describe, expect, it } from 'vitest';

import { beforePeriod } from '../providers/findings.provider.js';
import { missingPiece } from '../providers/readiness.provider.js';

/** The two follow-ups added on 2026-12-23: the missing piece and the heads-up before a period. */
describe('the missing piece', () => {
  const domain = (name: string) => name;
  it('asks only for what she can record, and only when nothing else is missing', () => {
    expect(missingPiece([{ of: 'input', input: 'sleep', needed: 1, have: 0 }], domain)).toBe('SLEEP');
    expect(missingPiece([{ of: 'cycles', input: null, needed: 3, have: 1 }], domain)).toBe('CYCLE');
    expect(missingPiece([], domain)).toBeNull();
  });
  it('never asks a woman for more symptoms, pain or episodes', () => {
    for (const input of ['symptoms', 'migraine-episodes', 'medications', 'laboratory-results', 'conditions']) {
      expect(missingPiece([{ of: 'input', input, needed: 1, have: 0 }], domain)).toBeNull();
      expect(missingPiece([{ of: 'input', input: 'sleep', needed: 1, have: 0 }, { of: 'events', input, needed: 3, have: 1 }], domain)).toBeNull();
    }
  });
});

describe('the pattern before a period', () => {
  const analysis = (over: object = {}, result: object = { stated: true, withEvent: 4 }, status = 'DONE') =>
    ({ analyses: [{ analysis: { type: 'recurrence', of: 'symptoms.headache', window: { daysBefore: 2, daysAfter: 2 }, ...over }, status, result }] });
  it('is read only from a recurrence whose own gate passed', () => {
    expect(beforePeriod(analysis())).toEqual({ of: 'symptoms.headache', daysBefore: 2, cycles: 4 });
    expect(beforePeriod(analysis({}, { stated: false, withEvent: 4 }))).toBeNull();
    expect(beforePeriod(analysis({}, { stated: true }, 'NOT_ENOUGH_DATA'))).toBeNull();
    expect(beforePeriod(analysis({ type: 'frequency' }))).toBeNull();
    expect(beforePeriod(analysis({ window: { daysBefore: 0, daysAfter: 2 } }))).toBeNull();
    expect(beforePeriod(null)).toBeNull();
  });
});
