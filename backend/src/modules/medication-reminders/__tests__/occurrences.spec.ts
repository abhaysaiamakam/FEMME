import { describe, expect, it } from 'vitest';

import { occurrences, type ScheduleShape } from '../occurrences.js';

const at = (iso: string) => new Date(iso);
const schedule = (over: Partial<ScheduleShape>): ScheduleShape => ({
  frequencyType: 'DAILY',
  timesOfDay: ['08:00'],
  daysOfWeek: [],
  intervalDays: null,
  startsAt: at('2026-01-01T00:00:00Z'),
  endsAt: null,
  timezone: 'Asia/Kolkata',
  ...over,
});
const times = (over: Partial<ScheduleShape>, from: string, to: string) => occurrences(schedule(over), at(from), at(to)).map((time) => time.toISOString());

describe('occurrences (M8.2, MED-030)', () => {
  it('reads times of day in the schedule’s own zone, each once', () => {
    expect(times({ timesOfDay: ['08:00', '20:30'] }, '2026-03-10T00:00:00Z', '2026-03-11T00:00:00Z')).toEqual(['2026-03-10T02:30:00.000Z', '2026-03-10T15:00:00.000Z']);
  });

  it('includes the start of the window and not its end', () => {
    expect(times({}, '2026-03-10T02:30:00Z', '2026-03-11T02:30:00Z')).toEqual(['2026-03-10T02:30:00.000Z']);
  });

  it('keeps to the schedule’s start and end, the end included', () => {
    const bounded = { startsAt: at('2026-03-10T02:30:00Z'), endsAt: at('2026-03-12T02:30:00Z') };
    expect(times(bounded, '2026-03-08T00:00:00Z', '2026-03-20T00:00:00Z')).toHaveLength(3);
  });

  it('crosses month and year ends', () => {
    expect(times({ timezone: 'UTC' }, '2026-12-31T00:00:00Z', '2027-01-02T00:00:00Z')).toEqual(['2026-12-31T08:00:00.000Z', '2027-01-01T08:00:00.000Z']);
    expect(times({ timezone: 'UTC' }, '2028-02-28T00:00:00Z', '2028-03-02T00:00:00Z')).toHaveLength(3);
  });

  it('takes the weekdays she chose, in local time', () => {
    // 2026-03-09 is a Monday
    expect(times({ frequencyType: 'SELECTED_DAYS', daysOfWeek: [1, 4] }, '2026-03-08T00:00:00Z', '2026-03-16T00:00:00Z').map((value) => value.slice(0, 10))).toEqual(['2026-03-09', '2026-03-12']);
    expect(times({ frequencyType: 'WEEKLY', daysOfWeek: [7] }, '2026-03-08T00:00:00Z', '2026-03-23T00:00:00Z').map((value) => value.slice(0, 10))).toEqual(['2026-03-08', '2026-03-15', '2026-03-22']);
    // 00:30 on Monday in India is still Sunday in UTC
    expect(times({ frequencyType: 'WEEKLY', daysOfWeek: [1], timesOfDay: ['00:30'] }, '2026-03-08T00:00:00Z', '2026-03-10T00:00:00Z')).toEqual(['2026-03-08T19:00:00.000Z']);
  });

  it('counts every N days from the local day it started', () => {
    const every = { frequencyType: 'EVERY_N_DAYS' as const, intervalDays: 3, startsAt: at('2026-03-01T20:00:00Z') };
    // started on 2 March in India
    expect(times(every, '2026-03-01T00:00:00Z', '2026-03-12T00:00:00Z').map((value) => value.slice(0, 10))).toEqual(['2026-03-02', '2026-03-05', '2026-03-08', '2026-03-11']);
  });

  it('follows the clock through daylight saving: skipped times just after, doubled times once', () => {
    const london = { timezone: 'Europe/London', timesOfDay: ['01:30'] };
    expect(times(london, '2026-03-28T00:00:00Z', '2026-03-31T00:00:00Z')).toEqual(['2026-03-28T01:30:00.000Z', '2026-03-29T01:30:00.000Z', '2026-03-30T00:30:00.000Z']);
    expect(times(london, '2026-10-25T00:00:00Z', '2026-10-26T00:00:00Z')).toEqual(['2026-10-25T00:30:00.000Z']);
    expect(times({ timezone: 'Europe/London', timesOfDay: ['09:00'] }, '2026-03-28T00:00:00Z', '2026-03-31T00:00:00Z')).toEqual(['2026-03-28T09:00:00.000Z', '2026-03-29T08:00:00.000Z', '2026-03-30T08:00:00.000Z']);
  });

  it('has one time for "once", none for "as needed"', () => {
    expect(times({ frequencyType: 'ONCE', timesOfDay: [], startsAt: at('2026-03-10T05:00:00Z') }, '2026-03-10T00:00:00Z', '2026-03-11T00:00:00Z')).toEqual(['2026-03-10T05:00:00.000Z']);
    expect(times({ frequencyType: 'ONCE', timesOfDay: [], startsAt: at('2026-03-09T05:00:00Z') }, '2026-03-10T00:00:00Z', '2026-03-11T00:00:00Z')).toEqual([]);
    expect(times({ frequencyType: 'AS_NEEDED', timesOfDay: [] }, '2026-03-10T00:00:00Z', '2026-03-11T00:00:00Z')).toEqual([]);
  });

  it('ignores a stored time that is not a time, and gives nothing for an unknown zone by failing', () => {
    expect(times({ timesOfDay: ['25:00', 'noon', '08:00'] }, '2026-03-10T00:00:00Z', '2026-03-11T00:00:00Z')).toHaveLength(1);
    expect(() => times({ timezone: 'Nowhere/Here' }, '2026-03-10T00:00:00Z', '2026-03-11T00:00:00Z')).toThrow();
  });
});
