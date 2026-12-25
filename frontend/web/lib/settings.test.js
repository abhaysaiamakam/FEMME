import test from 'node:test';
import assert from 'node:assert/strict';

import { ASKED, forHer, found, partsOf, shelvesOf, topicOf } from './learn.js';
import { arcOf, dotsOf, inQuiet, nextUp, rowsOf, setBody, spot } from './reminders.js';
import { degreesFor, setUnits, unitFor } from './units.js';

const art = (key, title = key, healthDomain = 'general-womens-health') => ({ key, title, healthDomain });
const Q = { enabled: true, start: '21:00', end: '08:00' };

test('quiet hours cross midnight, and end when they end', () => {
  assert.ok(inQuiet('23:00', Q)); assert.ok(inQuiet('07:59', Q)); assert.ok(!inQuiet('08:00', Q)); assert.ok(!inQuiet('20:59', Q));
  assert.ok(!inQuiet('23:00', { ...Q, enabled: false }));
  assert.ok(inQuiet('13:00', { enabled: true, start: '12:00', end: '14:00' }));
});
test('noon is at the top and midnight at the bottom', () => {
  assert.deepEqual(spot('12:00'), [150, 38]); assert.deepEqual(spot('00:00'), [150, 262]); assert.deepEqual(spot('18:00'), [262, 150]);
  assert.match(arcOf(Q), / 0 0 1 /); assert.match(arcOf({ enabled: true, start: '08:00', end: '23:00' }), / 0 1 1 /); assert.equal(arcOf({ ...Q, enabled: false }), '');
});
const med = (more = {}, set = {}) => ({ id: 'm1', name: 'Metformin', status: 'ACTIVE', doses: [], schedules: [{ id: 's', isActive: true, frequencyType: 'DAILY', timesOfDay: ['08:00', '20:00'], daysOfWeek: [], startsAt: '2026-01-01T00:00:00Z', endsAt: null, timezone: 'Asia/Kolkata' }], set: { enabled: true, leadMinutes: 10, paused: false, recordMissed: false, missedAfterHours: 4, ...set }, ...more });
const ask = (more = {}) => ({ id: 'a1', kind: 'WELLBEING', daysOfWeek: [], timeOfDay: '21:30', enabled: true, version: 1, upcoming: [], ...more });
const base = { schedules: [ask()], meds: [med()], days: [], conditions: [], quiet: Q, prefs: { pausedAll: false } };
test('one list by time; a medicine comes earlier when she asked for that', () => {
  const rows = rowsOf(base, '2026-12-26', new Date('2026-12-26T06:00:00Z'));
  assert.deepEqual(rows.map((r) => r.kind), ['med', 'ask']); assert.deepEqual(rows[0].times, ['07:50', '19:50']);
  assert.match(rows[1].note, /quiet hours end, 8:00 am/);
  assert.deepEqual(nextUp(rows, '12:00'), { total: 3, next: { t: '19:50', name: 'Metformin' } }); assert.equal(nextUp(rows, '23:00').next, null);
  assert.equal(dotsOf(rows).length, 3);
});
test('off, paused and not today do not count', () => {
  const at = (x) => rowsOf({ ...base, ...x }, '2026-12-26', new Date('2026-12-26T06:00:00Z')); // a Saturday
  assert.equal(nextUp(at({ prefs: { pausedAll: true } }), '00:00').total, 1);
  assert.equal(nextUp(at({ meds: [med({}, { paused: true })], schedules: [ask({ enabled: false })] }), '00:00').total, 0);
  assert.equal(nextUp(at({ meds: [], schedules: [ask({ daysOfWeek: [1, 2] })] }), '00:00').total, 0);
  assert.equal(at({ meds: [med({ status: 'STOPPED' })] }).length, 1);
  assert.deepEqual(setBody({ enabled: false, leadMinutes: 0, paused: true, recordMissed: false, missedAfterHours: 4, upcoming: [] }, { enabled: true, paused: false }), { enabled: true, leadMinutes: 0, paused: false, recordMissed: false, missedAfterHours: 4 });
});
test('urgent words and help listings are never shelved as articles', () => {
  for (const k of ['safety-fever', 'help-in', 'pregnancy-home-week-10']) assert.equal(topicOf(art(k)), null);
  assert.equal(topicOf(art('wellness-everyday-hydration')), 'food'); assert.equal(topicOf(art('wellness-everyday-routine')), 'move'); assert.equal(topicOf(art('anything', '', 'thyroid')), 'more');
});
test('her shelves come first, and each suggestion says why', () => {
  const list = [art('wellness-sleep-routine'), art('wellness-breathing-slow'), art('pregnancy-week-30', '', 'pregnancy'), art('wellness-pcos-eating', '', 'pcos'), art('wellness-nutrition-phase-menstrual')];
  assert.equal(shelvesOf(list, { stage: 'PREGNANT' })[0].key, 'pregnancy');
  assert.deepEqual(forHer(list, { stage: 'PREGNANT', weeks: 30, today: '2026-12-26' })[0].why, 'You are in week 30');
  assert.deepEqual(forHer(list, { stage: 'CYCLING', codes: ['PCOS'], cycleDay: 3, today: '2026-12-26' }).slice(0, 2).map((a) => a.key), ['wellness-nutrition-phase-menstrual', 'wellness-pcos-eating']);
  assert.ok(forHer(list, { stage: null, today: '2026-12-26' }).every((a) => a.why === 'For any day')); assert.deepEqual(forHer([], { today: '2026-12-26' }), []);
});
test('a text keeps every word, with the care part on its own', () => {
  const body = 'One. Two. Three. Speak to your doctor if it lasts. If you are in danger, call. This is general wellbeing information. It is not care. This is demonstration content and has not been clinically reviewed.', p = partsOf(body);
  assert.deepEqual(p.text, ['One. Two.', 'Three.']); assert.match(p.care, /^Speak .* call\.$/); assert.match(p.notes, /clinically reviewed\.$/);
  assert.equal([...p.text, p.care, p.notes].join(' '), body);
  assert.deepEqual(partsOf('Milk: boil it.\nEggs: cook them.').text, ['Milk: boil it.', 'Eggs: cook them.']);
});
test('search finds articles and answers', () => {
  const r = found([art('wellness-sleep-routine', 'A steady sleep routine'), art('safety-fever', 'sleep')], ' SLEEP ');
  assert.equal(r.reads.length, 1); assert.equal(found([], '  '), null); assert.ok(found([], 'period').asked.length); assert.equal(found([], 'zzz').asked.length, 0);
  assert.ok(ASKED.every((x) => x.length === 3));
});
test('her units, and nothing when she has not chosen', () => {
  setUnits({ weightUnit: 'LB' }); assert.equal(unitFor('kg'), '[lb_av]'); assert.equal(unitFor('temp'), null); assert.equal(unitFor('bp'), null); assert.equal(degreesFor(), null);
  setUnits(null); assert.equal(unitFor('kg'), null);
});
test('less movement answers for the device, and the buzz can be off', async () => {
  const kept = new Map(), data = {}; Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) } });
  globalThis.document = { documentElement: { dataset: data } };
  const { setDevice, startDevice, device } = await import('./device.js');
  let told = 0, buzzed = 0; const w = { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), navigator: { vibrate: () => { buzzed += 1; return true; } } };
  startDevice(w); const m = w.matchMedia('(prefers-reduced-motion:reduce)'), hear = () => { told += 1; }; m.addEventListener('change', hear);
  assert.equal(m.matches, false); setDevice('calm', true); assert.equal(m.matches, true); assert.equal(told, 1); assert.equal(data.calm, '1'); m.removeEventListener('change', hear);
  setDevice('still', true); assert.equal(w.navigator.vibrate(10), false); setDevice('still', false); w.navigator.vibrate(10); assert.equal(buzzed, 1);
  setDevice('size', 'large'); assert.equal(data.size, 'large'); setDevice('size', ''); assert.equal('size' in data, false); setDevice('calm', false); assert.equal(told, 1); assert.deepEqual(device(), { size: '', calm: false, still: false }); assert.equal(kept.size, 0);
  delete globalThis.document;
});
