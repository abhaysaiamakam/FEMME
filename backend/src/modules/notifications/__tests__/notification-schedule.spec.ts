import { describe, expect, it } from 'vitest';

import { DEFAULT_QUIET_HOURS, afterQuietHours, atLocal, dueAt, localDay, type QuietHours } from '../notification-schedule.js';

const at = (value: string) => new Date(value);
const iso = (value: Date) => value.toISOString();
const IST = 'Asia/Kolkata'; // +05:30
const quiet = (start: string, end: string, enabled = true): QuietHours => ({ enabled, start, end });

describe('quiet hours (INT-006, D4)', () => {
  const after = (instant: string, hours = DEFAULT_QUIET_HOURS, zone = IST) => iso(afterQuietHours(at(instant), hours, zone));

  it('leaves a time outside them alone, and moves one inside to their end', () => {
    expect(after('2026-12-08T10:00:00Z')).toBe('2026-12-08T10:00:00.000Z'); // 15:30 hers
    expect(after('2026-12-08T15:30:00Z')).toBe('2026-12-09T02:30:00.000Z'); // 21:00 hers, to 08:00 next day
    expect(after('2026-12-08T18:00:00Z')).toBe('2026-12-09T02:30:00.000Z'); // 23:30
    expect(after('2026-12-08T20:00:00Z')).toBe('2026-12-09T02:30:00.000Z'); // 01:30 on the 9th
    expect(after('2026-12-09T02:29:00Z')).toBe('2026-12-09T02:30:00.000Z'); // 07:59
    expect(after('2026-12-09T02:30:00Z')).toBe('2026-12-09T02:30:00.000Z'); // 08:00 is no longer quiet
    expect(after('2026-12-09T02:30:30Z')).toBe('2026-12-09T02:30:30.000Z'); // nor 08:00:30, which must not move back
    expect(after('2026-12-08T15:29:00Z')).toBe('2026-12-08T15:29:00.000Z'); // 20:59
  });

  it('handles quiet hours inside one day, switched off, and empty', () => {
    const lunch = quiet('12:00', '14:00');
    expect(after('2026-12-08T07:00:00Z', lunch)).toBe('2026-12-08T08:30:00.000Z');
    expect(after('2026-12-08T08:30:00Z', lunch)).toBe('2026-12-08T08:30:00.000Z');
    expect(after('2026-12-08T20:00:00Z', quiet('21:00', '08:00', false))).toBe('2026-12-08T20:00:00.000Z');
    expect(after('2026-12-08T20:00:00Z', quiet('08:00', '08:00'))).toBe('2026-12-08T20:00:00.000Z');
  });

  it('keeps her clock across daylight-saving changes', () => {
    // London springs forward at 01:00 on 28 March 2027: 01:30 does not exist
    expect(iso(atLocal({ year: 2027, month: 3, day: 28 }, 90, 'Europe/London'))).toBe('2027-03-28T01:30:00.000Z');
    expect(after('2027-03-27T23:00:00Z', DEFAULT_QUIET_HOURS, 'Europe/London')).toBe('2027-03-28T07:00:00.000Z'); // 08:00 BST
    // and falls back on 31 October: 01:30 happens twice, the first is taken
    expect(iso(atLocal({ year: 2027, month: 10, day: 31 }, 90, 'Europe/London'))).toBe('2027-10-31T00:30:00.000Z');
    expect(after('2027-10-30T22:00:00Z', DEFAULT_QUIET_HOURS, 'Europe/London')).toBe('2027-10-31T08:00:00.000Z'); // 08:00 GMT
    const day = localDay(at('2027-03-28T12:00:00Z'), 'Europe/London');
    expect((day.to.getTime() - day.from.getTime()) / 3_600_000).toBe(23);
  });
});

describe('due time with snooze and daily limit (NOT-010, D5)', () => {
  const plan = (now: string, options: { snoozedUntil?: string; limit?: number; counts?: Record<string, number>; hours?: QuietHours } = {}) =>
    dueAt({
      now: at(now),
      timeZone: IST,
      quiet: options.hours ?? DEFAULT_QUIET_HOURS,
      snoozedUntil: options.snoozedUntil ? at(options.snoozedUntil) : null,
      dailyLimit: options.limit ?? 5,
      countBetween: async (from) => options.counts?.[new Date(from.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10)] ?? 0,
    }).then(iso);

  it('is now when nothing holds it back, and waits for a snooze', async () => {
    expect(await plan('2026-12-08T10:00:00Z')).toBe('2026-12-08T10:00:00.000Z');
    expect(await plan('2026-12-08T10:00:00Z', { snoozedUntil: '2026-12-09T09:00:00Z' })).toBe('2026-12-09T09:00:00.000Z');
    expect(await plan('2026-12-08T10:00:00Z', { snoozedUntil: '2026-12-01T09:00:00Z' })).toBe('2026-12-08T10:00:00.000Z');
    // a snooze ending in the night waits for the morning
    expect(await plan('2026-12-08T10:00:00Z', { snoozedUntil: '2026-12-08T20:00:00Z' })).toBe('2026-12-09T02:30:00.000Z');
  });

  it('moves to the next day with room when the limit is reached', async () => {
    expect(await plan('2026-12-08T10:00:00Z', { counts: { '2026-12-08': 4 } })).toBe('2026-12-08T10:00:00.000Z');
    expect(await plan('2026-12-08T10:00:00Z', { counts: { '2026-12-08': 5 } })).toBe('2026-12-09T02:30:00.000Z');
    expect(await plan('2026-12-08T10:00:00Z', { counts: { '2026-12-08': 5, '2026-12-09': 5 } })).toBe('2026-12-10T02:30:00.000Z');
    expect(await plan('2026-12-08T10:00:00Z', { limit: 1, counts: { '2026-12-08': 1 }, hours: quiet('21:00', '08:00', false) })).toBe('2026-12-09T02:30:00.000Z');
  });
});
