import { describe, expect, it } from 'vitest';

import { PartialDate, parsePartialDate, DATE_PRECISIONS } from '../../health-records/partial-date.js';
import { calendarDayOf, cycleDayCounter, type RecordedStart } from '../cycle-day.js';

const starts: RecordedStart[] = [
  { recordId: 'b', start: '2026-02-26' },
  { recordId: 'a', start: '2026-01-29' },
  { recordId: 'c', start: '2026-03-30' },
];
const count = (extra: Partial<{ today: string; pregnancyOngoing: boolean }> = {}, records = starts) =>
  cycleDayCounter(records, { today: '2026-12-31', pregnancyOngoing: false, ...extra });

describe('cycle day (golden cases)', () => {
  it('counts from the latest recorded start on or before the date, the start itself being day 1', () => {
    const day = count();
    expect(day('2026-01-29')).toEqual({ cycleDay: 1, periodRecordId: 'a', periodStart: '2026-01-29', cycleComplete: true, reason: null });
    expect(day('2026-02-25')).toMatchObject({ cycleDay: 28, periodRecordId: 'a' });
    expect(day('2026-02-26')).toMatchObject({ cycleDay: 1, periodRecordId: 'b' });
    expect(day('2026-03-29')).toMatchObject({ cycleDay: 32, periodRecordId: 'b', cycleComplete: true });
    expect(day('2026-03-30')).toMatchObject({ cycleDay: 1, periodRecordId: 'c', cycleComplete: false });
  });

  it('counts across a leap day and a year end', () => {
    const day = count({}, [{ recordId: 'x', start: '2024-02-28' }, { recordId: 'y', start: '2024-12-31' }]);
    expect(day('2024-03-01').cycleDay).toBe(3);
    expect(count({ today: '2025-12-31' }, [{ recordId: 'y', start: '2024-12-31' }])('2025-01-01').cycleDay).toBe(2);
  });

  it('keeps counting through a long gap, with no cap and no guess', () => {
    expect(count()('2026-07-30')).toMatchObject({ cycleDay: 123, periodRecordId: 'c', cycleComplete: false });
  });

  it('gives no number, with the reason, when there is none', () => {
    expect(count()('2026-01-28')).toMatchObject({ cycleDay: null, reason: 'BEFORE_FIRST_RECORDED_PERIOD' });
    expect(count()(null)).toMatchObject({ cycleDay: null, reason: 'DATE_NOT_A_DAY' });
    expect(count({}, [])('2026-01-28').reason).toBe('BEFORE_FIRST_RECORDED_PERIOD');
    expect(count({ today: '2026-04-02' })('2026-04-03')).toMatchObject({ cycleDay: null, reason: 'AFTER_TODAY' });
    expect(count({ today: '2026-04-02' })('2026-04-02').cycleDay).toBe(4);
  });

  it('during an ongoing pregnancy gives no day in the open cycle and keeps earlier cycles', () => {
    const day = count({ pregnancyOngoing: true });
    expect(day('2026-03-30')).toMatchObject({ cycleDay: null, reason: 'PREGNANCY_ONGOING' });
    expect(day('2026-05-01')).toMatchObject({ cycleDay: null, reason: 'PREGNANCY_ONGOING' });
    expect(day('2026-03-29')).toMatchObject({ cycleDay: 32, cycleComplete: true });
  });

  it('ignores a period dated after her today: it completes no cycle and lifts no pregnancy rule', () => {
    const future = [...starts, { recordId: 'f', start: '2026-09-01' }];
    expect(count({ today: '2026-04-02' }, future)('2026-04-02')).toMatchObject({ cycleDay: 4, periodRecordId: 'c', cycleComplete: false });
    expect(count({ today: '2026-04-02', pregnancyOngoing: true }, future)('2026-04-02')).toMatchObject({ cycleDay: null, reason: 'PREGNANCY_ONGOING' });
    expect(count({ today: '2026-04-02' }, [{ recordId: 'f', start: '2026-09-01' }])('2026-04-02').reason).toBe('BEFORE_FIRST_RECORDED_PERIOD');
  });

  it('counts a period that starts today', () => {
    expect(count({ today: '2026-03-30' })('2026-03-30')).toMatchObject({ cycleDay: 1, periodRecordId: 'c' });
  });

  it('follows a correction or deletion at the next read', () => {
    expect(count({}, starts.filter((item) => item.recordId !== 'b'))('2026-03-01')).toMatchObject({ cycleDay: 32, periodRecordId: 'a' });
    expect(count({}, starts.map((item) => (item.recordId === 'b' ? { ...item, start: '2026-03-02' } : item)))('2026-03-01')).toMatchObject({ cycleDay: 32, periodRecordId: 'a' });
  });

  it('counts two records with the same start once, whatever their order', () => {
    const twice: RecordedStart[] = [{ recordId: 'z', start: '2026-02-01' }, { recordId: 'm', start: '2026-02-01' }];
    for (const records of [twice, [...twice].reverse()]) {
      expect(count({}, records)('2026-02-03')).toMatchObject({ cycleDay: 3, periodRecordId: 'm', cycleComplete: false });
    }
  });
});

describe('cycle day (properties over seeded random histories)', () => {
  const iso = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
  const base = Date.parse('2023-01-01T00:00:00Z') / 86_400_000;
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };

  it('equals a naive day-by-day count, does not depend on record order, and earlier days ignore later periods', () => {
    for (let history = 0; history < 200; history += 1) {
      const records = Array.from({ length: random(12) }, (_v, index) => ({ recordId: `r${index}`, start: iso(base + random(500)) }));
      const startDays = new Set(records.map((item) => item.start));
      const day = count({ today: iso(base + 2000) }, records);
      const shuffled = count({ today: iso(base + 2000) }, [...records].sort(() => random(3) - 1));

      // naive reference: walk every day, resetting the counter on a recorded start
      let counter: number | null = null;
      for (let n = base - 5; n < base + 520; n += 1) {
        const date = iso(n);
        counter = startDays.has(date) ? 1 : counter === null ? null : counter + 1;
        const got = day(date);
        expect(got.cycleDay, `${history} ${date}`).toBe(counter);
        expect(shuffled(date)).toEqual(got);
      }

      const later = count({ today: iso(base + 2000) }, [...records, { recordId: 'later', start: iso(base + 900) }]);
      const probe = iso(base + random(520));
      expect(later(probe).cycleDay).toBe(day(probe).cycleDay);
    }
  });
});

describe('the calendar day of a recorded date', () => {
  const parse = (value: string | null, precision: (typeof DATE_PRECISIONS)[number], timeZone?: string) =>
    parsePartialDate({ value, precision, ...(timeZone ? { timeZone } : {}) }, { allowed: DATE_PRECISIONS, preferenceTimeZone: null, refuseFuture: false });

  it('is the day itself, and nothing for a month, a year, an unknown or a missing date', () => {
    expect(calendarDayOf(parse('2026-03-01', 'DAY'), 'Pacific/Kiritimati')).toBe('2026-03-01');
    for (const date of [parse('2026-03', 'MONTH'), parse('2026', 'YEAR'), parse(null, 'UNKNOWN'), null]) expect(calendarDayOf(date, 'Asia/Kolkata')).toBeNull();
  });

  it('places an exact time in the zone it was captured in, before her preference, before UTC', () => {
    // 20:00 UTC on 1 March is already 2 March in India
    const instant = Date.parse('2026-03-01T20:00:00Z');
    expect(calendarDayOf(PartialDate.instant(instant, 'Asia/Kolkata', 'REQUEST'), 'America/Los_Angeles')).toBe('2026-03-02');
    expect(calendarDayOf(PartialDate.instant(instant, null, 'NOT_CAPTURED'), 'Asia/Kolkata')).toBe('2026-03-02');
    expect(calendarDayOf(PartialDate.instant(instant, null, 'NOT_CAPTURED'), null)).toBe('2026-03-01');
    expect(calendarDayOf(PartialDate.instant(instant, null, 'NOT_CAPTURED'), 'Mars/Olympus')).toBe('2026-03-01');
    expect(calendarDayOf(PartialDate.instant(Date.parse('2026-03-02T03:00:00Z'), 'America/Los_Angeles', 'REQUEST'), null)).toBe('2026-03-01');
  });
});
