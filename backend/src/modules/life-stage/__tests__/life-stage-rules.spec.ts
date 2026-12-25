import { describe, expect, it } from 'vitest';

import { chronologyProblem, datedNeighbours, effectiveEnds, isConsistent, type StageRow } from '../life-stage-rules.js';

const rows = (...days: Array<string | null>): StageRow[] => days.map((effectiveOn, index) => ({ position: index + 1, effectiveOn }));

describe('life-stage chronology (M12.1, AC5, AC7a)', () => {
  it('finds the nearest dated rows either side and skips rows without a day', () => {
    const history = rows('2026-01-01', null, null, '2026-03-01', null);
    expect(datedNeighbours(history, 3)).toEqual({ before: '2026-01-01', after: '2026-03-01' });
    expect(datedNeighbours(history, 1)).toEqual({ before: null, after: '2026-03-01' });
    expect(datedNeighbours(history, 5)).toEqual({ before: '2026-03-01', after: null });
  });

  it('accepts a day between the neighbours, and the same day as either', () => {
    const history = rows('2026-01-01', '2026-02-01', '2026-03-01');
    expect(chronologyProblem(history, 2, '2026-01-15')).toBeNull();
    expect(chronologyProblem(history, 2, '2026-01-01')).toBeNull();
    expect(chronologyProblem(history, 2, '2026-03-01')).toBeNull();
  });

  it('refuses a day before the earlier row (reversed) and after the later row (reversed, so overlapping)', () => {
    const history = rows('2026-01-01', '2026-02-01', '2026-03-01');
    expect(chronologyProblem(history, 2, '2025-12-31')).toBe('BEFORE_EARLIER_STAGE');
    expect(chronologyProblem(history, 2, '2026-03-02')).toBe('AFTER_LATER_STAGE');
  });

  it.each([
    ['first row', 1, '2026-02-02', 'AFTER_LATER_STAGE'],
    ['last row', 3, '2026-01-31', 'BEFORE_EARLIER_STAGE'],
  ] as const)('checks the %s against its only neighbour', (_name, position, day, problem) => {
    expect(chronologyProblem(rows('2026-01-01', '2026-02-01', '2026-03-01'), position, '2026-04-01') === null).toBe(position === 3);
    expect(chronologyProblem(rows('2026-01-01', '2026-02-01', '2026-03-01'), position, day)).toBe(problem);
  });

  it('compares with the nearest dated row across rows that have no day', () => {
    const history = rows('2026-01-10', null, null, '2026-02-10');
    expect(chronologyProblem(history, 2, '2026-01-09')).toBe('BEFORE_EARLIER_STAGE');
    expect(chronologyProblem(history, 3, '2026-02-11')).toBe('AFTER_LATER_STAGE');
    expect(chronologyProblem(history, 3, '2026-01-20')).toBeNull();
  });

  it('has nothing to compare when the day is taken away, or when no other row has a day', () => {
    expect(chronologyProblem(rows('2026-01-01', '2026-02-01'), 1, null)).toBeNull();
    expect(chronologyProblem(rows(null, null, null), 2, '2026-05-05')).toBeNull();
    expect(chronologyProblem([], 1, '2026-05-05')).toBeNull();
  });

  it('checks a new row, one position past the last, against the earlier rows only', () => {
    const history = rows('2026-01-01', null, '2026-02-01');
    expect(chronologyProblem(history, 4, '2026-02-01')).toBeNull();
    expect(chronologyProblem(history, 4, '2026-01-31')).toBe('BEFORE_EARLIER_STAGE');
  });

  it('reads each effective end from the next dated row, and none for a row without a day', () => {
    const ends = effectiveEnds(rows('2026-01-01', null, '2026-02-01', '2026-03-01'));
    expect([...ends.entries()]).toEqual([[1, '2026-02-01'], [2, null], [3, '2026-03-01'], [4, null]]);
  });

  it('recognises a consistent history and a reversed one', () => {
    expect(isConsistent(rows('2026-01-01', null, '2026-01-01', '2026-02-01'))).toBe(true);
    expect(isConsistent(rows('2026-02-01', null, '2026-01-01'))).toBe(false);
  });
});
