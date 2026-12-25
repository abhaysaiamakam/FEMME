import assert from 'node:assert/strict';
import test from 'node:test';
import { answersOf, askAbout, dosesBy, inCycle, lastPain, lastWords, leadOf, othersOf, painDays, painMore, partFor, periodsOf, positionOf, sameBody, seen, spotsOf, stopsOf, strongest, whenOf } from './endo.js';
import { cyclesOf, paperOf } from './pcos.js';

const T = '2026-12-25', D = (value) => ({ value, precision: 'DAY' });
const pain = (id, day, o) => ({ id, termCode: 'PELVIC_PAIN', name: 'Pelvic pain', startedOn: D(day), painLocations: ['LOWER_TUMMY_MIDDLE'], painScore: 6, bodyLocation: null, severity: null, duplicateOfId: null, verification: 'UNVERIFIED', ...o });
const cyc = (id, periodStart, periodEnd, next) => ({ id, periodStart, periodEnd, duplicateOfId: null, verification: 'UNVERIFIED', computed: { intervalToNextDays: next, intervalSetAside: false } });
const HERS = [cyc('a', '2026-10-24', '2026-10-29', 28), cyc('b', '2026-11-21', null, 28), cyc('c', '2026-12-19', '2026-12-23', null)], P = periodsOf(HERS);

test('a day is placed only when her periods allow it', () => {
  assert.deepEqual(['2026-10-26', '2026-11-05', '2026-11-21', '2026-11-22', '2026-12-05', '2026-12-20', '2026-12-25', '2026-10-01'].map((d) => positionOf(d, P)), ['DURING', 'OUTSIDE', 'DURING', 'UNKNOWN', 'UNKNOWN', 'DURING', 'UNKNOWN', 'UNKNOWN']);
});
test('two entries on one day are one day: the strongest, the worst answer, every place', () => {
  const list = [pain('1', '2026-12-20', { painScore: 4 }), pain('2', '2026-12-20', { termCode: 'CRAMPS', painScore: 8, painLocations: ['LOWER_BACK_MIDDLE'] }), pain('3', '2026-11-05', { painScore: null, severity: 'SEVERE', painLocations: ['VAGINA'] }), pain('4', '2026-11-06', { duplicateOfId: '3' }), pain('5', '2026-11-07', { termCode: 'FATIGUE' }), pain('6', '2026-01-01')];
  const got = painDays(list, new Map([['1', { dailyImpact: 'STOPPED_ME', duringSex: true }], ['2', { dailyImpact: 'SOME', openingBowels: false }]]), P, '2026-10-24', T);
  assert.deepEqual(got.map((d) => [d.day, d.strength, d.impact, d.pos, d.places.length, d.own]), [['2026-12-20', '8 of 10', 3, 'DURING', 2, ['duringSex']], ['2026-11-05', 'Severe', null, 'OUTSIDE', 1, []]]);
  assert.deepEqual([seen(got, 0).length, seen(got, 1).length, seen(got, 2).length], [2, 1, 1]);
  assert.equal(strongest(got), '8 of 10');
  const s = spotsOf(got); assert.equal(s.rows.find((r) => r.name === 'Vagina').keys.length, 0); assert.equal(partFor(s.rows.filter((r) => r.name === 'Vagina')), 'tummy'); assert.equal(s.count.pLow, 1);
  assert.equal(leadOf(0, got, s.rows, '2026-10-24', T)[0], 'Pain on 2 days since October');
  assert.equal(leadOf(2, [], [], '2025-12-24', T)[0], 'No pain on other days logged since December 2025');
  const st = stopsOf(got); assert.deepEqual([st.title, st.rows.map((r) => r.n), st.unsaid.length], ['On 1 day it stopped you doing a lot, or everything', [1, 0, 0, 0], 1]);
  assert.deepEqual(stopsOf([]).rows, []);
});
test('why a day cannot be placed is said', () => {
  const at = (...days) => painDays(days.map((d, i) => pain(String(i), d)), new Map(), P, '2026-10-24', T), C = cyclesOf(HERS, T, 'TRACKING');
  assert.deepEqual([whenOf(at('2026-12-25', '2026-12-20'), C, 'TRACKING').wait, whenOf(at('2026-12-25'), C, 'TRACKING').missing], ['1 day this cycle can’t be placed until your next period.', false]);
  assert.deepEqual([whenOf(at('2026-12-05'), C, 'TRACKING').wait, whenOf(at('2026-12-05'), C, 'TRACKING').missing], ['1 day can’t be placed, because a period or its last day is not written down.', true]);
  assert.equal(whenOf(at('2026-12-25'), cyclesOf(HERS, T, 'PREGNANT'), 'PREGNANT').wait, '1 day after your last period can’t be placed.');
  assert.equal(whenOf([], [], 'TRACKING').title, 'In your period, or on other days?');
  assert.deepEqual(inCycle(C[2], at('2026-11-05', '2026-10-24')).map((d) => d.n), [1, 13]);
});
test('her answers after a medicine are listed one by one, and only an unanswered dose taken when needed is asked about', () => {
  const doses = dosesBy([{ name: 'Paracetamol', doses: [{ id: 'x', status: 'TAKEN', takenAt: '2026-12-20T09:00:00Z' }, { id: 'y', status: 'TAKEN', takenAt: '2026-12-24T09:00:00Z' }] }, { name: 'Folic acid', doses: [{ id: 'z', status: 'TAKEN', scheduleId: 's', scheduledFor: '2026-12-24T09:00:00Z', takenAt: '2026-12-24T09:00:00Z' }] }]);
  const list = [pain('1', '2026-12-20'), pain('2', '2026-12-24')], details = new Map([['1', { id: 'd', medicines: [{ doseLogId: 'x', response: 'HELPED' }] }]]), got = answersOf(list, details, doses);
  assert.deepEqual(got.map((a) => [a.name, a.said, a.day]), [['Paracetamol', 'It helped', '2026-12-20']]);
  const days = painDays(list, details, P, '2026-10-24', T);
  assert.equal(askAbout(days, got, doses, T).id, 'y');
  assert.equal(askAbout(days, [...got, { id: 'y' }], doses, T), null);
  assert.equal(askAbout(days, got, doses, '2027-01-10'), null);
});
test('the same again copies the place and strength and nothing private', () => {
  const l = lastPain([pain('1', '2026-12-20', { description: 'note' }), pain('2', '2026-12-24', { painLocations: [], bodyLocation: null })], T);
  assert.equal(l.today, null); assert.equal(l.last.id, '1');
  assert.deepEqual(sameBody(l.last), { name: 'Pelvic pain', termCode: 'PELVIC_PAIN', painLocations: ['LOWER_TUMMY_MIDDLE'], painScore: 6 });
  assert.equal(lastWords(l.last), 'Lower tummy, middle');
  assert.deepEqual(othersOf([pain('1', '2026-12-20', { termCode: 'ANXIETY' }), pain('2', '2026-12-20', { termCode: 'LOW_MOOD' })], '2026-12-01', T), [{ name: 'Low or anxious mood', n: 1 }]);
});
test('the summary holds the private answers only when she adds them, and an old PCOS summary reads as before', () => {
  const item = { period: 'DURING', painDetail: { feels: ['CRAMPING', 'DULL'], dailyImpact: 'A_LOT', duringSex: true, openingBowels: false, medicines: [{ doseLogId: 'x', response: 'HELPED_A_LITTLE' }] } }, doses = new Map([['x', { name: 'Paracetamol' }]]);
  assert.equal(painMore(item, false, doses), 'In a period. Felt like cramping, dull ache. Stopped her doing: a lot. After Paracetamol she said: it helped a little');
  assert.equal(painMore(item, true, doses).endsWith('Pain with sex'), true);
  assert.equal(painMore({ period: 'UNKNOWN' }, true, doses), '');
  const rep = { sections: [{ section: 'symptoms', total: 1, undated: 0, items: [{ type: 'SYMPTOM', title: 'Pelvic pain', summary: 'Pain 6/10', date: D('2026-12-20'), ...item }] }] };
  assert.equal(paperOf(rep, [], [], { more: (i) => painMore(i, false, doses) })[0].lines[0][1].startsWith('Pelvic pain. Pain 6/10. In a period.'), true);
  assert.equal(paperOf(rep)[0].lines[0][1], 'Pelvic pain. Pain 6/10');
});
