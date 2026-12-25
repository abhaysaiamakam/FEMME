import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { PartialDate } from '../partial-date.js';
import { assertRecordDateOrder, parseRecordDate, readRecordDate, recordDateColumns, withRecordDates } from '../record-dates.js';

/** M1.5 stage C: one mapper between API input, PartialDate and the raw date columns (plan §4.3, §4.5). */
describe('record dates', () => {
  it('reads either the partial date or the legacy instant, never both', () => {
    expect(parseRecordDate('occurred', {}, null)).toBeUndefined();
    expect(parseRecordDate('occurred', { date: null }, null)).toBeNull();
    expect(() => parseRecordDate('occurred', { date: { value: '2015', precision: 'YEAR' }, legacyInstant: '2015-01-01T00:00:00Z' }, null)).toThrow(BadRequestException);
    expect(() => parseRecordDate('occurred', { date: { value: '2015', precision: 'YEAR' }, legacyTimeZone: 'Asia/Kolkata' }, null)).toThrow(/timeZone applies only to occurredAt/);
  });

  it('records the capture context of an instant: request zone, else preference, else NOT_CAPTURED', () => {
    const request = parseRecordDate('occurred', { date: { value: '2026-03-14T09:00:00+05:30', precision: 'DATETIME', timeZone: 'Asia/Kolkata' } }, 'Europe/London')!;
    expect(request.serialize()).toEqual({ value: '2026-03-14T03:30:00.000Z', precision: 'DATETIME', timeZone: 'Asia/Kolkata', timeZoneSource: 'REQUEST' });
    const preference = parseRecordDate('occurred', { legacyInstant: '2026-03-14T03:30:00.000Z' }, 'Europe/London')!;
    expect(preference.serialize()).toMatchObject({ timeZone: 'Europe/London', timeZoneSource: 'PREFERENCE' });
    const none = parseRecordDate('occurred', { legacyInstant: '2026-03-14T03:30:00.000Z' }, null)!;
    expect(none.serialize()).toMatchObject({ timeZone: null, timeZoneSource: 'NOT_CAPTURED' });
  });

  it.each([
    ['an instant without an offset', { legacyInstant: '2026-03-14T09:00:00' }],
    ['an invalid zone', { date: { value: '2026-03-14T09:00:00Z', precision: 'DATETIME' as const, timeZone: 'Mars/Olympus' } }],
    ['an offset that conflicts with the zone', { date: { value: '2026-03-14T09:00:00Z', precision: 'DATETIME' as const, timeZone: 'Asia/Kolkata' } }],
    ['a value more precise than its precision', { date: { value: '2015-03-01', precision: 'MONTH' as const } }],
  ])('refuses %s with 400', (_label, input) => {
    expect(() => parseRecordDate('occurred', input, 'Asia/Kolkata')).toThrow(BadRequestException);
  });

  it('maps every precision to exactly its own columns and back', () => {
    for (const date of [
      PartialDate.calendar('YEAR', 2015),
      PartialDate.calendar('MONTH', 2015, 3),
      PartialDate.calendar('DAY', 2015, 3, 14),
      PartialDate.instant(Date.UTC(2015, 2, 14, 3), 'Asia/Kolkata', 'REQUEST'),
      PartialDate.unknown(),
    ]) {
      const columns = recordDateColumns('diagnosed', date);
      expect(Object.keys(columns).sort()).toEqual(['diagnosedAt', 'diagnosedOn', 'diagnosedPrecision', 'diagnosedTimeZone', 'diagnosedTimeZoneSource']);
      expect(readRecordDate(columns, 'diagnosed')!.serialize()).toEqual(date.serialize());
    }
    expect(recordDateColumns('diagnosed', null)).toEqual({ diagnosedAt: null, diagnosedOn: null, diagnosedPrecision: null, diagnosedTimeZone: null, diagnosedTimeZoneSource: null });
  });

  it('serialises a calendar date without its stored first-of-period value and keeps the instant field for DATETIME only', () => {
    const month = withRecordDates({ id: 'e1', ...recordDateColumns('occurred', PartialDate.calendar('MONTH', 2015, 3)) }, ['occurred']);
    expect(month).toEqual({ id: 'e1', occurredAt: null, occurredOn: { value: '2015-03', precision: 'MONTH' } });
    expect(JSON.stringify(month)).not.toContain('2015-03-01');

    const instant = withRecordDates({ id: 'e2', ...recordDateColumns('occurred', PartialDate.instant(Date.UTC(2015, 2, 14, 3), null, 'NOT_CAPTURED')) }, ['occurred']);
    expect(instant).toEqual({
      id: 'e2',
      occurredAt: new Date(Date.UTC(2015, 2, 14, 3)),
      occurredOn: { value: '2015-03-14T03:00:00.000Z', precision: 'DATETIME', timeZone: null, timeZoneSource: 'NOT_CAPTURED' },
    });
  });

  it('refuses only a certain reversal', () => {
    const year2020 = PartialDate.calendar('YEAR', 2020);
    const march2020 = PartialDate.calendar('MONTH', 2020, 3);
    const may2020 = PartialDate.calendar('MONTH', 2020, 5);
    expect(() => assertRecordDateOrder(may2020, march2020, 'reversed')).toThrow(/reversed/);
    expect(() => assertRecordDateOrder(year2020, march2020, 'reversed')).not.toThrow();
    expect(() => assertRecordDateOrder(march2020, PartialDate.unknown(), 'reversed')).not.toThrow();
    expect(() => assertRecordDateOrder(null, march2020, 'reversed')).not.toThrow();
  });
});
