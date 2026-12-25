import { describe, expect, it } from 'vitest';

import {
  PartialDate,
  PartialDateError,
  fromColumns,
  normalizeTimeZone,
  offsetMinutesAt,
  parsePartialDate,
  toColumns,
  type DatePrecision,
} from '../partial-date.js';

const ALL: DatePrecision[] = ['DATETIME', 'DAY', 'MONTH', 'YEAR', 'UNKNOWN'];
const NOW = new Date('2026-12-05T12:00:00.000Z');
const parse = (value: string | null, precision: DatePrecision, extra: Partial<Parameters<typeof parsePartialDate>[1]> & { timeZone?: string } = {}) => {
  const { timeZone, ...options } = extra;
  return parsePartialDate(
    { value, precision, ...(timeZone !== undefined ? { timeZone } : {}) },
    { allowed: ALL, now: NOW, ...options },
  );
};

/** Deterministic pseudo-random generator for property-style loops. */
function* civilSamples(count: number) {
  let seed = 20261205;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  for (let i = 0; i < count; i += 1) {
    const year = 1900 + Math.floor(next() * 126);
    const month = 1 + Math.floor(next() * 12);
    const day = 1 + Math.floor(next() * 28);
    yield { year, month, day };
  }
}

describe('PartialDate (ADR-046, plan §4)', () => {
  describe('parsing and serialisation', () => {
    it('round-trips every precision and is never more precise than its input (property)', () => {
      for (const { year, month, day } of civilSamples(500)) {
        const y = String(year);
        const ym = `${y}-${String(month).padStart(2, '0')}`;
        const ymd = `${ym}-${String(day).padStart(2, '0')}`;

        expect(parse(y, 'YEAR').serialize()).toEqual({ value: y, precision: 'YEAR' });
        expect(parse(ym, 'MONTH').serialize()).toEqual({ value: ym, precision: 'MONTH' });
        expect(parse(ymd, 'DAY').serialize()).toEqual({ value: ymd, precision: 'DAY' });

        // The stored first-of-period date never comes back for coarser precisions.
        expect(parse(ym, 'MONTH').serialize().value).not.toContain(`${ym}-01`);
        expect(parse(y, 'YEAR').serialize().value).toBe(y);

        // Column round-trip preserves precision exactly.
        for (const [value, precision] of [[y, 'YEAR'], [ym, 'MONTH'], [ymd, 'DAY']] as const) {
          const original = parse(value, precision);
          expect(fromColumns(toColumns(original))!.serialize()).toEqual(original.serialize());
        }
      }
    });

    it('requires the format to match the precision exactly', () => {
      expect(() => parse('2015-03-01', 'MONTH')).toThrow(/YYYY-MM format/);
      expect(() => parse('2015-03', 'YEAR')).toThrow(/YYYY format/);
      expect(() => parse('2015', 'DAY')).toThrow(/YYYY-MM-DD format/);
      expect(() => parse('2015-02-30', 'DAY')).toThrow(/Invalid calendar date/);
      expect(() => parse('2015-13', 'MONTH')).toThrow(/Invalid calendar date/);
      expect(() => parse('1899', 'YEAR')).toThrow(/before 1900/);
      expect(() => parse('2015', 'UNKNOWN')).toThrow(/no value/);
      expect(() => parse(null, 'YEAR')).toThrow(/value is required/);
    });

    it('refuses future dates using the latest possible "today" (UTC+14)', () => {
      // 2026-12-06 is already "today" in UTC+14 at 12:00 UTC on 2026-12-05.
      expect(parse('2026-12-06', 'DAY').serialize().value).toBe('2026-12-06');
      expect(() => parse('2026-12-07', 'DAY')).toThrow(/future/);
      expect(() => parse('2027', 'YEAR')).toThrow(/future/);
      expect(parse('2026-12', 'MONTH').serialize().value).toBe('2026-12');
      expect(() => parse('2026-12-05T12:00:01.000Z', 'DATETIME')).toThrow(/future/);
    });

    it('enforces the precisions a field allows', () => {
      expect(() =>
        parsePartialDate({ value: '2015-03-14T10:00:00Z', precision: 'DATETIME' }, { allowed: ['DAY', 'MONTH', 'YEAR', 'UNKNOWN'], now: NOW }),
      ).toThrow(/not supported/);
    });
  });

  describe('exact timestamps and capture zones (§4.2a, amendment 1)', () => {
    it('keeps the UTC instant whatever the zone and records a valid request zone as REQUEST', () => {
      const date = parse('2015-03-14T08:30:00+05:30', 'DATETIME', { timeZone: 'Asia/Kolkata' });
      expect(date.serialize()).toEqual({
        value: '2015-03-14T03:00:00.000Z',
        precision: 'DATETIME',
        timeZone: 'Asia/Kolkata',
        timeZoneSource: 'REQUEST',
      });
    });

    it('accepts aliases as given and normalises letter case', () => {
      expect(normalizeTimeZone('Asia/Calcutta')).toBe('Asia/Calcutta');
      expect(normalizeTimeZone('Asia/Kolkata')).toBe('Asia/Kolkata');
      expect(normalizeTimeZone('asia/kolkata')).toBe('Asia/Kolkata');
      expect(normalizeTimeZone('UTC')).toBe('UTC');
    });

    it.each(['Mars/Olympus', 'GMT+5', '+05:30', '', 'x'.repeat(65)])('refuses the invalid identifier %j', (zone) => {
      expect(normalizeTimeZone(zone)).toBeNull();
      expect(() => parse('2015-03-14T08:30:00+05:30', 'DATETIME', { timeZone: zone })).toThrow(PartialDateError);
    });

    it('refuses an offset that conflicts with the zone, and input without an offset', () => {
      expect(() => parse('2015-03-14T03:00:00Z', 'DATETIME', { timeZone: 'Asia/Kolkata' })).toThrow(/offset does not match/);
      expect(() => parse('2015-03-14T08:30:00', 'DATETIME')).toThrow(/offset or Z/);
    });

    it('uses the preference at capture time when no request zone is sent, and never substitutes a default', () => {
      expect(parse('2015-03-14T03:00:00Z', 'DATETIME', { preferenceTimeZone: 'Europe/London' }).serialize()).toMatchObject({
        timeZone: 'Europe/London',
        timeZoneSource: 'PREFERENCE',
      });
      for (const preference of [null, undefined, 'Not/AZone']) {
        expect(parse('2015-03-14T03:00:00Z', 'DATETIME', { preferenceTimeZone: preference }).serialize()).toMatchObject({
          timeZone: null,
          timeZoneSource: 'NOT_CAPTURED',
        });
      }
    });

    it('handles DST: the skipped and repeated New York hours never move the instant', () => {
      // 2026-03-08 02:30 local doesn't exist; 03:30 EDT (-04:00) does.
      const spring = parse('2026-03-08T03:30:00-04:00', 'DATETIME', { timeZone: 'America/New_York' });
      expect(spring.serialize().value).toBe('2026-03-08T07:30:00.000Z');
      expect(() => parse('2026-03-08T02:30:00-05:00', 'DATETIME', { timeZone: 'America/New_York' })).toThrow(/offset does not match/);

      // 2026-11-01 01:30 local happens twice; both offsets are valid and distinct instants.
      const first = parse('2026-11-01T01:30:00-04:00', 'DATETIME', { timeZone: 'America/New_York' });
      const second = parse('2026-11-01T01:30:00-05:00', 'DATETIME', { timeZone: 'America/New_York' });
      expect(first.compare(second)).toBe('BEFORE');
      expect(first.dayRange()).toEqual(second.dayRange()); // same civil day in New York
      expect(offsetMinutesAt('America/New_York', Date.parse('2026-11-01T06:00:00Z'))).toBe(-300);
    });
  });

  describe('interpretation (§4.2, §4.4, §4.5)', () => {
    it('treats calendar periods as zone-free civil periods', () => {
      expect(parse('2015-03', 'MONTH').dayRange()).toEqual({
        first: Date.UTC(2015, 2, 1) / 86_400_000,
        last: Date.UTC(2015, 2, 31) / 86_400_000,
      });
      expect(parse('2016-02', 'MONTH').dayRange()!.last).toBe(Date.UTC(2016, 1, 29) / 86_400_000);
      expect(parse('2015', 'YEAR').dayRange()!.last).toBe(Date.UTC(2015, 11, 31) / 86_400_000);
    });

    it('compares deterministically and reports INDETERMINATE instead of guessing', () => {
      const march = parse('2015-03', 'MONTH');
      expect(parse('2015-02-28', 'DAY').compare(march)).toBe('BEFORE');
      expect(parse('2015-04-01', 'DAY').compare(march)).toBe('AFTER');
      expect(parse('2015-03-14', 'DAY').compare(march)).toBe('INDETERMINATE');
      expect(parse('2015', 'YEAR').compare(march)).toBe('INDETERMINATE');
      expect(PartialDate.unknown().compare(march)).toBe('INDETERMINATE');

      // Zone-less instant just after midnight UTC: its civil day depends on the zone.
      const zoneless = PartialDate.instant(Date.parse('2015-03-14T01:00:00Z'), null, 'NOT_CAPTURED');
      expect(zoneless.compare(parse('2015-03-14', 'DAY'))).toBe('INDETERMINATE');
      expect(zoneless.compare(parse('2015-03-13', 'DAY'))).toBe('INDETERMINATE');
      expect(zoneless.compare(parse('2015-03-16', 'DAY'))).toBe('BEFORE');

      // With a capture zone, the civil day is determinate.
      const kolkata = PartialDate.instant(Date.parse('2015-03-13T20:00:00Z'), 'Asia/Kolkata', 'REQUEST'); // 01:30 on the 14th
      expect(kolkata.compare(parse('2015-03-14', 'DAY'))).toBe('SAME_DAY');
    });

    it('declares minimum precision and never imputes', () => {
      expect(parse('2015', 'YEAR').requirePrecision('DAY')).toEqual({ ok: false, reason: 'INSUFFICIENT_PRECISION' });
      expect(parse('2015', 'YEAR').requirePrecision('YEAR')).toEqual({ ok: true });
      expect(parse('2015-03', 'MONTH').requirePrecision('DAY')).toEqual({ ok: false, reason: 'INSUFFICIENT_PRECISION' });
      expect(PartialDate.unknown().requirePrecision('YEAR')).toEqual({ ok: false, reason: 'INSUFFICIENT_PRECISION' });
      expect(PartialDate.instant(0, null, 'NOT_CAPTURED').requirePrecision('DAY')).toEqual({ ok: false, reason: 'INDETERMINATE_ZONE' });
      expect(PartialDate.instant(0, 'UTC', 'REQUEST').requirePrecision('DATETIME')).toEqual({ ok: true });
      expect(parse('2015-03-14', 'DAY').requirePrecision('DATETIME')).toEqual({ ok: false, reason: 'INSUFFICIENT_PRECISION' });
    });

    it('uses the widest instant range for filters and a UTC period start for ordering only', () => {
      const day = parse('2015-03-14', 'DAY');
      const range = day.instantRange()!;
      expect(range.start).toBe(Date.parse('2015-03-13T10:00:00Z')); // 00:00 in UTC+14
      expect(range.endExclusive).toBe(Date.parse('2015-03-15T12:00:00Z')); // 24:00 in UTC−12
      expect(day.sortKey()).toBe(Date.parse('2015-03-14T00:00:00Z'));
      expect(PartialDate.unknown().sortKey()).toBeNull();
    });

    it('sorts every calendar period by its start at 00:00 UTC, never an imputed midpoint (plan §4.4, §4.6)', () => {
      expect(parse('2015-03', 'MONTH').sortKey()).toBe(Date.parse('2015-03-01T00:00:00Z'));
      expect(parse('2015', 'YEAR').sortKey()).toBe(Date.parse('2015-01-01T00:00:00Z'));
      const month = parse('2015-03', 'MONTH').instantRange()!;
      expect(month.start).toBe(Date.parse('2015-02-28T10:00:00Z'));
      expect(month.endExclusive).toBe(Date.parse('2015-04-01T12:00:00Z'));
    });

    it('gives identical results whatever the process timezone (no reliance on local time)', () => {
      // All arithmetic is UTC or in the record's capture zone; this guards
      // against accidental use of local-time Date methods.
      const source = String(parsePartialDate).concat(String(PartialDate));
      expect(source).not.toMatch(/getHours|getDate\(|getMonth\(|getFullYear\(|toLocale/);
    });
  });

  describe('column mapping', () => {
    it('maps NULL precision to "not provided" and keeps capture context', () => {
      expect(fromColumns({ precision: null })).toBeNull();
      expect(toColumns(null)).toEqual({ at: null, on: null, precision: null, timeZone: null, timeZoneSource: null });
      const instant = parse('2015-03-14T08:30:00+05:30', 'DATETIME', { timeZone: 'Asia/Calcutta' });
      expect(fromColumns(toColumns(instant))!.serialize()).toEqual(instant.serialize());
      expect(() => fromColumns({ precision: 'DAY', on: null })).toThrow(PartialDateError);
    });
  });
});
