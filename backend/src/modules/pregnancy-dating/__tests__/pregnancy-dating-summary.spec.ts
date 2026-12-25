import { describe, expect, it } from 'vitest';

import { STANDARD_MARKERS } from '../pregnancy-dating-rules.js';
import { addDays, dayZeroOf, dueDateOf, methodOf, summariseDating, todayIn, trimesterOf, weeksAndDays, type SummaryEntry } from '../pregnancy-dating-summary.js';

const entry = (over: Partial<SummaryEntry> & Pick<SummaryEntry, 'basis' | 'basisDate'>): SummaryEntry => ({ id: over.id ?? 'a', ageDays: null, createdAt: '2026-01-01T00:00:00.000Z', ...over });

describe('the due date from each basis, worked out independently (M12.2 AC4)', () => {
  // expected values were computed separately, with Python's date arithmetic
  it.each([
    ['a last period', entry({ basis: 'LAST_PERIOD', basisDate: '2026-01-01' }), '2026-01-01', '2026-10-08'],
    ['a last period across a leap day', entry({ basis: 'LAST_PERIOD', basisDate: '2024-02-28' }), '2024-02-28', '2024-12-04'],
    ['a last period across a leap year end', entry({ basis: 'LAST_PERIOD', basisDate: '2023-06-01' }), '2023-06-01', '2024-03-07'],
    ['a last period on the last day of a year', entry({ basis: 'LAST_PERIOD', basisDate: '2025-12-31' }), '2025-12-31', '2026-10-07'],
    ['an ultrasound of 63 days on 10 March', entry({ basis: 'ULTRASOUND', basisDate: '2026-03-10', ageDays: 63 }), '2026-01-06', '2026-10-13'],
    ['a day-5 embryo transferred on 1 February', entry({ basis: 'IVF_TRANSFER', basisDate: '2026-02-01', ageDays: 5 }), '2026-01-13', '2026-10-20'],
    ['a day-3 embryo transferred on 1 February', entry({ basis: 'IVF_TRANSFER', basisDate: '2026-02-01', ageDays: 3 }), '2026-01-15', '2026-10-22'],
    ['a clinician due date of 15 September', entry({ basis: 'CLINICIAN_DUE_DATE', basisDate: '2026-09-15' }), '2025-12-09', '2026-09-15'],
  ])('%s', (_name, basis, dayZero, due) => {
    expect(dayZeroOf(basis)).toBe(dayZero);
    expect(dueDateOf(basis)).toBe(due);
  });

  it('adds days across month ends, year ends and leap days', () => {
    expect(addDays('2024-02-28', 2)).toBe('2024-03-01');
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
  });
});

describe('weeks, days and trimesters at their boundaries (M12.2 AC4)', () => {
  it('counts weeks and days', () => {
    expect(weeksAndDays(0)).toEqual({ weeks: 0, days: 0 });
    expect(weeksAndDays(6)).toEqual({ weeks: 0, days: 6 });
    expect(weeksAndDays(7)).toEqual({ weeks: 1, days: 0 });
    expect(weeksAndDays(90)).toEqual({ weeks: 12, days: 6 });
    expect(weeksAndDays(91)).toEqual({ weeks: 13, days: 0 });
    expect(weeksAndDays(280)).toEqual({ weeks: 40, days: 0 });
  });

  it.each([[0, 1], [90, 1], [91, 2], [195, 2], [196, 3], [280, 3], [300, 3]] as const)('day %i is in trimester %i', (day, trimester) => {
    expect(trimesterOf(day)).toBe(trimester);
  });

  it('puts each trimester boundary on a whole week', () => {
    expect(STANDARD_MARKERS.every((marker) => marker.atDay % 7 === 0)).toBe(true);
    expect(STANDARD_MARKERS.map((marker) => marker.atDay / 7)).toEqual([13, 28, 37, 39, 41, 42]);
  });
});

describe('the summary (M12.2 AC1 to AC3)', () => {
  it('has no week, trimester or due date without a basis', () => {
    expect(summariseDating([], '2026-12-18')).toEqual({ state: 'NO_BASIS', governing: null, gestationalAge: null, trimester: null, estimatedDueDate: null, beyondUsualLength: false, method: null, markers: [], otherBases: [] });
  });

  it('works out the week, trimester, due date, method and reached markers from the governing basis', () => {
    const summary = summariseDating([entry({ basis: 'LAST_PERIOD', basisDate: '2026-01-01' })], '2026-04-02');
    expect(summary).toMatchObject({ state: 'DATED', trimester: 2, estimatedDueDate: '2026-10-08', beyondUsualLength: false });
    expect(summary.gestationalAge).toEqual({ totalDays: 91, weeks: 13, days: 0 });
    expect(summary.markers.map((marker) => marker.reached)).toEqual([true, false, false, false, false, false]);
    expect(summary.method).toBe(methodOf({ basis: 'LAST_PERIOD', ageDays: null }));
    expect(summary.governing).toMatchObject({ basis: 'LAST_PERIOD', fromClinician: false });
  });

  it('is the same on the day before a boundary and the day of it', () => {
    const day = (iso: string) => summariseDating([entry({ basis: 'LAST_PERIOD', basisDate: '2026-01-01' })], iso);
    expect(day('2026-04-01').trimester).toBe(1);
    expect(day('2026-04-02').trimester).toBe(2);
    expect(day('2026-07-15').trimester).toBe(2);
    expect(day('2026-07-16').trimester).toBe(3);
  });

  it('says a pregnancy is beyond the usual length from the draft threshold, and not before', () => {
    const day = (iso: string) => summariseDating([entry({ basis: 'LAST_PERIOD', basisDate: '2026-01-01' })], iso);
    expect(day('2026-10-21').beyondUsualLength).toBe(false);
    expect(day('2026-10-22').beyondUsualLength).toBe(true);
  });

  it('uses a clinician due date as given, over a later scan, and compares the others with it without changing it', () => {
    const entries = [
      entry({ id: 'lmp', basis: 'LAST_PERIOD', basisDate: '2026-01-01', createdAt: '2026-02-01T00:00:00.000Z' }),
      entry({ id: 'doc', basis: 'CLINICIAN_DUE_DATE', basisDate: '2026-10-15', createdAt: '2026-03-01T00:00:00.000Z' }),
      entry({ id: 'scan', basis: 'ULTRASOUND', basisDate: '2026-04-01', ageDays: 90, createdAt: '2026-04-02T00:00:00.000Z' }),
    ];
    const summary = summariseDating(entries, '2026-06-01');
    expect(summary.governing).toMatchObject({ id: 'doc', fromClinician: true });
    expect(summary.estimatedDueDate).toBe('2026-10-15');
    const byId = Object.fromEntries(summary.otherBases.map((other) => [other.id, other]));
    expect(byId.lmp).toMatchObject({ estimatedDueDate: '2026-10-08', differenceDays: -7 });
    expect(byId.scan.estimatedDueDate).toBe(dueDateOf(entries[2]));
    // nothing re-dated: the governing due date is exactly the one she gave
    expect(summary.governing!.basisDate).toBe('2026-10-15');
  });

  it('notes a difference only above the band for the governing age, never acting on it', () => {
    const base = entry({ id: 'gov', basis: 'LAST_PERIOD', basisDate: '2026-01-01', createdAt: '2026-05-01T00:00:00.000Z' });
    // governing age on 2026-02-15 is 45 days (first band: more than 5 days is noted)
    const near = entry({ id: 'n', basis: 'LAST_PERIOD', basisDate: '2026-01-06', createdAt: '2026-01-02T00:00:00.000Z' });
    const far = entry({ id: 'f', basis: 'LAST_PERIOD', basisDate: '2026-01-07', createdAt: '2026-01-03T00:00:00.000Z' });
    const summary = summariseDating([base, near, far], '2026-02-15');
    expect(Object.fromEntries(summary.otherBases.map((other) => [other.id, [other.differenceDays, other.noted]]))).toEqual({ n: [5, false], f: [6, true] });
  });
});

describe("today in her own zone (M12.2 AC4)", () => {
  it('turns one instant into the right day in different zones', () => {
    const instant = new Date('2026-12-18T20:00:00Z');
    expect(todayIn(instant, 'UTC')).toBe('2026-12-18');
    expect(todayIn(instant, 'Asia/Kolkata')).toBe('2026-12-19');
    expect(todayIn(instant, 'America/Los_Angeles')).toBe('2026-12-18');
    expect(todayIn(instant, 'Pacific/Kiritimati')).toBe('2026-12-19');
  });

  it('crosses a daylight-saving change without moving a pregnancy day', () => {
    // 2026-03-08 in Los Angeles is a 23-hour day
    expect(todayIn(new Date('2026-03-08T07:59:00Z'), 'America/Los_Angeles')).toBe('2026-03-07');
    expect(todayIn(new Date('2026-03-08T08:01:00Z'), 'America/Los_Angeles')).toBe('2026-03-08');
    expect(summariseDating([entry({ basis: 'LAST_PERIOD', basisDate: '2026-01-01' })], '2026-03-09').gestationalAge!.totalDays).toBe(67);
  });
});
