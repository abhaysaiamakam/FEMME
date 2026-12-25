import assert from 'node:assert/strict';
import { test } from 'node:test';

import { changedDays, dayLine, estimates, facts, gap, lensesFor, marksOf, monthDays, noteFor, planChanges, range, readDay, spansOf, symptomLine, symptomList, tapDay, turn, usualLength, weekStart, yearLine } from './calendar.js';

const T = '2026-12-25', none = estimates({ days: new Map(), cycle: null, today: T });
const rec = (id, periodStart, periodEnd = null, more = {}) => ({ id, periodStart, periodEnd, revision: 1, verification: 'UNVERIFIED', duplicateOfId: null, ...more });
const spans = (...r) => spansOf(r, new Map());

test('months and gaps are counted in calendar days', () => {
  assert.equal(monthDays('2028-02-01').length, 29);
  assert.equal(turn('2026-12-01', 1), '2027-01-01');
  assert.equal(gap('2026-12-31', '2027-01-02'), 2);
});

test('a day keeps the last mood, the strongest of a symptom, and never turns a missing strength into one', () => {
  const day = readDay({ recorded: [{ labelCode: 'RECORDED_CHECK_IN', checkInKind: 'MOOD', rating: 2 }, { labelCode: 'RECORDED_CHECK_IN', checkInKind: 'MOOD', rating: 4 }, { labelCode: 'RECORDED_SYMPTOM', termCode: 'HEADACHE', termDisplay: 'Headache', severity: 'SEVERE' }, { labelCode: 'RECORDED_SYMPTOM', termCode: 'HEADACHE', termDisplay: 'Headache', severity: null }, { labelCode: 'RECORDED_SYMPTOM', termCode: 'ACNE', termDisplay: 'Acne', severity: null }] });
  assert.equal(day.mood, 3);
  assert.equal(day.symptoms.get('HEADACHE').level, 2);
  assert.equal(day.symptoms.get('ACNE').level, null);
});

test('a period with no end covers only its start and the bleeding logged right after; hidden records are left out', () => {
  const days = new Map([['2026-12-24', { flow: 2 }], ['2026-12-25', { flow: 1 }], ['2026-12-27', { flow: 2 }]]);
  const all = spansOf([rec('a', '2026-12-23'), rec('b', '2026-11-01', '2026-11-04', { verification: 'REJECTED' }), rec('c', '2026-10-01', '2026-10-04', { duplicateOfId: 'x' })], days);
  assert.deepEqual(all.map((s) => [s.start, s.end]), [['2026-12-23', '2026-12-25']]);
});

test('a tap on its own fills a period but never a day that has not come', () => {
  assert.equal(tapDay(new Set(), '2026-11-14', 5, T).filled, 5);
  const late = tapDay(new Set(), '2026-12-24', 5, T);
  assert.deepEqual([...late.marks], ['2026-12-24', '2026-12-25']);
  assert.equal(tapDay(new Set(), '2026-12-26', 5, T).marks.size, 0);
  const beside = tapDay(new Set(range('2026-11-14', '2026-11-18')), '2026-11-19', 5, T);
  assert.equal(beside.marks.size, 6);
  assert.equal(tapDay(beside.marks, '2026-11-14', 5, T).marks.size, 5);
});

test('saving touches only what she changed', () => {
  const s = spans(rec('a', '2026-10-06', '2026-10-10'), rec('b', '2026-11-05', '2026-11-09'), rec('open', '2026-12-25'));
  assert.deepEqual(planChanges(s, marksOf(s)), { add: [], change: [], remove: [] });
  const after = marksOf(s);
  after.delete('2026-11-09'); after.add('2026-09-02');
  range('2026-10-06', '2026-10-10').forEach((d) => after.delete(d));
  const plan = planChanges(s, after);
  assert.deepEqual(plan.add, [{ periodStart: '2026-09-02', periodEnd: '2026-09-02' }]);
  assert.deepEqual(plan.change.map(({ record, ...p }) => [record.id, p]), [['b', { periodEnd: '2026-11-08' }]]);
  assert.deepEqual(plan.remove.map((r) => r.id), ['a']);
  assert.equal(changedDays(marksOf(s), after), 7);
});

test('a period cut in two keeps its record for the longer part; joining two keeps one', () => {
  const s = spans(rec('a', '2026-11-05', '2026-11-10'));
  const cut = marksOf(s); cut.delete('2026-11-06');
  const plan = planChanges(s, cut);
  assert.deepEqual(plan.change.map(({ record, ...p }) => [record.id, p]), [['a', { periodStart: '2026-11-07' }]]);
  assert.deepEqual(plan.add, [{ periodStart: '2026-11-05', periodEnd: '2026-11-05' }]);
  const two = spans(rec('a', '2026-11-05', '2026-11-08'), rec('b', '2026-11-10', '2026-11-10')), joined = planChanges(two, new Set(range('2026-11-05', '2026-11-10')));
  assert.deepEqual([joined.change.map((c) => [c.record.id, c.periodEnd]), joined.remove.map((r) => r.id), joined.add], [[['a', '2026-11-10']], ['b'], []]);
});

test('neighbouring records she did not touch are never merged, and an open period stays open', () => {
  const s = spans(rec('a', '2026-11-05', '2026-11-08'), rec('b', '2026-11-09', '2026-11-10'), rec('open', '2026-12-20'));
  const after = marksOf(s); after.add('2026-10-01');
  const plan = planChanges(s, after);
  assert.deepEqual([plan.add.length, plan.change.length, plan.remove.length], [1, 0, 0]);
  after.add('2026-12-21');
  assert.deepEqual(planChanges(s, after).change.map(({ record, ...p }) => [record.id, p]), [['open', { periodEnd: '2026-12-21' }]]);
});

test('the usual length needs three finished periods', () => {
  assert.equal(usualLength(spans(rec('a', '2026-10-01', '2026-10-05'), rec('b', '2026-11-01', '2026-11-05'))), null);
  assert.equal(usualLength(spans(rec('a', '2026-09-01', '2026-09-04'), rec('b', '2026-10-01', '2026-10-05'), rec('c', '2026-11-01', '2026-11-05'))), 5);
});

test('estimates appear only when her stage has them, and a passed one is told, not drawn', () => {
  const days = new Map([['2026-12-20', { next: true }], ['2026-12-22', { next: true }]]);
  assert.equal(estimates({ days, cycle: null, today: T }).passed, null);
  const late = estimates({ days, cycle: {}, today: T });
  assert.equal(late.next.size, 0);
  assert.match(noteFor({ stage: 'TRACKING', cycle: {}, est: late }), /has not been logged yet/);
  const first = estimates({ days: new Map(), cycle: { firstEstimate: { window: { from: '2027-01-07', to: '2027-01-09' } } }, today: T });
  assert.equal(first.next.size, 3);
  assert.match(noteFor({ stage: 'TRACKING', cycle: {}, est: first }), /guess from what you told FEMME/);
});

test('views follow her stage', () => {
  const first = (v) => lensesFor(v).map(([k]) => k).slice(0, -2);
  assert.deepEqual(first({ stage: 'TRACKING', cycle: {} }), ['cycle']);
  assert.deepEqual(first({ stage: 'PREGNANT', due: '2027-04-12' }), ['weeks']);
  assert.deepEqual(first({ stage: 'POSTPARTUM' }), ['bleeding']);
  assert.deepEqual(first({ stage: 'PERIMENOPAUSE', cycle: {} }), ['cycle', 'flushes']);
  assert.deepEqual(first({ stage: 'MENOPAUSE' }), ['flushes']);
});

test('weeks of pregnancy agree with Today: 172 days on 25 December for a due date of 12 April', () => {
  const line = dayLine({ day: T, today: T, stage: 'PREGNANT', spans: [], est: none, due: '2027-04-12' });
  assert.equal(line, '24 weeks and 4 days pregnant.');
  assert.equal(weekStart('2026-12-21', '2027-04-12'), 24);
  assert.equal(weekStart(T, '2027-04-12'), null);
});

test('counts are plain counts', () => {
  const d = (...names) => ({ symptoms: new Map(names.map((n) => [n, { key: n, name: n, level: 1 }])) });
  const s = spans(rec('a', '2026-11-05', '2026-11-09'), rec('b', '2026-12-06', '2026-12-10'));
  const list = symptomList(new Map([['2026-11-04', d('Headache')], ['2026-11-20', d('Headache', 'Acne')], ['2026-12-07', d('Headache')]]), '2026-11-01', T);
  assert.equal(list[0].name, 'Headache');
  assert.equal(symptomLine(list[0], marksOf(s), 'in the last 6 months'), 'Headache on 3 days in the last 6 months. 2 were in a period or the day before one.');
  assert.equal(yearLine(s, '2026', true), '2 periods logged in 2026. 31 days from one to the next.');
  assert.equal(yearLine(s, '2025', true), 'No periods logged in 2025.');
});

test('a day says everything on it, with estimates named as estimates', () => {
  const est = { ...none, next: new Set(['2027-01-03']) }, moods = [{ label: 'Low' }];
  assert.deepEqual(facts({ day: '2027-01-03', today: T, info: null, marks: new Set(), spans: [], est, visits: [{ day: '2027-01-03' }], moods }), ['your period may start, estimate', 'visit']);
});
