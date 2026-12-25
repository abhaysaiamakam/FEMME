import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bandsOf, betweenWords, datesOf, endsOf, frameOf, lineOf, offersFor, printedLine, rowWords, rulerOf, spotsOf, unknownOf } from './labs.js';

const T = '2026-12-25', pt = (id, day, value, range = '0.4 - 4.0', more = {}) => ({ id, collected: day ? { value: day, precision: 'DAY' } : null, date: day ? { sortKey: Date.parse(day) } : null, value, textValue: null, unit: 'uIU/mL', referenceRange: range, positionInItsRange: 'WITHIN', reportedFlag: null, valueInReferenceUnit: value, notComparedBecause: null, sourceDocumentId: 'd', ...more });
const series = (points, undated = []) => ({ test: { code: 'TSH', display: 'TSH (thyroid stimulating hormone)', panel: 'THYROID' }, referenceUnit: { unit: 'uIU/mL' }, points, undated });

test('a printed range is read only when it is plainly one', () => {
  assert.deepEqual(endsOf('0.4 - 4.0'), [0.4, 4]); assert.deepEqual(endsOf('70 to 99'), [70, 99]); assert.deepEqual(endsOf('< 5'), [null, 5]); assert.deepEqual(endsOf('≥ 40'), [40, null]); assert.deepEqual(endsOf('up to 34'), [null, 34]);
  for (const bad of ['', null, 'Negative', '9 - 4', 'Male 1-2, Female 3-4']) assert.equal(endsOf(bad), null);
});
test('results in words, in another unit or without a day stay in the list and say why they are not drawn', () => {
  const l = lineOf(series([pt('a', '2026-03-10', '2.4'), pt('b', '2026-05-01', null, null, { textValue: 'Not detected', valueInReferenceUnit: null, notComparedBecause: 'NOT_A_NUMBER', positionInItsRange: 'NOT_READ' }), pt('c', '2026-06-01', '3', '1 - 5', { unit: 'IU/L', valueInReferenceUnit: null, notComparedBecause: 'UNIT_NOT_RECOGNISED' }), pt('m', '2026-07-01', '2', undefined, { collected: { value: '2026-07', precision: 'MONTH' } })], [pt('u', '', '9')]), T);
  assert.deepEqual(l.drawn.map((p) => p.id), ['a']); assert.equal(l.short, 'TSH');
  assert.match(l.all[1].apart, /words/); assert.match(l.all[2].apart, /another unit/); assert.match(l.all[3].apart, /day is not known/); assert.equal(l.all[3].when, 'July 2026'); assert.equal(l.all[0].apart, '');
  assert.equal(l.undated[0].when, 'No date'); assert.equal(printedLine(l.all[1]), 'That report printed no range.'); assert.equal(rowWords(l.all[0]), '10 March, inside its range');
});
test('the words between two results are only what was printed', () => {
  assert.equal(betweenWords(lineOf(series([pt('a', '2026-03-10', '2.4'), pt('b', '2026-09-02', '2.10')]), T)), 'From 2.4 to 2.1, between 10 March and 2 September. 2 results in all.');
  assert.match(betweenWords(lineOf(series([pt('a', '2026-03-10', '2.4'), pt('b', '2026-09-02', '2.4')]), T)), /^2\.4 both times/);
  assert.match(betweenWords(lineOf(series([pt('a', '2026-03-10', '2.4')]), T)), /^One result so far/);
  assert.equal(betweenWords({ drawn: [] }), '');
});
test('every result and range is inside the picture, never below zero, and dots never touch', () => {
  const l = lineOf(series([pt('a', '2025-01-01', '0.1'), pt('b', '2026-09-01', '9'), pt('c', '2026-09-02', '3'), pt('d', '2026-09-03', '3')]), T), s = spotsOf(l.drawn), f = frameOf(l.drawn);
  assert.equal(f.low, 0); assert.ok(f.high > 9); for (const p of s) assert.ok(p.x >= 0 && p.x <= 100 && p.b >= 0 && p.b <= 100);
  for (let i = 1; i < s.length; i += 1) assert.ok(s[i].x - s[i - 1].x > 10.9);
  assert.equal(spotsOf([l.drawn[0]])[0].x, 50); const same = frameOf([{ y: 5, ends: null }]); assert.ok(same.high > same.low);
  const lots = spotsOf(Array.from({ length: 30 }, (_, i) => ({ y: i, day: new Date(Date.parse('2024-01-01') + i * 864e5).toISOString().slice(0, 10), ends: null }))); assert.ok(lots[0].x >= 0 && lots.at(-1).x <= 100.001);
});
test('one band while the printed range stays, a new one where a report printed another, none where it printed nothing', () => {
  const at = (r) => bandsOf(spotsOf(lineOf(series(r.map((x, i) => pt(`p${i}`, `2026-0${i + 1}-01`, '2', x))), T).drawn));
  assert.equal(at(['0.4 - 4.0', '0.4 - 4.0']).length, 1); assert.equal(at(['0.4 - 4.0', '0.4 - 4.0'])[0].w, 100); assert.equal(at(['0.4 - 4.0', '0.5 - 5']).length, 2); assert.equal(at([null, '0.5 - 5']).length, 1); assert.equal(at(['> 1', '> 1']).length, 1);
});
test('the first and the last date are always said, and none lie on top of each other', () => {
  const d = datesOf([0, 10, 50, 80, 94].map((x, i) => ({ id: i, x, day: `2026-0${i + 1}-05` }))); assert.deepEqual(d.map((x) => x.id), [0, 2, 4]); assert.equal(d[0].day, '5 Jan');
  assert.deepEqual(datesOf([{ id: 1, x: 80, day: '2026-01-01' }, { id: 2, x: 94, day: '2026-01-02' }]).map((x) => x.id), [2]);
});
test('a value far outside rests at the edge of its ruler, and no range means no ruler', () => {
  const r = (value, range) => rulerOf({ value, own: endsOf(range) });
  assert.equal(r('99', '0 - 4').dot, 97); assert.ok(r('2', '0 - 4').dot > r('2', '0 - 4').l); assert.equal(r('2', null), null); assert.equal(r('Negative', '0 - 4'), null); assert.equal(r('50', '> 40').r, 100); assert.equal(r('3', '< 5').l, 0); assert.ok(Number.isFinite(r('0', '< 0').dot));
});
test('names FEMME does not know are put together, and "none of these" is remembered', () => {
  const r = (id, testName, testMapping, more) => ({ id, testName, testMapping, collectedOn: { value: `2026-0${id}-01` }, verification: 'USER_CONFIRMED', ...more });
  const u = unknownOf([r(1, 'Fasting Blood Glucose', 'UNMAPPED'), r(2, 'fasting blood glucose ', 'UNMAPPED'), r(3, 'TSH', 'EXACT'), r(4, 'Odd', 'DECLINED'), r(5, 'Copy', 'UNMAPPED', { duplicateOfId: 'x' })]);
  assert.deepEqual(u.map((x) => [x.list.length, x.asked]), [[2, false], [1, true]]); assert.equal(u[0].list[0].id, 2);
  const terms = [{ code: 'TSH', display: 'TSH' }, { code: 'GLU', display: 'Fasting glucose', synonyms: ['FBS'] }, { code: 'RBC', display: 'Red blood cells' }];
  assert.deepEqual(offersFor('Fasting Blood Glucose', terms, '').map((t) => t.code), ['GLU', 'RBC']); assert.deepEqual(offersFor('x', terms, 'fbs').map((t) => t.code), ['GLU']);
});
