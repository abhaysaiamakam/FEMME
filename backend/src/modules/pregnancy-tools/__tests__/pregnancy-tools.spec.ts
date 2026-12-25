import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { parseContractionThreshold, summariseContractions, type TimedContraction } from '../contraction-pattern.js';
import { timedRange } from '../timed-instants.js';
import { FALLBACK_GUIDANCE } from '../urgent-guidance.js';

const THRESHOLD = { intervalMinutesAtMost: 5, durationSecondsAtLeast: 60, sustainedMinutes: 60 };
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 20, 8, 0, 0) + minutes * 60_000);
const run = (count: number, everyMinutes: number, lastsSeconds: number, firstAt = 0): TimedContraction[] =>
  Array.from({ length: count }, (_, i) => ({ startedAt: at(firstAt + i * everyMinutes), endedAt: new Date(at(firstAt + i * everyMinutes).getTime() + lastsSeconds * 1000) }));

describe('contraction pattern (H3, PRG-041)', () => {
  it('works out each duration and the interval from the previous start, to the second', () => {
    const summary = summariseContractions([{ startedAt: at(0), endedAt: new Date(at(0).getTime() + 45_000) }, { startedAt: at(7), endedAt: new Date(at(7).getTime() + 62_000) }], null);
    expect(summary.rows.map((r) => [r.durationSeconds, r.secondsSincePreviousStart])).toEqual([[45, null], [62, 420]]);
    expect(summary.averageIntervalSeconds).toBe(420);
    expect(summary.averageDurationSeconds).toBe(54);
  });

  it('says nothing about the pattern without an approved rule', () => {
    expect(summariseContractions(run(20, 4, 70), null).reachesThreshold).toBeNull();
  });

  it('reaches the limit only when close enough, long enough and for long enough', () => {
    expect(summariseContractions(run(16, 4, 70), THRESHOLD).reachesThreshold).toBe(true);
    expect(summariseContractions(run(10, 4, 70), THRESHOLD).reachesThreshold).toBe(false); // 36 minutes
    expect(summariseContractions(run(16, 4, 40), THRESHOLD).reachesThreshold).toBe(false); // too short
    expect(summariseContractions(run(16, 8, 70), THRESHOLD).reachesThreshold).toBe(false); // too far apart
    expect(summariseContractions([], THRESHOLD).reachesThreshold).toBe(false);
  });

  it('looks at the most recent run: an old gap does not hide a current pattern', () => {
    const earlier = run(3, 20, 70);
    const now = run(16, 4, 70, 120);
    expect(summariseContractions([...earlier, ...now], THRESHOLD).reachesThreshold).toBe(true);
  });

  it('reads only a rule with exactly its three positive numbers', () => {
    expect(parseContractionThreshold(THRESHOLD)).toEqual(THRESHOLD);
    for (const bad of [null, [], {}, { ...THRESHOLD, extra: 1 }, { ...THRESHOLD, sustainedMinutes: 0 }, { ...THRESHOLD, intervalMinutesAtMost: '5' }]) expect(parseContractionThreshold(bad)).toBeNull();
  });
});

describe('timed instants', () => {
  const now = new Date('2026-12-20T10:00:00Z');
  it('accepts a finished range', () => {
    expect(timedRange('2026-12-20T09:00:00Z', '2026-12-20T09:01:00Z', now, 60).endedAt.toISOString()).toBe('2026-12-20T09:01:00.000Z');
  });
  it.each([
    ['not a date', 'nope', '2026-12-20T09:01:00Z'],
    ['end before start', '2026-12-20T09:05:00Z', '2026-12-20T09:01:00Z'],
    ['in the future', '2026-12-20T09:55:00Z', '2026-12-20T11:00:00Z'],
    ['too long', '2026-12-20T05:00:00Z', '2026-12-20T09:00:00Z'],
    ['before 1900', '1850-01-01T00:00:00Z', '1850-01-01T00:01:00Z'],
  ])('refuses %s', (_name, start, end) => {
    expect(() => timedRange(start, end, now, 60)).toThrow(BadRequestException);
  });
});

describe('urgent guidance fallback', () => {
  it('never says anything is normal and never says to wait', () => {
    for (const item of Object.values(FALLBACK_GUIDANCE)) {
      expect(item.body).not.toMatch(/\bnormal\b|\bfine\b|\bnothing to worry\b|\bwait (and|until|for)\b(?!.*not)/i);
      expect(item.body).toMatch(/contact/i);
    }
    expect(FALLBACK_GUIDANCE['safety-reduced-movements'].body).toMatch(/do not wait/i);
  });
});
