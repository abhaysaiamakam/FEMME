import assert from 'node:assert/strict';
import test from 'node:test';

import { back, dayOf, doseLines, firstSymptoms, nightTime, periodQuestion, quarter, readWords, stamp, usualFoods, usualSleep } from './log.js';

const terms = [['HEADACHE', 'Headache', ['head ache']], ['CRAMPS', 'Cramps', ['cramp']], ['NAUSEA', 'Nausea', ['feeling sick']], ['CHEST_PAIN', 'Chest pain', []], ['SPOTTING', 'Spotting', []], ['HOT_FLUSHES', 'Hot flushes', []]].map(([code, display, synonyms]) => ({ code, display, synonyms }));
const read = (text, meds) => readWords(text, { terms, meds, today: '2026-12-25' });

test('her words become entries, and only what she wrote', () => {
  const r = read('I’ve had a headache since morning');
  assert.deepEqual([r.found.map((x) => x.code), r.when?.label, r.water, r.strength], [['HEADACHE'], 'Earlier today', 0, null]);
  assert.deepEqual(read('two glasses of water and severe cramps yesterday').found.map((x) => x.code), ['CRAMPS']);
  assert.equal(read('two glasses of water').water, 2);
  assert.equal(read('two glasses of wine').water, 0);
  assert.equal(read('severe cramps yesterday').strength, 'SEVERE');
  assert.equal(read('severe cramps yesterday').when.day, '2026-12-24');
});
test('what she says she does not have is never logged', () => {
  assert.equal(read('no headache today').found.length, 0);
  assert.equal(read('I don’t have a headache').found.length, 0);
  assert.deepEqual(read('no headache, but cramps').found.map((x) => x.code), ['CRAMPS']);
  assert.equal(read('lovely day').found.length, 0);
});
test('a medicine is found only when it is hers and she says she took it', () => {
  const meds = [{ id: 'm', name: 'Metformin' }];
  assert.equal(read('I took metformin', meds).took.length, 1);
  assert.equal(read('thinking about metformin', meds).took.length, 0);
  assert.equal(read('did not take metformin', meds).took.length, 0);
});
test('time is kept only as exactly as she said it', () => {
  const now = new Date('2026-12-25T05:00:00Z');
  assert.deepEqual(stamp('occurred', '2026-12-25', true, now), { occurredAt: now.toISOString() });
  assert.deepEqual(stamp('started', '2026-12-24', false, now), { startedOn: { value: '2026-12-24', precision: 'DAY' } });
  assert.equal(dayOf({ startedOn: { value: '2026-12-24', precision: 'DAY' }, startedAt: null }), '2026-12-24');
  assert.equal(dayOf({ startedOn: { value: '2026-12', precision: 'MONTH' }, startedAt: null }), null);
});
test('a bleeding day asks before it becomes a period', () => {
  const c = (periodStart, periodEnd = null) => ({ periodStart, periodEnd });
  assert.equal(periodQuestion([], '2026-12-25', 'SPOTTING'), null);
  assert.equal(periodQuestion([], '2026-12-25', 'LIGHT').ask, 'start');
  assert.equal(periodQuestion([c('2026-11-26', '2026-11-30')], '2026-12-25', 'MEDIUM').ask, 'start');
  assert.equal(periodQuestion([c('2026-12-23')], '2026-12-25', 'LIGHT').ask, 'end');
  assert.equal(periodQuestion([c('2026-12-23')], '2026-12-25', 'HEAVY'), null);
  assert.equal(periodQuestion([c('2026-12-23')], '2026-12-25', null).ask, 'over');
  assert.equal(periodQuestion([c('2026-12-25')], '2026-12-25', 'LIGHT'), null);
  assert.equal(periodQuestion([c('2026-12-10')], '2026-12-25', null), null);
  assert.equal(periodQuestion([c('2026-12-20', '2026-12-24')], '2026-12-25', 'LIGHT').ask, 'longer');
  assert.equal(periodQuestion([c('2026-12-20', '2026-12-26')], '2026-12-25', 'LIGHT'), null);
  assert.equal(periodQuestion([c('2026-10-01')], '2026-12-25', 'LIGHT').ask, 'start');
  assert.equal(periodQuestion([c('2026-12-24')], '2026-12-23', 'LIGHT'), null);
});
test('medicine lines follow her schedule', () => {
  const s = { id: 's', isActive: true, frequencyType: 'DAILY', timesOfDay: ['21:00', '08:00'], startsAt: new Date('2026-12-20T00:00:00').toISOString() };
  const now = new Date('2026-12-25T12:00:00'), at = new Date('2026-12-25T08:00:00').toISOString();
  const lines = doseLines({ schedules: [s], doses: [{ id: 'd', status: 'SKIPPED', scheduledFor: at, takenAt: null }] }, '2026-12-25', now);
  assert.deepEqual(lines.map((l) => [l.dose?.id ?? null, l.later]), [['d', false], [null, true]]);
  assert.equal(doseLines({ schedules: [s], doses: [] }, '2026-12-19', now)[0].off, true);
  const friday = { ...s, frequencyType: 'SELECTED_DAYS', daysOfWeek: [5], timesOfDay: ['08:00'] }; // 25 December 2026 is a Friday
  assert.equal(doseLines({ schedules: [friday], doses: [] }, '2026-12-25', now)[0].scheduleId, 's');
  assert.equal(doseLines({ schedules: [friday], doses: [] }, '2026-12-24', now)[0].off, true);
  const loose = doseLines({ schedules: [], doses: [{ id: 'x', status: 'TAKEN', scheduledFor: null, takenAt: now.toISOString() }] }, '2026-12-25', now);
  assert.deepEqual(loose.map((l) => l.dose?.id ?? null), ['x', null]);
});
test('usual things come from her own records or not at all', () => {
  assert.deepEqual(usualFoods([{ mealType: 'LUNCH', description: 'Curd' }], 'LUNCH'), []);
  assert.deepEqual(usualFoods([{ mealType: 'LUNCH', description: 'Curd' }, { mealType: 'LUNCH', description: 'curd' }], 'LUNCH'), ['Curd']);
  const night = (d) => ({ startedAt: new Date(`${back(d, 1)}T23:00:00`).toISOString(), endedAt: new Date(`${d}T06:30:00`).toISOString() });
  assert.equal(usualSleep([night('2026-12-24')]), null);
  assert.deepEqual(usualSleep(['2026-12-22', '2026-12-23', '2026-12-24'].map(night)), [12, 42]);
  assert.equal(quarter(nightTime('2026-12-25', 42)), 42);
  const often = Array.from({ length: 3 }, () => ({ termCode: 'CHEST_PAIN', startedAt: '2026-12-20T10:00:00Z' }));
  assert.equal(firstSymptoms(often, 'TRACKING', terms, '2026-09-01')[0].code, 'CHEST_PAIN');
});
