import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chartOf, chartWords, convert, dayWord, farOff, metaFor, nearest, nudge, numberOf, problem, readingsOf, retype, spark, startSpan, tagOf, unitWord, whenWords, wordsOf } from './measures.js';

let n = 0;
const T = '2026-12-25', at = (day, t) => new Date(`${day}T${t}:00`).toISOString();
const row = (type, value, unitCode, day, t, more) => ({ id: `m${n += 1}`, type, value: String(value), unitCode, unit: unitCode, measuredAt: t ? at(day, t) : null, measuredOn: t ? { value: at(day, t), precision: 'DATETIME' } : { value: day, precision: 'DAY' }, revision: 1, metadata: null, pairingId: null, duplicateOfId: null, createdAt: at(T, '12:00'), ...more });
const pair = (s, d, day, t, more) => { const pairingId = `bp${n += 1}`; return [row('BLOOD_PRESSURE_DIASTOLIC', d, 'mm[Hg]', day, t, { pairingId, ...more }), row('BLOOD_PRESSURE_SYSTOLIC', s, 'mm[Hg]', day, t, { pairingId, ...more })]; };
const kg = (v, day, t, more) => row('WEIGHT', v, 'kg', day, t, more);

test('a blood pressure is one reading from its two rows, and half of one is not shown', () => {
  const list = readingsOf('bp', [...pair(116, 74, T, '08:10', { metadata: { arm: 'LEFT' }, revision: 2 }), ...pair(110, 70, '2026-12-19'), pair(1, 1, T, '09:00')[0]]);
  assert.deepEqual(list.map((r) => [wordsOf(r), whenWords(r, T), tagOf(r), r.revision]), [['116/74', 'Today, 8:10 am', 'Left arm', 3], ['110/70', '19 Dec', '', 1]]);
});

test('a copy set aside is left out, and the newest comes first with an unknown day last', () => {
  const list = readingsOf('kg', [kg(60, '2026-12-01', '08:00'), row('WEIGHT', 59, 'kg', null, null, { measuredOn: { value: null, precision: 'UNKNOWN' } }), kg(62, T, '07:00'), kg(61, T, '07:30', { duplicateOfId: 'x' })]);
  assert.deepEqual(list.map((r) => [wordsOf(r), dayWord(r.day, T)]), [['62.0', 'Today'], ['60.0', '1 Dec'], ['59.0', 'Day not known']]);
  assert.equal(dayWord('2025-09-03', T), '3 Sept 2025');
});

test('what she logged is not rounded away, and a unit this screen does not offer keeps its word', () => {
  assert.equal(wordsOf(readingsOf('kg', [kg(61.25, T)])[0]), '61.25');
  const g = readingsOf('kg', [row('WEIGHT', 61000, 'g', T)])[0];
  assert.deepEqual([wordsOf(g), unitWord(g)], ['61000', 'g']);
});

test('units change both ways', () => {
  assert.equal(convert(62.4, 'kg', '[lb_av]').toFixed(1), '137.6');
  assert.equal(convert(98.6, '[degF]', 'Cel').toFixed(1), '37.0');
  assert.equal(convert(5.5, 'mmol/L', 'mg/dL').toFixed(0), '99');
  assert.equal(convert(61000, 'g', 'kg'), 61);
  assert.equal(retype('cm', '162', 'cm', '[in_i]'), '63.8');
  assert.equal(retype('kg', '', 'kg', '[lb_av]'), '');
});

test('typing: a comma is a point, swapped numbers are caught, and a slip is only asked about', () => {
  assert.deepEqual(['62,4', '62.4', '.5', '', '1.2.3', '0', '5.'].map(numberOf), [62.4, 62.4, 0.5, null, null, null, null]);
  assert.match(problem('bp', { sys: '74', dia: '116' }), /swap/);
  assert.match(problem('bp', { sys: '116', dia: '' }), /both/);
  assert.equal(problem('bp', { sys: '116', dia: '74' }), '');
  assert.match(problem('kg', { v: '' }), /number/);
  assert.deepEqual([farOff('temp', 368, 'Cel'), farOff('temp', 40.5, 'Cel'), farOff('temp', 104, '[degF]'), farOff('sugar', 3, 'mmol/L'), farOff('kg', 624, 'kg')], [true, false, false, false, true]);
});

test('plus and minus start from her last one', () => {
  const [last] = readingsOf('kg', [kg(62.4, T)]);
  assert.equal(nudge('kg', '', 'kg', last, 1), '62.5');
  assert.equal(nudge('kg', '', '[lb_av]', last, -1), '137.5');
  assert.equal(nudge('kg', '', 'kg', null, 1), '60.0');
  assert.equal(nudge('sugar', '95', 'mg/dL', null, -1), '94');
});

test('a note is sent only when it changed, and nothing else kept with the reading is lost', () => {
  const [r] = readingsOf('sugar', [row('BLOOD_GLUCOSE', 95, 'mg/dL', T, null, { metadata: { context: 'BEFORE_FOOD', meter: 'A' } })]);
  assert.deepEqual(metaFor('sugar', 'BEFORE_FOOD', r), {});
  assert.deepEqual(metaFor('sugar', 'AFTER_FOOD', r), { metadata: { meter: 'A', context: 'AFTER_FOOD' } });
  assert.deepEqual(metaFor('sugar', null, r), { metadata: { meter: 'A' } });
  assert.deepEqual(metaFor('bp', 'LEFT'), { metadata: { arm: 'LEFT' } });
  assert.deepEqual(metaFor('kg', null), {});
});

test('the chart keeps true gaps, one unit, and only its own days', () => {
  const list = readingsOf('kg', [kg(60, '2026-11-25', '08:00'), kg(61, '2026-11-26', '12:00'), kg(62, '2026-12-25', '12:00'), row('WEIGHT', 137.6, '[lb_av]', '2026-12-20', '12:00')]);
  const c = chartOf('kg', list, 30, T);
  assert.deepEqual([c.rows.length, c.unit, c.mixed, c.dates], [3, 'kg', true, ['26 Nov', '11 Dec', 'Today']]);
  assert.ok(c.marks[1].x - c.marks[0].x > 4 * (c.marks[2].x - c.marks[1].x));
  assert.ok(c.marks.every((m) => m.x >= 4 && m.x <= 96 && m.y >= 0 && m.y <= 100));
  assert.equal(c.marks[1].top, '62.4');
  assert.equal(nearest(c.marks, 0), list.at(-2).id);
  assert.equal(chartOf('kg', list, 30, '2026-10-01'), null);
  assert.match(chartWords('kg', c, T), /^Weight, 3 readings\. 26 Nov 61\.0/);
});

test('a very high or low blood pressure still fits its chart', () => {
  const c = chartOf('bp', readingsOf('bp', [...pair(212, 131, T, '08:00'), ...pair(82, 44, T, '09:00')]), 30, T);
  assert.ok(c.marks.every((m) => m.y >= 0 && m.h > 0 && m.y + m.h <= 100));
  assert.ok(c.ticks.length >= 4 && c.ticks.length <= 7);
});

test('fahrenheit and flat values get a chart, and glucose has no line through it', () => {
  const f = chartOf('temp', readingsOf('temp', [row('BODY_TEMPERATURE', 98.6, '[degF]', T, '08:00')]), 30, T);
  assert.ok(f.ticks.at(-1).name - f.ticks[0].name < 4);
  const s = readingsOf('sugar', [1, 2, 3].map((d) => row('BLOOD_GLUCOSE', 90 + d, 'mg/dL', `2026-12-2${d}`, '08:00', { metadata: { context: d === 2 ? 'AFTER_FOOD' : 'BEFORE_FOOD' } })));
  const c = chartOf('sugar', s, 30, T);
  assert.deepEqual([c.line, spark('sugar', s), c.marks.map((m) => m.hollow)], ['', '', [false, true, false]]);
  const flat = readingsOf('kg', ['2026-12-01', '2026-12-08', T].map((d) => kg(60, d, '08:00')));
  assert.equal(spark('kg', flat), 'M4.0 16.0L24.4 16.0L74.0 16.0');
});

test('it opens on a span that has her readings', () => {
  const on = (day) => startSpan(readingsOf('kg', [kg(60, day, '08:00')]), T);
  assert.deepEqual([on('2026-12-20'), on('2026-10-20'), on('2026-02-20'), startSpan([], T)], [0, 1, 2, 1]);
});
