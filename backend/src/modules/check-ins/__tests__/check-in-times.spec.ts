import { describe, expect, it } from 'vitest';

import { checkInTimes, type CheckInShape } from '../check-in-times.js';

const day = (text: string) => new Date(`${text}T00:00:00.000Z`);
const shape = (over: Partial<CheckInShape> = {}): CheckInShape => ({
  frequency: 'DAILY',
  daysOfWeek: [],
  timeOfDay: '08:00',
  timezone: 'Asia/Kolkata',
  startsOn: day('2026-01-01'),
  endsOn: null,
  ...over,
});
const times = (over: Partial<CheckInShape>, from: string, to: string) => checkInTimes(shape(over), new Date(from), new Date(to)).map((time) => time.toISOString());

describe('check-in times (M8.3, PRO-030)', () => {
  it('reads the time of day in her own zone, once a day', () => {
    expect(times({}, '2026-03-10T00:00:00Z', '2026-03-12T00:00:00Z')).toEqual(['2026-03-10T02:30:00.000Z', '2026-03-11T02:30:00.000Z']);
  });

  it('keeps weekly check-ins to the days she picked (ISO weekdays)', () => {
    // 2026-03-09 is a Monday
    expect(times({ frequency: 'WEEKLY', daysOfWeek: [1, 4] }, '2026-03-09T00:00:00Z', '2026-03-16T00:00:00Z')).toEqual(['2026-03-09T02:30:00.000Z', '2026-03-12T02:30:00.000Z']);
    expect(times({ frequency: 'WEEKLY', daysOfWeek: [7] }, '2026-03-09T00:00:00Z', '2026-03-16T00:00:00Z')).toEqual(['2026-03-15T02:30:00.000Z']);
  });

  it('starts at the beginning of her start day and lasts to the end of her end day', () => {
    const bounded = { startsOn: day('2026-03-10'), endsOn: day('2026-03-12') };
    expect(times(bounded, '2026-03-01T00:00:00Z', '2026-03-30T00:00:00Z')).toHaveLength(3);
    // her end day in a zone ahead of UTC: 23:30 local on the 12th is still the 12th
    expect(times({ ...bounded, timeOfDay: '23:30' }, '2026-03-01T00:00:00Z', '2026-03-30T00:00:00Z').at(-1)).toBe('2026-03-12T18:00:00.000Z');
    expect(times({ startsOn: day('2026-03-10'), timeOfDay: '00:00' }, '2026-03-01T00:00:00Z', '2026-03-12T00:00:00Z')[0]).toBe('2026-03-09T18:30:00.000Z');
  });

  it('is exact across month and year ends', () => {
    expect(times({ timezone: 'UTC', timeOfDay: '12:00' }, '2026-12-30T00:00:00Z', '2027-01-02T00:00:00Z')).toEqual(['2026-12-30T12:00:00.000Z', '2026-12-31T12:00:00.000Z', '2027-01-01T12:00:00.000Z']);
    expect(times({ timezone: 'UTC', timeOfDay: '12:00' }, '2028-02-28T00:00:00Z', '2028-03-02T00:00:00Z')).toHaveLength(3); // a leap year
  });

  it('follows her zone through a clock change, so 08:00 stays 08:00', () => {
    // New York: clocks go forward on 2026-03-08 (EST -5 to EDT -4)
    expect(times({ timezone: 'America/New_York' }, '2026-03-07T00:00:00Z', '2026-03-10T00:00:00Z')).toEqual([
      '2026-03-07T13:00:00.000Z',
      '2026-03-08T12:00:00.000Z',
      '2026-03-09T12:00:00.000Z',
    ]);
  });

  it('puts a time the clock skips just after the change, and takes a repeated time once', () => {
    // 02:30 does not exist on 2026-03-08 in New York; it exists twice on 2026-11-01
    expect(times({ timezone: 'America/New_York', timeOfDay: '02:30' }, '2026-03-08T00:00:00Z', '2026-03-09T00:00:00Z')).toHaveLength(1);
    expect(times({ timezone: 'America/New_York', timeOfDay: '01:30' }, '2026-11-01T00:00:00Z', '2026-11-02T00:00:00Z')).toHaveLength(1);
  });

  it('has nothing before it starts or after it ends, and nothing in an empty window', () => {
    expect(times({ startsOn: day('2026-06-01') }, '2026-03-01T00:00:00Z', '2026-03-10T00:00:00Z')).toEqual([]);
    expect(times({ endsOn: day('2026-02-01') }, '2026-03-01T00:00:00Z', '2026-03-10T00:00:00Z')).toEqual([]);
    expect(times({}, '2026-03-10T00:00:00Z', '2026-03-10T00:00:00Z')).toEqual([]);
  });

  it('includes the start of the window and not its end', () => {
    expect(times({}, '2026-03-10T02:30:00Z', '2026-03-11T02:30:00Z')).toEqual(['2026-03-10T02:30:00.000Z']);
  });
});
