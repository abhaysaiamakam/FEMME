import { describe, expect, it } from 'vitest';

import { addDays, civilDay, findTimes, zonedInstant } from '../ai-log-time.js';

// Saturday 19 December 2026, 10:30 in Asia/Kolkata (05:00 UTC)
const NOW = new Date('2026-12-19T05:00:00Z');
const dates = (text: string, zone = 'Asia/Kolkata') => findTimes(text, NOW, zone).map((mention) => mention.date ?? `${mention.hh}:${mention.mm}`);

describe('what her time words mean (M13.5 D5)', () => {
  it('resolves day words in her zone', () => {
    expect(dates('today')).toEqual(['2026-12-19']);
    expect(dates('yesterday')).toEqual(['2026-12-18']);
    expect(dates('the day before yesterday')).toEqual(['2026-12-17']);
    expect(dates('three days ago')).toEqual(['2026-12-16']);
    expect(dates('2 days ago')).toEqual(['2026-12-17']);
    expect(dates('last night')).toEqual(['2026-12-18']);
    expect(dates('since morning')).toEqual(['2026-12-19']);
    expect(dates('since yesterday')).toEqual(['2026-12-18']);
  });

  it('counts her day in her own zone: the same instant is a different day elsewhere', () => {
    const late = new Date('2026-12-19T20:00:00Z');
    expect(findTimes('today', late, 'Asia/Kolkata')[0].date).toBe('2026-12-20');
    expect(findTimes('today', late, 'UTC')[0].date).toBe('2026-12-19');
    expect(findTimes('today', late, 'America/Los_Angeles')[0].date).toBe('2026-12-19');
    expect(findTimes('today', late, 'Pacific/Auckland')[0].date).toBe('2026-12-20');
    expect(civilDay(late, 'Pacific/Auckland')).toBe('2026-12-20');
  });

  it('keeps a part of a day as context, never as a time', () => {
    const [morning] = findTimes('this morning', NOW, 'Asia/Kolkata');
    expect(morning).toMatchObject({ kind: 'DAY', date: '2026-12-19', part: 'MORNING' });
    expect(morning.hh).toBeUndefined();
    expect(findTimes('last night', NOW, 'UTC')[0]).toMatchObject({ part: 'NIGHT' });
  });

  it('reads a weekday as the most recent one, and not at all when it is today', () => {
    expect(dates('on Thursday')).toEqual(['2026-12-17']);
    expect(dates('on Saturday')).toEqual([]);
    expect(dates('last Sunday')).toEqual(['2026-12-13']);
  });

  it('reads dates, never a future one', () => {
    expect(dates('on 3 December')).toEqual(['2026-12-03']);
    expect(dates('December 3rd')).toEqual(['2026-12-03']);
    expect(dates('2026-12-10')).toEqual(['2026-12-10']);
    expect(dates('on 25 December')).toEqual(['2025-12-25']);
    expect(dates('2026-12-25')).toEqual([]);
    expect(dates('on 31 February')).toEqual([]);
  });

  it('reads a clock time only with am or pm, or in 24-hour form with minutes', () => {
    expect(dates('at 9am')).toEqual(['9:0']);
    expect(dates('at 9:30 pm')).toEqual(['21:30']);
    expect(dates('12 am')).toEqual(['0:0']);
    expect(dates('12:15pm')).toEqual(['12:15']);
    expect(dates('at 21:05')).toEqual(['21:5']);
    expect(dates('at 9')).toEqual([]);
    expect(dates('at 25:00')).toEqual([]);
  });

  it('converts a wall-clock time in her zone to the right instant, across zones and daylight saving', () => {
    expect(zonedInstant('2026-12-19', 9, 0, 'Asia/Kolkata').toISOString()).toBe('2026-12-19T03:30:00.000Z');
    expect(zonedInstant('2026-12-19', 9, 0, 'UTC').toISOString()).toBe('2026-12-19T09:00:00.000Z');
    expect(zonedInstant('2026-12-19', 9, 0, 'America/Los_Angeles').toISOString()).toBe('2026-12-19T17:00:00.000Z');
    expect(zonedInstant('2026-12-19', 9, 0, 'Pacific/Auckland').toISOString()).toBe('2026-12-18T20:00:00.000Z');
    expect(zonedInstant('2026-07-01', 9, 0, 'America/Los_Angeles').toISOString()).toBe('2026-07-01T16:00:00.000Z');
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
