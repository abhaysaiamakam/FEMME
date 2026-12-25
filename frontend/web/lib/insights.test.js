import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shift } from './day.js';
import { agrees, daysOf, fromStart, headOf, hillOf, leadOf, listsFor, loggedOf, monthsIn, monthsOf, periodsOf, relationsOf, sameCount, stateOf, symptomDays, topicsOf, usedOf, wayOf } from './insights.js';

const T = '2026-06-20', D = (value) => ({ value, precision: 'DAY' }), W = { daysBefore: 2, daysAfter: 2 }, window = { from: '2026-01-01', to: T };
const finding = (subjectKey, analyses, more = {}) => ({ id: subjectKey, analysisKey: 'cross-condition-relationship', subjectKey, current: true, status: 'CURRENT', computedAt: `${T}T09:00:00Z`, result: { window, completeCycles: 6, analyses }, ...more });
const again = (more) => ({ analysis: { type: 'recurrence', of: 'symptoms.headache', window: W, halves: { minCycles: 3 } }, status: 'DONE', result: null, ...more });
const luck = (verdict, more) => ({ analysis: { type: 'exposure', window: W }, status: 'DONE', sample: { eventDays: 20, eventDaysInside: 9 }, result: { verdict, expected: 0.16, p_value: 0.001 }, ...more });
const freq = (n, of, median = 2, maximum = 4) => ({ analysis: { type: 'frequency' }, status: 'DONE', result: { periods_with_any: n, periods: of, median, maximum } });
const together = (first, second, tau = 0.1, status = 'DONE') => ({ analysis: { type: 'together', per: 'month', first, second, minPairs: 3 }, status, periods: 2, result: status === 'DONE' ? { kind: 'pair', tau, pairs: 5 } : null });
const count = { cycles: 5, withEvent: 4, stated: true, earlier: { cycles: 2, withEvent: 2 }, later: { cycles: 3, withEvent: 2 } };
const head = (stated = true, verdict = 'MORE_THAN_EXPECTED') => finding('cycle-headache', [again({ result: { ...count, stated } }), luck(verdict), freq(6, 6)]);
const starts = ['2026-01-05', '2026-02-02', '2026-03-02', '2026-04-01', '2026-05-01', '2026-06-01'], cycles = starts.map((periodStart, i) => ({ id: `c${i}`, periodStart, periodEnd: shift(periodStart, 4), verification: 'UNVERIFIED', computed: { state: 'INCLUDED' } }));
const ache = (day, more = {}) => ({ termCode: 'HEADACHE', startedOn: D(day), verification: 'UNVERIFIED', source: 'USER_ENTERED', ...more });
const entries = ['2026-01-05', '2026-02-01', '2026-02-02', '2026-03-04', '2026-04-05', '2026-05-01', '2026-05-30'].map((d) => ache(d));

test('only the server’s own two checks together make something keep coming back', () => {
  assert.equal(headOf(relationsOf([head()])).repeats, true);
  assert.equal(headOf(relationsOf([head(true, 'NO_CLEAR_DIFFERENCE')])).repeats, false);
  assert.equal(headOf(relationsOf([head(false)])).repeats, false);
  assert.equal(headOf(relationsOf([])), null);
  assert.deepEqual(headOf(relationsOf([head()])).luck, { all: 20, near: 9, chance: 3 });
});
test('a current finding stands before an old one', () => {
  const old = { ...head(false), current: false, status: 'STALE', id: 'old' };
  assert.equal(relationsOf([head(), old]).get('cycle-headache').id, 'cycle-headache');
  assert.equal(relationsOf([old, head()]).get('cycle-headache').id, 'cycle-headache');
  assert.equal(headOf(relationsOf([old])).late, true);
  assert.equal(relationsOf([{ ...head(), analysisKey: 'pcos-monthly' }]).size, 0);
});
test('what the screen can say', () => {
  const at = (list, more = {}) => stateOf({ relations: relationsOf(list), allowed: true, stage: 'TRACKING', cycles: 6, ...more });
  const few = finding('cycle-headache', [again({ status: 'NOT_ENOUGH_DATA', needed: { kind: 'MORE_CYCLES', cycles: 4 } })]), days = finding('cycle-headache', [again({ status: 'NOT_ENOUGH_DATA', needed: { kind: 'LOG_AWAY_FROM_WINDOW', daysPerCycle: 8 } })]);
  assert.equal(at([head()], { allowed: false }), 'off');
  assert.equal(at([head()]), 'full');
  assert.equal(at([head(false)]), 'none');
  assert.equal(at([few]), 'early');
  assert.equal(at([days]), 'days');
  assert.equal(at([], { cycles: 2 }), 'early');
  assert.equal(at([]), 'little');
  assert.equal(at([], { cycles: 0, stage: 'MENOPAUSE' }), 'little');
  assert.equal(at([few], { stage: 'PREGNANT' }), 'wait');
  assert.equal(at([head()], { stage: 'PREGNANT' }), 'full');
  assert.deepEqual(wayOf(headOf(relationsOf([few])), 9), { have: 2, need: 6 });
  assert.deepEqual(wayOf(null, 3), { have: 3, need: 6 });
});
test('the days behind it are counted as the server counts them', () => {
  const list = periodsOf({ cycles, days: symptomDays(entries, 'HEADACHE'), window: W, ...window });
  assert.deepEqual(list.map((p) => [p.start, p.hit]), [['2026-02-02', true], ['2026-03-02', true], ['2026-04-01', false], ['2026-05-01', true], ['2026-06-01', true]]);
  assert.equal(agrees(list, count), true);
  assert.equal(agrees(list, { ...count, withEvent: 3 }), false);
  assert.equal(agrees(list, null), false);
  const hill = hillOf(list, W);
  assert.equal(hill.length, 15);
  assert.deepEqual(hill.filter((h) => h.count).map((h) => [h.n, h.count, h.close]), [[-2, 1, true], [-1, 1, true], [0, 2, true], [2, 1, true], [4, 1, false]]);
  assert.equal(periodsOf({ cycles, days: new Set(), window: W, from: window.from, to: '2026-06-02' }).length, 4, 'a period whose days have not all passed is not counted');
  assert.equal(periodsOf({ cycles, days: new Set(), window: W, ...window, pregnantSince: '2026-06-01' }).length, 4, 'nor one a pregnancy touches');
  assert.deepEqual([-1, 0, 2].map(fromStart), ['1 day before', 'The first day', '2 days after']);
});
test('a rejected, copied or unconfirmed entry is not one of her days', () => {
  assert.equal(symptomDays([ache('2026-02-01', { verification: 'REJECTED' }), ache('2026-02-02', { duplicateOfId: 'x' }), ache('2026-02-03', { source: 'AI_EXTRACTED' }), ache('2026-02-04')], 'HEADACHE').size, 1);
});
test('months are whole ones, and the most is said only when it stands alone', () => {
  assert.deepEqual(monthsIn('2025-11-10', '2026-02-27'), ['2025-12', '2026-01']);
  assert.deepEqual(monthsIn('2025-12-01', '2025-12-31'), ['2025-12']);
  const pair = { first: 'symptoms.headache', second: 'sleep__lt360', window }, night = (d, durationMinutes) => ({ startedOn: D(d), durationMinutes, verification: 'UNVERIFIED' });
  const got = monthsOf(pair, { symptoms: entries, sleep: [night('2026-02-03', 300), night('2026-02-04', 360), night('2026-05-04', null)] });
  assert.deepEqual(got.months.map((m) => [m.a, m.b]), [[1, 0], [2, 1], [1, 0], [1, 0], [2, 0]]);
  assert.equal(got.most, '');
  assert.equal(monthsOf(pair, { symptoms: [...entries, ache('2026-02-20')], sleep: [night('2026-02-03', 300)] }).most, 'February 2026 had the most headache days: 3, next to 1 night under 6 hours.');
  assert.deepEqual(listsFor(pair), ['sleep']);
  assert.equal(got.blank, 'Nothing about sleep was written down in 3 of these months, so a 0 there means nobody knows.');
  assert.equal(monthsOf(pair, { symptoms: [...entries, ache('2026-02-20')], sleep: [night('2026-03-03', 300)] }).most, '', 'no month is named next to one nobody knows');
  assert.equal(monthsOf({ ...pair, second: 'symptoms.heavy_bleeding' }, { symptoms: entries }).blank, '');
});
test('a day’s water is its drinks added up, and an unknown amount leaves the day out', () => {
  const drink = (d, amount, unitCode = 'mL') => ({ occurredOn: D(d), amount, unitCode, verification: 'UNVERIFIED' });
  assert.deepEqual([...daysOf('hydration__lt1000', { drink: [drink('2026-02-01', '500'), drink('2026-02-01', '600'), drink('2026-02-02', '250'), drink('2026-02-03', '0.4', 'L'), drink('2026-02-04', '1', null)] })], ['2026-02-02', '2026-02-03']);
});
test('topics: a thread for each comparison, thick only when it repeats, and no second name for one count', () => {
  const all = relationsOf([head(), finding('headache-short-sleep', [together('symptoms.headache', 'sleep__lt360')]), finding('headache-poor-sleep-quality', [together('symptoms.headache', 'sleep.poor')]), finding('headache-high-stress', [together('symptoms.headache', 'wellbeing-check-ins.stress-high', 0.2, 'NOT_ENOUGH_DATA')]),
    finding('headache-around-medicine-start', [{ analysis: { type: 'before-after', days: 90 }, status: 'NOT_ENOUGH_DATA', result: { changes: [{ on: '2026-02-10', reason: 'TOO_SOON_OR_TOO_EARLY' }] } }]), finding('cycle-pelvic-pain', [freq(5, 6, 1.5)]), finding('pcos-cycle-lengths', [{ analysis: { type: 'cycle-lengths', shorterThan: 21, longerThan: 35 }, status: 'DONE', result: { cycles: 5, shortest: 28, longest: 38, longer: 1, shorter: 0 } }])]);
  const got = topicsOf({ relations: all, entries, labs: [], today: T });
  assert.deepEqual(got.map((t) => [t.name, t.sub]), [['Headaches', '7 days'], ['Pelvic pain', ''], ['Cycle length', '28 to 38 days']]);
  assert.deepEqual(got[0].threads.map((t) => [t.name, t.sub, t.kind]), [['Your period', 'In 4 of 5 periods', 'repeats'], ['Short nights', 'Compared', 'pair'], ['High stress', 'Too early to compare', 'need'], ['Starting a medicine', 'Too early to compare', 'need']]);
  assert.deepEqual(got[0].threads[3].rows, [['Medicine started', '10 February'], ['Days logged before that', '40'], ['Days needed', '90']]);
  assert.match(got[0].threads[3].end, /Do not stop or change one without your doctor/);
  assert.deepEqual(got[1].threads[0].rows[1], ['In a usual cycle', '1 or 2 days']);
  assert.equal(topicsOf({ relations: relationsOf([head(false)]), entries, labs: [], today: T })[0].threads[0].kind, 'fact');
});
test('words never claim more than the count', () => {
  assert.deepEqual(leadOf(headOf(relationsOf([head()])), 'TRACKING'), ['Headaches come around your period', 'In 4 of your 5 periods, one came from 2 days before to 2 days after the first day.']);
  assert.match(leadOf(headOf(relationsOf([head()])), 'PREGNANT')[0], /^Before pregnancy/);
  assert.match(leadOf(headOf(relationsOf([head(false)])), 'TRACKING')[1], /does not mean nothing is wrong/);
  assert.deepEqual(loggedOf(relationsOf([head(), finding('cycle-pelvic-pain', [freq(5, 6)])])), [['Headaches', '6 of 6 cycles'], ['Pelvic pain', '5 of 6 cycles']]);
});
test('what it used, and whether counting again changed anything', () => {
  const evidence = { supportingRecords: { counts: { 'symptoms.headache': 7 }, records: [{ now: 'SAME' }, { now: 'CHANGED' }] }, missingInformation: [{ kind: 'LEFT_OUT', code: 'NOT_THIS_INPUT', have: 12 }] };
  assert.deepEqual(usedOf(evidence, head(), 7), [['Headaches you logged', '7'], ['Periods', '6 full, 1 still open'], ['From', '1 January 2026'], ['To', '20 June 2026'], ['Other symptoms, not used', '12'], ['Changed since this was counted', '1']]);
  assert.equal(sameCount(relationsOf([head()]), relationsOf([{ ...head(), id: 'new' }])), true);
  assert.equal(sameCount(relationsOf([head()]), relationsOf([head(false)])), false);
});
