import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildDay, shift } from './day.js';

const T = '2026-12-25';
const today = (stage, cards = [], more = {}) => ({ date: T, stage, cards, unavailable: [], quickActions: ['log-symptom', 'log-period'], ...more });
const calendar = (start, marks = {}) => ({ days: Array.from({ length: 151 }, (_, i) => { const date = shift(T, i - 90); return { date, recorded: marks[date]?.recorded ?? [], estimated: marks[date]?.estimated ?? [], phase: { label: 'UNKNOWN' }, cycleDay: start && date >= start && date < T ? { periodStart: start } : { periodStart: null } }; }) });
const cycle = (data) => ({ key: 'cycle', data: { cycleDay: 19, nextPeriod: null, firstEstimate: null, ...data } });
const expect = [{ type: 'NEXT_PERIOD' }];

test('a prediction: today is counted in her own date and the window comes from the estimate', () => {
  const day = buildDay({ today: today('TRACKING', [cycle({ nextPeriod: { estimatedOn: '2027-01-04' } })]), calendar: calendar('2026-12-06', { '2027-01-03': { estimated: expect }, '2027-01-06': { estimated: expect }, '2026-12-06': { recorded: [{ labelCode: 'RECORDED_PERIOD' }, { labelCode: 'RECORDED_BLEEDING', intensity: 'HEAVY' }] } }) });
  assert.equal(day.at, 19);
  assert.equal(day.petals[19].top, 'Day 20, today');
  assert.match(day.title, /between 3 and 6.January/);
  assert.match(day.petals[0].sub, /period, heavy flow/);
  assert.equal(day.petals.length, 32);
});

test('an estimate that has passed is never shown as if it were still coming', () => {
  const day = buildDay({ today: today('TRACKING', [cycle({ nextPeriod: { estimatedOn: '2026-12-20' } })]), calendar: calendar('2026-11-22') });
  assert.equal(day.title, 'Your period has not been logged yet');
  assert.ok(day.petals.every((p) => p.k !== 'maybe'));
});

test('no window is invented when there is no estimate', () => {
  const day = buildDay({ today: today('TRACKING', [cycle({ firstEstimate: { status: 'NO_USUAL_LENGTH', window: null, periodDatesStillNeeded: 3, message: 'Add earlier period dates.' } })]), calendar: calendar('2026-12-13') });
  assert.equal(day.sub, 'Add earlier period dates.');
  assert.ok(day.petals.every((p) => p.k !== 'maybe'));
  assert.equal(day.rows[0].a, '3 more period dates needed');
});

test('a very long gap shows only the latest days, ending with today', () => {
  const day = buildDay({ today: today('TRACKING', [cycle({ firstEstimate: { window: null, message: '' } })]), calendar: calendar('2026-10-01') });
  assert.equal(day.petals.length, 45);
  assert.equal(day.petals[day.at].top, 'Day 86, today');
});

test('pregnancy: weeks from the due date, no cycle and no period button', () => {
  const day = buildDay({ today: today('PREGNANT', [{ key: 'pregnancy', data: { gestationalAge: { weeks: 24, days: 4 }, trimester: 2, estimatedDueDate: '2027-04-12' } }]) });
  assert.equal(day.title, '24 weeks and 4 days');
  assert.equal(day.petals[24].sub, '21 Dec to 27 Dec');
  assert.ok(!day.tiles.includes('log-period'));
});

test('after a pregnancy ended nothing about pregnancy, babies or cycles is shown', () => {
  const day = buildDay({ today: today('PREGNANCY_ENDED'), calendar: calendar(null) });
  assert.equal(day.unit, 'day');
  assert.doesNotMatch(`${day.title} ${day.sub} ${day.tiles.join()}`, /pregnan|baby|feed|cycle of/i);
});

test('after a stillbirth no feeding button is offered', () => {
  const day = buildDay({ today: today('POSTPARTUM'), overview: { birth: { daysSince: 1, outcome: 'STILLBIRTH' } }, sleep: [{ startedOn: { value: '2026-12-24', precision: 'DAY' }, durationMinutes: 365 }] });
  assert.equal(day.go, 'log-sleep');
  assert.ok(!day.tiles.includes('feed'));
  assert.match(day.title, /^6.h.05.min of sleep logged last night$/);
  assert.match(day.sub, /1 day since/);
});

test('hot flushes are counted from her entries; quick actions she chose win', () => {
  const flush = { labelCode: 'RECORDED_SYMPTOM', termCode: 'HOT_FLUSHES' };
  const day = buildDay({ today: today('MENOPAUSE', [], { quickActions: ['log-water', 'log-food'] }), calendar: calendar(null, { [T]: { recorded: [flush, flush] }, '2026-12-15': { recorded: [flush] } }), experience: { quickActions: { origin: 'EXPLICIT' }, journeys: [] } });
  assert.equal(day.title, '2 hot flushes logged in 7 days');
  assert.match(day.sub, /You logged 1 /);
  assert.deepEqual([day.go, day.go2], ['log-water', 'log-food']);
});

test('everything else missing still gives a usable day', () => {
  const day = buildDay({ today: today('UNSPECIFIED') });
  assert.equal(day.petals.length, 14);
  assert.equal(day.go, 'log-symptom');
});

test('bleeding late in a cycle is told as bleeding, never as her period', () => {
  const hero = (start, intensity) => buildDay({ today: today('TRACKING', [cycle({})]), calendar: calendar(start, { [T]: { recorded: [{ labelCode: 'RECORDED_BLEEDING', intensity }] } }) });
  const late = hero('2026-12-06', 'MEDIUM');
  assert.equal(late.title, 'You are on day 20 of your cycle');
  assert.match(late.petals[19].sub, /bleeding, medium flow/);
  assert.equal(hero('2026-12-23', 'MEDIUM').title, 'Day 3 of your period');
  assert.equal(hero('2026-12-23', 'SPOTTING').title, 'You are on day 3 of your cycle');
});

test('a wide estimate, as with irregular cycles, always keeps today on the lotus', () => {
  const wide = (start, to) => buildDay({ today: today('TRACKING', [cycle({ nextPeriod: { estimatedOn: '2027-01-24' } })]), calendar: calendar(start, { '2027-01-09': { estimated: expect }, [to]: { estimated: expect } }) });
  for (const start of ['2026-12-24', '2026-12-13', '2026-11-20', '2026-10-20']) {
    const day = wide(start, '2027-02-18');
    assert.match(day.petals[day.at].top, /, today$/, start);
    assert.ok(day.petals.length <= 45);
  }
});
