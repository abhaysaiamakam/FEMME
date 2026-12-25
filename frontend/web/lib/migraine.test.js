import assert from 'node:assert/strict';
import test from 'node:test';
import { PAPER, answersOf, aroundOf, attackMore, attacksOf, guessesOf, headOf, keysOf, leadOf, lineOf, longWords, monthsOf, plainLine, sinceOf, tabletsOf, unmarkedOf, withOf, wrongTimes } from './migraine.js';
import { paperOf } from './pcos.js';

const T = '2026-12-25', NOW = new Date(2026, 11, 25, 18, 0).getTime(), H = 36e5, iso = (ms) => new Date(ms).toISOString();
const ep = (id, head, o) => ({ id, symptomEntryId: `s${id}`, headAreas: [], triggers: [], weather: [], medicines: [], nausea: null, lightSensitivity: null, soundSensitivity: null, ...o, headache: { id: `s${id}`, termCode: 'HEADACHE', name: 'Migraine', painScore: null, severity: null, startedAt: null, endedAt: null, endedOn: null, startedOn: null, duplicateOfId: null, verification: 'UNVERIFIED', ...head } });
const D = (value) => ({ startedOn: { value, precision: 'DAY' } });

test('only an attack with a start time, no end and under three days old is still going', () => {
  const got = attacksOf([ep('1', { startedAt: iso(NOW - 3 * H) }), ep('2', { startedAt: iso(NOW - 80 * H) }), ep('3', D(T)), ep('4', { startedAt: iso(NOW - 9 * H), endedAt: iso(NOW - 4.5 * H), painScore: 7 }), ep('5', { ...D(T), duplicateOfId: 'x' })], NOW);
  assert.deepEqual(got.filter((a) => a.going).map((a) => a.id), ['1']);
  assert.equal(got.length, 4);
  assert.equal(lineOf(got.find((a) => a.id === '4')), '7 of 10. Lasted 4 h 30 min');
  assert.equal(lineOf(got.find((a) => a.id === '3')), 'Nothing added yet');
  assert.equal(got.at(-1).id, '2');
});
test('lengths read plainly', () => assert.deepEqual([1, 40, 60, 200, 1440, 1700].map((m) => longWords(m * 6e4)), ['1 minute', '40 minutes', '1 hour', '3 h 20 min', '1 day', '1 day 4 h']));
test('times that cannot be are refused', () => {
  assert.equal(wrongTimes(NOW - H, NOW, NOW), ''); assert.equal(wrongTimes(NOW - H, null, NOW), '');
  assert.match(wrongTimes(NOW + H, null, NOW), /future/); assert.match(wrongTimes(NOW - H, NOW + H, NOW), /future/); assert.match(wrongTimes(NOW - H, NOW - 2 * H, NOW), /after/); assert.match(wrongTimes(NaN, null, NOW), /started/);
});
test('a side and a place together light one side of the head', () => {
  assert.deepEqual(keysOf({ headAreas: ['LEFT_SIDE', 'TEMPLE'] }), ['hTemL']);
  assert.deepEqual(keysOf({ headAreas: ['TEMPLE'] }).sort(), ['hTemL', 'hTemR']);
  assert.deepEqual(keysOf({ headAreas: ['RIGHT_SIDE'] }), ['hSideR', 'hTemR']);
  assert.ok(keysOf({ headAreas: ['BACK', 'LEFT_SIDE'] }).includes('hBack')); assert.deepEqual(keysOf({}), []);
  const h = headOf(attacksOf([ep('1', D(T), { headAreas: ['LEFT_SIDE', 'TEMPLE'] }), ep('2', D('2026-12-20'), { headAreas: ['TEMPLE'] })], NOW));
  assert.deepEqual(h.rows.map((r) => [r.name, r.n]), [['Temple', 2], ['Left side', 1]]); assert.equal(h.count.hTemL, 2); assert.equal(h.count.hTemR, 1);
});
test('a month holds its days once, and a period that crosses into it', () => {
  const list = attacksOf([ep('1', { ...D('2026-12-01'), painScore: 4 }), ep('2', { ...D('2026-12-01'), severity: 'SEVERE' }), ep('3', D('2026-11-30'))], NOW), [dec, nov] = monthsOf(list, [{ start: '2026-11-29', end: '2026-12-02' }], T, 2);
  assert.deepEqual([dec.days.map((d) => [d.n, d.tall, d.list.length]), dec.runs, dec.until, dec.length], [[[1, 8, 2]], [[1, 2]], 25, 31]);
  assert.deepEqual([nov.days.map((d) => [d.n, d.tall]), nov.runs, nov.until], [[[30, null]], [[29, 30]], 30]);
  assert.equal(sinceOf(T, 4), '2026-09-01');
  assert.deepEqual(leadOf(list, '2026-09-01', T), ['Migraine on 2 days since September', '1 day so far this month.']);
  assert.match(leadOf([], '2026-09-01', T)[0], /yet/);
});
test('her words are counted, never explained', () => {
  const list = attacksOf([ep('1', D(T), { nausea: true, lightSensitivity: false, triggers: ['STRESS'] }), ep('2', D('2026-12-20'), { nausea: true, triggers: ['STRESS', 'PERIOD'] })], NOW);
  assert.deepEqual(withOf(list).map((w) => [w.name, w.n]), [['Felt sick', 2]]); assert.deepEqual(guessesOf(list).map((g) => [g.name, g.n]), [['Stress', 2], ['My period', 1]]);
});
test('answers after a medicine stay one by one', () => {
  const list = attacksOf([ep('1', D(T), { medicines: [{ id: 'm', doseLogId: 'd', response: 'HELPED_A_LITTLE', revision: 1 }, { id: 'n', doseLogId: 'gone', response: null, revision: 1 }] })], NOW);
  assert.deepEqual(answersOf(list, new Map([['d', { name: 'Paracetamol', day: T }]])).map((a) => [a.name, a.said]), [['Paracetamol', 'It helped a little'], ['A medicine', 'You did not say yet']]);
  assert.deepEqual(tabletsOf([{ id: 'a', name: 'Metformin', status: 'ACTIVE' }, { id: 'b', name: 'Paracetamol', status: 'ACTIVE', derivedFrequency: { schedules: [{ frequencyType: 'AS_NEEDED' }] } }, { id: 'c', name: 'Old', status: 'STOPPED' }]).map((t) => t.name), ['Paracetamol', 'Metformin']);
});
test('what is around an attack is only that day and the night before', () => {
  const i = (type, value, title, summary) => ({ type, title, summary, date: { value, precision: 'DAY' } });
  assert.deepEqual(aroundOf([i('SLEEP', '2026-12-24', 'Sleep', '310 min · POOR'), i('SLEEP', T, 'Sleep', '480 min · GOOD'), i('CHECK_IN', T, 'Stress', 'VERY_HIGH'), i('HYDRATION', T, 'Water', '250 mL'), i('HYDRATION', T, 'Water', '1000 mL'), i('HYDRATION', '2026-12-24', 'Water', '900 mL'), i('FOOD', T, 'Poha', 'BREAKFAST')], T, [{ start: '2026-12-24', end: null }, { start: T, end: null }]), [['Sleep the night before', '5 h 10 min, poor'], ['Stress that day', 'Very high'], ['Drinks logged', '1.3 litres'], ['Meals logged', '1'], ['Your period', 'Day 1']]);
  assert.deepEqual(aroundOf([], T, []), []);
});
test('headaches she never marked are offered, not decided', () => {
  const e = (id, day, o) => ({ id, termCode: 'HEADACHE', painScore: null, severity: 'MILD', duplicateOfId: null, startedOn: { value: day, precision: 'DAY' }, ...o });
  assert.deepEqual(unmarkedOf([e('s1', T), e('a', '2026-12-02'), e('b', T), e('c', '2026-01-01'), e('d', T, { termCode: 'NAUSEA' })], [{ symptomEntryId: 's1' }], '2026-09-01', T).map((x) => x.id), ['b', 'a']);
  assert.equal(plainLine(e('x', T)), 'Mild');
});
test('the summary says what she thinks as what she thinks', () => {
  const list = attacksOf([ep('1', { startedAt: iso(NOW - 5 * H), endedAt: iso(NOW - 2 * H) })], NOW), by = new Map(list.map((a) => [a.h.id, a]));
  const item = { provenance: { sourceId: 's1' }, migraineEpisode: { headAreas: ['TEMPLE'], nausea: true, lightSensitivity: null, soundSensitivity: null, possibleTriggers: ['STRESS'], weather: [], medicines: [{ doseLogId: 'd', response: 'HELPED' }] } };
  assert.equal(attackMore(item, by, new Map([['d', { name: 'Paracetamol' }]])), 'Lasted 3 hours. Where: temple. With it: felt sick. She thinks these may have played a part: stress. Took Paracetamol; she said: it helped');
  assert.equal(attackMore({ provenance: { sourceId: 'q' } }, by, new Map()), 'Not marked as a migraine');
});
test('an attack that ended is one line in the summary, not two', () => {
  const i = (type, title) => ({ type, title, summary: 'SEVERE', date: { value: T, precision: 'DAY' }, provenance: { sourceId: 's1' } });
  const [p, d] = paperOf({ sections: [{ section: 'symptoms', total: 5, undated: 0, items: [i('SYMPTOM_ENDED', 'Symptom ended: Headache'), i('SYMPTOM_STARTED', 'Headache')] }, { section: 'hydration', total: 0, undated: 0, items: [] }] }, [], [], PAPER);
  assert.deepEqual([p.n, p.lines.length, p.cut, d.name], [4, 1, 3, 'Drinks']);
});
