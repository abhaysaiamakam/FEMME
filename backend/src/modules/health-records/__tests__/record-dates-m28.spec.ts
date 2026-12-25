import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { PartialDate } from '../partial-date.js';
import { certainlyAfter, certainlyBefore, dateEditFields, dateView, newestStartFirst, requestDate, storedDate, withDeclaredDates } from '../record-dates.js';

const at = (text: string) => new Date(text);
const owner = { source: 'USER_ENTERED', verification: 'UNVERIFIED' };
const row = (extra: Record<string, unknown>) => ({ ...owner, startedAt: null, startedOn: null, startedPrecision: null, startedTimeZone: null, startedTimeZoneSource: null, endedAt: null, endedOn: null, endedPrecision: null, endedTimeZone: null, endedTimeZoneSource: null, ...extra });

describe('how a date is read back (M2.8, D6)', () => {
  it('tells a stated unknown from a date never captured, and from a medication that has not ended', () => {
    expect(dateView(row({ startedPrecision: 'UNKNOWN' }), 'Medication', 'started')).toEqual({ value: null, precision: 'UNKNOWN', basis: 'USER_REPORTED' });
    expect(dateView(row({}), 'Medication', 'started')).toEqual({ value: null, precision: 'UNKNOWN', basis: 'NOT_CAPTURED' });
    expect(dateView(row({}), 'Medication', 'ended')).toBeNull();
    expect(dateView(row({ endedPrecision: 'UNKNOWN' }), 'Medication', 'ended')).toEqual({ value: null, precision: 'UNKNOWN', basis: 'USER_REPORTED' });
  });

  it('gives a stated unknown the information class of the record, whatever it is', () => {
    const imported = { ...row({ startedPrecision: 'UNKNOWN' }), source: 'DEVICE_IMPORTED', verification: 'UNVERIFIED' };
    expect(dateView(imported, 'Medication', 'started')).toMatchObject({ basis: 'IMPORTED' });
  });

  it('reads an instant written without a precision as that instant, with no zone captured', () => {
    const legacy = row({ startedAt: at('2026-01-02T03:04:05.000Z') });
    expect(storedDate(legacy, 'started')?.serialize()).toEqual({ value: '2026-01-02T03:04:05.000Z', precision: 'DATETIME', timeZone: null, timeZoneSource: 'NOT_CAPTURED' });
    expect(withDeclaredDates(legacy, 'Medication', ['started']).startedAt).toEqual(at('2026-01-02T03:04:05.000Z'));
  });

  it('never exposes the stored first day of a period as an instant', () => {
    const month = row({ startedOn: at('2026-03-01T00:00:00.000Z'), startedPrecision: 'MONTH' });
    const view = withDeclaredDates(month, 'Medication', ['started']) as Record<string, unknown>;
    expect(view.startedAt).toBeNull();
    expect(view.startedOn).toEqual({ value: '2026-03', precision: 'MONTH' });
    expect(view).not.toHaveProperty('startedPrecision');
    expect(view).not.toHaveProperty('startedTimeZone');
  });
});

describe('what a request sends', () => {
  it('takes the object or the legacy instant, never both', () => {
    expect(requestDate('started', {}, null)).toBeUndefined();
    expect(requestDate('started', { startedAt: null }, null)).toBeNull();
    expect(requestDate('started', { startedOn: null }, null)).toBeNull();
    expect(requestDate('started', { startedOn: { precision: 'YEAR', value: '2019' } }, null)?.serialize()).toEqual({ value: '2019', precision: 'YEAR' });
    expect(() => requestDate('started', { startedAt: '2026-01-01', startedOn: { precision: 'YEAR', value: '2019' } }, null)).toThrow(BadRequestException);
  });

  it('accepts the legacy value as before, including a date without a time and a year before 1900', () => {
    expect(requestDate('started', { startedAt: '2026-01-05' }, null)?.serialize()).toMatchObject({ value: '2026-01-05T00:00:00.000Z', timeZoneSource: 'NOT_CAPTURED' });
    expect(requestDate('started', { startedAt: '1899-12-31T00:00:00.000Z' }, null)?.precision).toBe('DATETIME');
    expect(requestDate('started', { startedAt: '2026-01-05T00:00:00.000Z' }, 'Asia/Kolkata')?.serialize()).toMatchObject({ timeZone: 'Asia/Kolkata', timeZoneSource: 'PREFERENCE' });
  });

  it('keeps how an instant was captured when the same instant is sent again', () => {
    const stored = PartialDate.instant(Date.parse('2026-01-05T00:00:00.000Z'), null, 'NOT_CAPTURED');
    expect(requestDate('started', { startedAt: '2026-01-05T00:00:00.000Z' }, 'Asia/Kolkata', stored)).toBe(stored);
    expect(requestDate('started', { startedAt: '2026-01-06T00:00:00.000Z' }, 'Asia/Kolkata', stored)).not.toBe(stored);
  });

  it('lists what she sent and the columns behind it', () => {
    const result = dateEditFields({ startedOn: {}, endedAt: null }, ['started', 'ended']);
    expect(result.sent).toEqual(['startedOn', 'endedAt']);
    expect(result.columns).toContain('endedTimeZoneSource');
    expect(result.columns).toHaveLength(10);
  });
});

describe('refusing only what is certainly outside (D7)', () => {
  const instant = PartialDate.instant(Date.parse('2026-03-10T12:00:00.000Z'), null, 'NOT_CAPTURED');
  const month = PartialDate.calendar('MONTH', 2026, 3);

  it('treats an instant exactly as before', () => {
    expect(certainlyBefore(at('2026-03-10T11:59:59.999Z'), instant)).toBe(true);
    expect(certainlyBefore(at('2026-03-10T12:00:00.000Z'), instant)).toBe(false);
    expect(certainlyAfter(at('2026-03-10T12:00:00.000Z'), instant)).toBe(false);
    expect(certainlyAfter(at('2026-03-10T12:00:00.001Z'), instant)).toBe(true);
  });

  it('bounds a period by every time zone on Earth', () => {
    expect(certainlyBefore(at('2026-02-28T09:59:59.999Z'), month)).toBe(true);
    expect(certainlyBefore(at('2026-02-28T10:00:00.000Z'), month)).toBe(false);
    expect(certainlyAfter(at('2026-04-01T11:59:59.999Z'), month)).toBe(false);
    expect(certainlyAfter(at('2026-04-01T12:00:00.000Z'), month)).toBe(true);
  });

  it('refuses nothing when the date is unknown or never captured', () => {
    for (const date of [null, PartialDate.unknown()]) {
      expect(certainlyBefore(at('1900-01-01T00:00:00.000Z'), date)).toBe(false);
      expect(certainlyAfter(at('2999-01-01T00:00:00.000Z'), date)).toBe(false);
    }
  });
});

describe('newest start first', () => {
  const record = (id: string, extra: Record<string, unknown>) => ({ id, createdAt: at('2026-06-01T00:00:00.000Z'), ...row(extra) });

  it('orders a period by its start and an unknown start by when it was saved, without ever showing that as the date', () => {
    const rows = [
      record('year', { startedOn: at('2026-01-01T00:00:00.000Z'), startedPrecision: 'YEAR' }),
      record('instant', { startedAt: at('2026-03-01T00:00:00.000Z'), startedPrecision: 'DATETIME', startedTimeZoneSource: 'NOT_CAPTURED' }),
      record('month', { startedOn: at('2026-04-01T00:00:00.000Z'), startedPrecision: 'MONTH' }),
      record('unknown', { startedPrecision: 'UNKNOWN' }),
    ];
    expect(newestStartFirst(rows, 'started').map((item) => item.id)).toEqual(['unknown', 'month', 'instant', 'year']);
    expect(rows.map((item) => item.id)).toEqual(['year', 'instant', 'month', 'unknown']);
  });

  it('breaks a tie by id, descending', () => {
    const same = { startedOn: at('2026-04-01T00:00:00.000Z'), startedPrecision: 'DAY' };
    expect(newestStartFirst([record('a', same), record('c', same), record('b', same)], 'started').map((item) => item.id)).toEqual(['c', 'b', 'a']);
  });
});
