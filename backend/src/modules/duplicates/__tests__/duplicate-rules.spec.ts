import { describe, expect, it } from 'vitest';

import { HEALTH_RECORD_TABLES } from '../../health-records/health-record-registry.js';
import { DUPLICATE_RULES, DUPLICATE_SETTINGS, DUPLICATE_TYPES, MAX_COMPARISONS, NOT_CHECKED, findPairs, pagePairs, isPossibleDuplicate, text, type MatchItem } from '../duplicate-rules.js';

const item = (id: string, from: number, to = from, over: Partial<MatchItem> = {}): MatchItem => ({ id, keys: ['k'], from, to, details: {}, facts: {}, ...over });
const period = (id: string, start: number, end = start) => item(id, start, Math.max(end, start + DUPLICATE_SETTINGS.periodStartGapDays), { keys: ['period'] });
const ids = (result: ReturnType<typeof findPairs>) => result.pairs.map((pair) => `${pair.first.id}~${pair.second.id}`);

describe('duplicate rules, version 1 (M2.4)', () => {
  it('covers every health-record table by a rule or a written reason, never both', () => {
    const checked = Object.values(DUPLICATE_RULES).map((rule) => rule.table);
    const skipped = Object.keys(NOT_CHECKED);
    expect([...checked, ...skipped].sort()).toEqual(HEALTH_RECORD_TABLES.map((entry) => entry.table).sort());
    expect(checked.filter((table) => skipped.includes(table))).toEqual([]);
    expect(Object.keys(DUPLICATE_RULES).sort()).toEqual([...DUPLICATE_TYPES].sort());
    for (const reason of Object.values(NOT_CHECKED)) expect(reason.length).toBeGreaterThan(10);
  });

  it('keeps the approved settings', () => {
    expect(DUPLICATE_SETTINGS).toEqual({ periodStartGapDays: 7, measurementMinutes: 10, symptomMinutes: 10, activityStartMinutes: 15 });
  });

  it('offers periods that overlap or start at most 7 days apart, and no others', () => {
    expect(ids(findPairs('PERIOD', [period('a', 0, 4), period('b', 7)]))).toEqual(['a~b']);
    expect(ids(findPairs('PERIOD', [period('a', 0, 4), period('b', 8)]))).toEqual([]);
    // a long period overlapping a start more than 7 days later
    expect(ids(findPairs('PERIOD', [period('a', 0, 12), period('b', 12)]))).toEqual(['a~b']);
    expect(ids(findPairs('PERIOD', [period('a', 0, 11), period('b', 12)]))).toEqual([]);
  });

  it('ignores differing details for periods only', () => {
    const a = item('a', 0, 0, { details: { x: '1' }, facts: { code: null, name: 'n' } });
    const b = item('b', 0, 0, { details: { x: '2' }, facts: { code: null, name: 'n' } });
    expect(isPossibleDuplicate('PERIOD', a, b)).toBe(true);
    expect(isPossibleDuplicate('ALLERGY', a, b)).toBe(false);
    expect(isPossibleDuplicate('ALLERGY', a, { ...b, details: { x: null } })).toBe(true);
    expect(isPossibleDuplicate('ALLERGY', { ...a, details: { x: null } }, b)).toBe(true);
  });

  it('never pairs a record with itself, across groups or outside the span', () => {
    expect(isPossibleDuplicate('PERIOD', period('a', 0), period('a', 0))).toBe(false);
    expect(isPossibleDuplicate('PERIOD', period('a', 0), { ...period('b', 0), keys: ['other'] })).toBe(false);
    expect(isPossibleDuplicate('PERIOD', period('a', 0), period('b', 30))).toBe(false);
  });

  it('lists each pair once, newest first, in an order that does not depend on the order read', () => {
    const items = [item('c', 5, 5, { keys: ['x', 'y'] }), item('a', 1, 1, { keys: ['x', 'y'] }), item('d', 5, 5, { keys: ['x', 'y'] }), item('b', 1, 1, { keys: ['x', 'y'] })];
    const rows = items.map((value) => ({ ...value, facts: {} }));
    const forward = ids(findPairs('PERIOD', rows.map((row) => ({ ...row }))));
    expect(forward).toEqual(['c~d', 'a~b']);
    expect(ids(findPairs('PERIOD', rows.map((row) => ({ ...row })).reverse()))).toEqual(forward);
  });

  it('says when there was too much to compare', () => {
    const many = Array.from({ length: MAX_COMPARISONS + 2 }, (_v, i) => period(`r${String(i).padStart(3, '0')}`, 0));
    expect(findPairs('PERIOD', many).truncated).toBe(true);
    expect(findPairs('PERIOD', many.slice(0, MAX_COMPARISONS + 1)).truncated).toBe(false);
  });

  it('compares text without case, width or spacing', () => {
    expect(text('  Ｓynthetic   NAME ')).toBe('synthetic name');
    expect(text('   ')).toBeNull();
    expect(text(null)).toBeNull();
  });
});

describe('one page of pairs (M2.4 stage D)', () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const items = (count: number): MatchItem[] =>
    Array.from({ length: count }, (_value, index) => {
      const day = random(12);
      // some records share two grouping keys, so a pair can be met twice
      const keys = random(3) === 0 ? ['name:a', 'code:a'] : [random(2) === 0 ? 'name:a' : 'name:b'];
      return { id: `r${String(index).padStart(3, '0')}`, keys, from: day, to: day + random(3), details: {}, facts: {} };
    });

  it('is the same as filtering and slicing the whole list, for every page, filter and cursor', () => {
    let pagesCompared = 0;
    for (let round = 0; round < 60; round += 1) {
      const records = items(2 + random(round < 55 ? 40 : 160));
      const whole = findPairs('PERIOD', records);
      const open = (pair: { first: MatchItem; second: MatchItem }) => (pair.first.from + pair.second.from + pair.first.id.length) % (2 + (round % 3)) !== 0;
      const key = (pair: { first: MatchItem; second: MatchItem }) => `${pair.first.id}~${pair.second.id}`;
      const limit = 1 + random(7);
      for (const cursor of [undefined, ...whole.pairs.map(key)]) {
        const start = cursor === undefined ? 0 : whole.pairs.findIndex((pair) => key(pair) === cursor) + 1;
        const expected = whole.pairs.slice(start).filter(open);
        const page = pagePairs('PERIOD', records, { limit, cursor, isOpen: open });
        expect(page.pairs.map(key)).toEqual(expected.slice(0, limit).map(key));
        expect(page.more).toBe(expected.length > limit);
        expect(page.truncated).toBe(whole.truncated);
        expect(page.cursorFound).toBe(true);
        pagesCompared += 1;
      }
    }
    expect(pagesCompared).toBeGreaterThan(1000);
  });

  it('says when there was too much to compare completely, on every page', () => {
    const records = Array.from({ length: MAX_COMPARISONS + 5 }, (_value, index) => item(`r${String(index).padStart(3, '0')}`, 1));
    const first = pagePairs('PERIOD', records, { limit: 3, isOpen: () => true });
    expect(first.truncated).toBe(true);
    expect(first.pairs).toHaveLength(3);
    expect(pagePairs('PERIOD', records, { limit: 3, cursor: `${first.pairs[2].first.id}~${first.pairs[2].second.id}`, isOpen: () => true }).truncated).toBe(true);
  });

  it('says when a cursor names no pair', () => {
    const records: MatchItem[] = [1, 2, 3].map((n) => ({ id: `r${n}`, keys: ['k'], from: n * 100, to: n * 100, details: {}, facts: {} }));
    for (const cursor of ['x', 'r1~r2', 'r1~missing', '']) expect(pagePairs('PERIOD', records, { limit: 5, cursor, isOpen: () => true }).cursorFound).toBe(false);
  });
});

