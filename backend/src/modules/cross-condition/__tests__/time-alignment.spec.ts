import { describe, expect, it } from 'vitest';

import type { SourceRow } from '../dataset.types.js';
import { dayInterval, firstTime, readTime } from '../time-alignment.js';

const row = (values: SourceRow): SourceRow => values;

describe('a stored time, read without guessing', () => {
  it('an instant with a capture zone gets its civil day in that zone', () => {
    const base = { startedAt: '2026-03-31T20:00:00', startedPrecision: 'DATETIME' };
    expect(readTime(row({ ...base, startedTimeZone: 'Asia/Kolkata', startedTimeZoneSource: 'REQUEST' }), { kind: 'partial', field: 'started' })).toEqual({
      point: { precision: 'DATETIME', instant: '2026-03-31T20:00:00.000Z', day: '2026-04-01', zone: 'Asia/Kolkata' }, flags: [],
    });
    expect(readTime(row({ ...base, startedTimeZone: 'America/New_York', startedTimeZoneSource: 'REQUEST' }), { kind: 'partial', field: 'started' })?.point.day).toBe('2026-03-31');
  });

  it('the day follows the zone across a daylight-saving change, never the server', () => {
    const at = (instant: string) => readTime(row({ startedAt: instant, startedPrecision: 'DATETIME', startedTimeZone: 'America/New_York', startedTimeZoneSource: 'PREFERENCE' }), { kind: 'partial', field: 'started' })?.point.day;
    // 2026-11-01: clocks go back at 06:00 UTC (02:00 EDT -> 01:00 EST); midnight local is 04:00 UTC
    expect(at('2026-11-01T03:59:00')).toBe('2026-10-31');
    expect(at('2026-11-01T04:00:00')).toBe('2026-11-01');
    expect(at('2026-11-02T04:59:00')).toBe('2026-11-01'); // 23:59 EST
    expect(at('2026-11-02T05:00:00')).toBe('2026-11-02');
    // 2026-03-08: clocks go forward at 07:00 UTC; midnight local is 05:00 UTC
    expect(at('2026-03-08T04:59:00')).toBe('2026-03-07');
    expect(at('2026-03-08T05:00:00')).toBe('2026-03-08');
  });

  it('an instant with no capture zone is its UTC day, and says it is not her civil day', () => {
    expect(readTime(row({ startedAt: '2026-04-01T23:30:00.250', startedPrecision: 'DATETIME', startedTimeZone: null, startedTimeZoneSource: 'NOT_CAPTURED' }), { kind: 'partial', field: 'started' })).toEqual({
      point: { precision: 'DATETIME', instant: '2026-04-01T23:30:00.250Z', day: '2026-04-01', zone: 'UTC' }, flags: ['ZONE_NOT_CAPTURED'],
    });
  });

  it('an instant with no precision beside it is that instant, zone not captured', () => {
    expect(readTime(row({ startedAt: '2026-04-01T10:00:00', startedPrecision: null }), { kind: 'partial', field: 'started' })?.flags).toEqual(['ZONE_NOT_CAPTURED']);
  });

  it('a day is that day; a month and a year are periods and never get a day', () => {
    expect(readTime(row({ startedOn: '2026-04-05', startedPrecision: 'DAY' }), { kind: 'partial', field: 'started' })).toEqual({ point: { precision: 'DAY', day: '2026-04-05' }, flags: [] });
    const month = readTime(row({ startedOn: '2026-04-01', startedPrecision: 'MONTH' }), { kind: 'partial', field: 'started' });
    expect(month).toEqual({ point: { precision: 'MONTH', month: '2026-04' }, flags: ['COARSE_DATE'] });
    expect(month?.point).not.toHaveProperty('day');
    const year = readTime(row({ startedOn: '2024-01-01', startedPrecision: 'YEAR' }), { kind: 'partial', field: 'started' });
    expect(year).toEqual({ point: { precision: 'YEAR', year: 2024 }, flags: ['COARSE_DATE'] });
    expect(year?.point).not.toHaveProperty('day');
    expect(year?.point).not.toHaveProperty('month');
  });

  it('UNKNOWN, a missing date, a missing value and a malformed value have no time', () => {
    const spec = { kind: 'partial', field: 'started' } as const;
    expect(readTime(row({ startedPrecision: 'UNKNOWN' }), spec)).toBeNull();
    expect(readTime(row({}), spec)).toBeNull();
    expect(readTime(row({ startedPrecision: 'DAY', startedOn: null }), spec)).toBeNull();
    expect(readTime(row({ startedPrecision: 'DAY', startedOn: '2026-02-30' }), spec)).toBeNull();
    expect(readTime(row({ startedPrecision: 'DAY', startedOn: 'yesterday' }), spec)).toBeNull();
    expect(readTime(row({ startedPrecision: 'DATETIME', startedAt: 'not a time' }), spec)).toBeNull();
    expect(readTime(row({ startedPrecision: 'DAY', startedOn: '0300-01-01' }), spec)?.point.day).toBe('0300-01-01'); // the reader does not clamp; the database does
  });

  it('plain columns: a day, an instant in her stated zone, an instant with no zone', () => {
    expect(readTime(row({ periodStart: '2026-01-02' }), { kind: 'day', column: 'periodStart' })?.point).toEqual({ precision: 'DAY', day: '2026-01-02' });
    const withZone = readTime(row({ startsAt: '2026-01-01T20:00:00', timezone: 'Asia/Kolkata' }), { kind: 'instant', column: 'startsAt', zone: 'timezone' });
    expect(withZone?.point.day).toBe('2026-01-02');
    expect(withZone?.flags).toEqual([]);
    const badZone = readTime(row({ startsAt: '2026-01-01T20:00:00', timezone: 'Mars/Olympus' }), { kind: 'instant', column: 'startsAt', zone: 'timezone' });
    expect(badZone?.flags).toEqual(['ZONE_NOT_CAPTURED']);
    expect(readTime(row({ takenAt: '2026-01-01T20:00:00.5' }), { kind: 'instant', column: 'takenAt' })?.point.instant).toBe('2026-01-01T20:00:00.500Z');
    expect(readTime(row({ periodStart: null }), { kind: 'day', column: 'periodStart' })).toBeNull();
  });

  it('several sources are tried in the order stated, and a flag marks the fallback', () => {
    const sources = [{ kind: 'partial', field: 'collected' }, { kind: 'partial', field: 'reported', flag: 'REPORTED_DATE_USED' }] as const;
    const both = row({ collectedOn: '2026-01-01', collectedPrecision: 'DAY', reportedOn: '2026-01-05', reportedPrecision: 'DAY' });
    expect(firstTime(both, sources)?.point).toEqual({ precision: 'DAY', day: '2026-01-01' });
    const reportedOnly = row({ collectedPrecision: 'UNKNOWN', reportedOn: '2026-01-05', reportedPrecision: 'DAY' });
    expect(firstTime(reportedOnly, sources)).toEqual({ point: { precision: 'DAY', day: '2026-01-05' }, flags: ['REPORTED_DATE_USED'] });
    expect(firstTime(row({}), sources)).toBeNull();
    expect(firstTime(row({ x: 1 }), [])).toBeNull();
  });
});

describe('the days a time covers', () => {
  it('a day or an instant covers its day; a month and a year their whole period', () => {
    expect(dayInterval({ precision: 'DAY', day: '2026-04-05' })).toEqual({ first: '2026-04-05', last: '2026-04-05' });
    expect(dayInterval({ precision: 'DATETIME', instant: '2026-04-05T10:00:00.000Z', day: '2026-04-05', zone: 'UTC' })).toEqual({ first: '2026-04-05', last: '2026-04-05' });
    expect(dayInterval({ precision: 'MONTH', month: '2026-02' })).toEqual({ first: '2026-02-01', last: '2026-02-28' });
    expect(dayInterval({ precision: 'MONTH', month: '2028-02' })).toEqual({ first: '2028-02-01', last: '2028-02-29' });
    expect(dayInterval({ precision: 'MONTH', month: '2026-12' })).toEqual({ first: '2026-12-01', last: '2026-12-31' });
    expect(dayInterval({ precision: 'YEAR', year: 2024 })).toEqual({ first: '2024-01-01', last: '2024-12-31' });
  });
});
