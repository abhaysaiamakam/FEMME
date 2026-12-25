import assert from 'node:assert/strict';
import test from 'node:test';
import { paperOf } from './pcos.js';
import { PAPER, at, barsOf, energyToday, feltOf, leadOf, monthOne, pointsOf, printedWords, rangeOf, sinceOf, ticksOf, todayOf, topOf } from './thyroid.js';

const T = '2026-12-25', D = (value) => ({ value, precision: 'DAY' });
const p = (id, day, value, o) => ({ id, collected: D(day), value, textValue: null, unit: 'uIU/mL', referenceRange: '0.4 - 4.0', valueInReferenceUnit: value, ...o });
const S = (points) => pointsOf({ referenceUnit: { unit: 'uIU/mL' }, points });

test('a printed range is read only when it is certain', () => {
  assert.deepEqual(['0.4 - 4.0', '0.4–4.0', '0.4 to 4', '< 34', 'Up to 5', 'Adults: 0.4-4.0', '', null, '4 - 1', '> 2'].map(rangeOf), [[0.4, 4], [0.4, 4], [0.4, 4], [0, 34], [0, 5], null, null, null, null, null]);
});
test('results in another unit, in words or without a day are listed but not drawn', () => {
  const s = S([p('b', '2026-04-14', '5.10'), p('a', '2026-01-20', '7.8'), p('c', '2026-05-01', '6', { unit: 'other', valueInReferenceUnit: null }), p('d', '2026-06-01', null, { textValue: '< 0.01', valueInReferenceUnit: null }), p('e', '2026-07', '3', { collected: { value: '2026-07', precision: 'MONTH' } })]);
  assert.deepEqual(s.all.map((x) => [x.id, x.said]), [['a', '7.8 uIU/mL'], ['b', '5.1 uIU/mL'], ['c', '6 other'], ['d', '< 0.01 uIU/mL'], ['e', '3 uIU/mL']]);
  assert.deepEqual(s.drawn.map((x) => x.id).sort(), ['a', 'b']); assert.equal(s.all[2].range, null);
  assert.equal(topOf(s.drawn), 10); assert.equal(topOf([]), 1); assert.ok(topOf([{ y: 0.9, range: [0.8, 1.8] }]) >= 1.8 * 1.1);
});
test('the lead says the value and the printed range, and no judgement', () => {
  assert.deepEqual(leadOf({ TSH: S([p('a', '2026-10-27', '9.6')]) }, T), ['Your last TSH was 9.6 uIU/mL', '27 October. The report’s range: 0.4 to 4.0.']);
  assert.equal(leadOf({}, T)[0], 'No thyroid results yet'); assert.equal(printedWords({ printed: '' }), 'The report printed no range');
  assert.doesNotMatch(JSON.stringify(leadOf({ TSH: S([p('a', '2026-10-27', '9.6')]) }, T)), /high|low|raised|normal|better|worse/i);
});
test('twelve equal months end with this one', () => {
  assert.equal(sinceOf(T), '2026-01-01'); assert.equal(ticksOf(T).length, 12); assert.equal(ticksOf(T).at(-1).name, 'December 2026');
  assert.ok(Math.abs(at('2026-07-01', T) - 50) < 0.2); assert.equal(at('2020-01-01', T), 0); assert.ok(at(T, T) > 98);
});
test('a feeling counts once a day, and the two words for tired are one', () => {
  const e = (termCode, day, o) => ({ termCode, startedOn: D(day), duplicateOfId: null, verification: 'UNVERIFIED', ...o });
  const f = feltOf([e('FATIGUE', '2026-12-02'), e('LOW_ENERGY', '2026-12-02'), e('FATIGUE', '2026-11-02'), e('FATIGUE', '2025-11-02'), e('LOW_MOOD', '2026-12-02', { duplicateOfId: 'x' })], T);
  assert.deepEqual([f[0].n, f[0].months.at(-1).n, f[1].n], [2, 1, 0]);
  assert.deepEqual([...todayOf([e('FATIGUE', T), e('ANXIETY', '2026-12-24')], T)], ['FATIGUE']);
});
const MEDS = [{ id: 'n', name: 'Levothyroxine', strength: '50 mcg', status: 'ACTIVE', startedOn: D('2026-04-17') }, { id: 'o', name: 'Levothyroxine', strength: '25 mcg', status: 'COMPLETED', startedOn: D('2026-01-28'), endedOn: D('2026-04-16') }, { id: 'x', name: 'Old', strength: null, status: 'STOPPED', startedOn: D('2020-01-01'), endedOn: D('2021-01-01') }, { id: 'y', name: 'Unknown', strength: null, status: 'STOPPED', startedOn: null, endedOn: null }];
test('a bar for each medicine in these months, and none for one whose dates are not known', () => {
  const b = barsOf(MEDS, T);
  assert.deepEqual(b.map((x) => x.id), ['o', 'n']); assert.ok(b[0].r < b[1].l + 0.5 && b[1].r > 98);
  assert.equal(barsOf([{ id: 'z', name: 'Z', status: 'ACTIVE', startedOn: null }], T)[0].l, 0);
});
test('one month puts her records in one list', () => {
  const rows = monthOne('2026-04-01', { series: { TSH: S([p('a', '2026-04-14', '5.1')]) }, felt: feltOf([{ termCode: 'FATIGUE', startedOn: D('2026-04-03'), duplicateOfId: null }], T), meds: MEDS, summary: { result: { months: [{ month: '2026-04', doses: { taken: 20, skipped: 0, missed: 2 }, weight: [{ unit: 'kg', readings: 2, lowest: 63, highest: 63.4 }] }] } }, today: T });
  assert.deepEqual(rows, [['TSH, 14 April', '5.1 uIU/mL'], ['Levothyroxine 25 mcg', 'Until 16 April'], ['Levothyroxine 50 mcg', 'Started 17 April'], ['Tired', '1 day'], ['Tablets marked', '20 taken, 2 missed'], ['Weight', '63 to 63.4 kg']]);
  assert.deepEqual(monthOne('2026-02-01', { series: {}, felt: [], meds: [], summary: null, today: T }), []);
});
test('today’s energy is the last one she gave', () => {
  const c = (rating, createdAt, o) => ({ kind: 'ENERGY', rating, createdAt, occurredOn: D(T), ...o });
  assert.equal(energyToday([c(2, '2026-12-25T08:00:00Z'), c(4, '2026-12-25T10:00:00Z'), c(5, '2026-12-25T11:00:00Z', { occurredOn: D('2026-12-24') })], T).rating, 4); assert.equal(energyToday([], T), null);
});
test('two strengths of one tablet stay two lines for her doctor, and their doses are said once', () => {
  const dose = (id) => ({ id, type: 'DOSE', title: 'Dose taken: Levothyroxine', summary: null, date: D('2026-12-01') });
  const [p] = paperOf({ sections: [{ section: 'medications', total: 2, undated: 0, items: [dose('1'), dose('2')] }] }, [], [{ name: 'Levothyroxine', strength: '50 mcg' }, { name: 'Levothyroxine', strength: '25 mcg', endedOn: D('2026-04-16') }], PAPER);
  assert.equal(p.count, '2 medicines'); assert.deepEqual(p.lines, [['Levothyroxine', '50 mcg'], ['Levothyroxine', '25 mcg. Until 16 April 2026'], ['Levothyroxine', 'All strengths together: taken 2 times']]);
});
