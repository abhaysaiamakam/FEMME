import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LAST, amount, barSaid, barsOf, firstOf, kindsOf, lineFor, switchesOf, timeOf, toSend, wroteOf } from './rhythms.js';

const T = '2026-12-25', d = (day, signal, value, category) => ({ day, signal, value, ...(category ? { category } : {}) });

test('time and counts read naturally', () => { assert.equal(timeOf(45), '45 min'); assert.equal(timeOf(120), '2 h'); assert.equal(timeOf(67), '1 h 7 min'); assert.equal(amount('PICKUPS', 1), '1 time'); assert.equal(amount('STEPS', 12500), '12,500 steps'); assert.equal(amount('BATTERY_USED_PERCENT', 40), '40%'); });
test('five weeks end yesterday, and a day without a number is a gap, not zero', () => {
  const b = barsOf([d('2026-12-24', 'NIGHT_MINUTES', 60), d('2026-12-23', 'NIGHT_MINUTES', 0), d('2026-12-24', 'PICKUPS', 9)], 'NIGHT_MINUTES', T);
  assert.equal(b.list.length, LAST); assert.equal(b.list[34].day, '2026-12-24'); assert.equal(b.list[33].value, 0); assert.equal(b.list[32].value, null); assert.equal(b.counted, 2); assert.equal(b.list.filter((x) => x.week).length, 7);
  assert.match(barSaid(b.list[32], 'NIGHT_MINUTES'), /no number$/);
});
test('kinds of app are averaged over the days that have numbers', () => {
  const k = kindsOf([d('2026-12-24', 'APP_CATEGORY_MINUTES', 60, 'SOCIAL'), d('2026-12-23', 'APP_CATEGORY_MINUTES', 30, 'OTHER'), d('2026-12-10', 'APP_CATEGORY_MINUTES', 500, 'OTHER')], T);
  assert.equal(k.days, 2); assert.deepEqual(k.rows.map((r) => [r.name, r.value]), [['Social', 30], ['Other apps', 15]]); assert.deepEqual(kindsOf([], T).rows, []);
});
test('what differs from her usual comes first, and too few days says how many more', () => {
  const list = [{ signal: 'SCREEN_MINUTES', state: 'USUAL', asks: true }, { signal: 'PICKUPS', state: 'LOWER', asks: true }]; assert.equal(firstOf(list).signal, 'PICKUPS'); assert.equal(firstOf([]), null);
  assert.match(lineFor({ signal: 'PICKUPS', state: 'NOT_ENOUGH_DATA', baselineDays: 3, recentDays: 7 }), /^3 of 14 days/); assert.match(lineFor({ signal: 'PICKUPS', state: 'NOT_ENOUGH_DATA', baselineDays: 20, recentDays: 1 }), /^Only 1 of the last 7 days has/);
});
test('only finished days of signals she switched on are sent, and nothing twice', () => {
  const s = [{ key: 'PICKUPS', enabled: true }, { key: 'SCREEN_MINUTES', enabled: false }], found = [d('2026-12-23', 'PICKUPS', 5), d('2026-12-24', 'PICKUPS', 6), d(T, 'PICKUPS', 2), d('2026-12-24', 'SCREEN_MINUTES', 90)];
  assert.deepEqual(toSend(found, s, [d('2026-12-23', 'PICKUPS', 5)], T), [d('2026-12-24', 'PICKUPS', 6)]);
});
test('a switch the app cannot read shows only when it is on already', () => assert.deepEqual(switchesOf([{ key: 'STEPS', enabled: true }, { key: 'ACTIVE_MINUTES', enabled: false }, { key: 'PICKUPS', enabled: false }]).map((s) => s.key), ['PICKUPS', 'STEPS']));
test('what she never wrote is left out', () => assert.deepEqual(wroteOf({ sleep: { recordedDays: 2, previousRecordedDays: 0, averageMinutes: 420 }, food: { recordedDays: 0, previousRecordedDays: 0 } }), [{ key: 'sleep', name: 'Sleep', days: 2, before: 0, more: 'about 7 h a night' }]));
