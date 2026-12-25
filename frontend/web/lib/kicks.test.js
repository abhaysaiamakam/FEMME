import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as K from './kicks.js';

const T = Date.parse('2026-12-26T14:00:00Z'), M = 60_000;
test('the first tap starts the count, and a tap by mistake can be taken back', () => {
  let c = K.start('p', T); assert.equal(c.at.length, 1); c = K.tap(c, T + M); assert.equal(c.at.length, 2); c = K.takeBack(c); assert.equal(c.at.length, 1); assert.equal(K.takeBack(c), null);
});
test('the ring is one hour, and a second hour goes round further in', () => {
  const c = K.tap(K.tap(K.start('p', T), T + 15 * M), T + 75 * M), r = K.ringOf(c, T + 90 * M);
  assert.ok(Math.abs(r.dots[0].x - 160) < 1e-6 && r.dots[0].y < 20); assert.ok(r.dots[1].x > 300); assert.ok(r.dots[2].x < r.dots[1].x); assert.equal(r.part, 0.5); assert.equal(r.hours, 1);
});
test('time is said in words', () => { assert.equal(K.lasted(20_000), 'less than a minute'); assert.equal(K.lasted(61 * M), '1 hour 1 minute'); assert.equal(K.lasted(120 * M), '2 hours'); assert.equal(K.running(65_000), '1:05'); assert.equal(K.running(3_725_000), '1:02:05'); });
test('a count left running ends at its last movement, and is never longer than the server allows', () => {
  const c = K.tap(K.start('p', T), T + 5 * M);
  assert.equal(K.leftLong(c, T + 10 * M), false); assert.equal(K.leftLong(c, T + 15 * M), true); assert.equal(K.endOf(c, T + 40 * M, false), T + 40 * M); assert.equal(K.endOf(c, T + 40 * M, true), T + 5 * M); assert.equal(K.endOf(c, T + 1500 * M, false), T + 5 * M);
});
test('what is sent is the count and her own words, and nothing else', () => {
  const c = K.tap(K.start('p', T), T + M);
  assert.deepEqual(K.bodyOf(c, T + 2 * M, { worried: false, note: ' ' }), { startedAt: '2026-12-26T14:00:00.000Z', endedAt: '2026-12-26T14:02:00.000Z', movements: 2 });
  assert.deepEqual(K.backOf({ id: 'x', startedAt: 'a', endedAt: 'b', movements: 0, worried: true, note: null, guidance: {} }), { startedAt: 'a', endedAt: 'b', movements: 0, worried: true });
});
test('earlier counts are grouped by day, newest first, with no judgement in the words', () => {
  const s = (d, n) => ({ startedAt: `${d}T10:00:00Z`, endedAt: `${d}T10:40:00Z`, movements: n, worried: false });
  const days = K.daysOfCounts([s('2026-12-24', 3), s('2026-12-24', 1), s('2026-12-20', 0)]); assert.deepEqual(days.map((d) => d.list.length), [2, 1]);
  assert.equal(K.saidOf(s('2026-12-24', 1)), '1 movement'); assert.equal(K.saidOf({ movements: 0, worried: true }), 'You were worried'); assert.equal(K.spanOf(s('2026-12-24', 1)), '40 minutes');
  assert.doesNotMatch(JSON.stringify(K.URGENT), /normal|wait and see/i);
});
test('a count belongs to one pregnancy and is gone once it is finished', () => { K.keep(K.start('p', T)); assert.equal(K.counting('p').at.length, 1); assert.equal(K.counting('q'), null); K.keep(null); assert.equal(K.counting('p'), null); });
