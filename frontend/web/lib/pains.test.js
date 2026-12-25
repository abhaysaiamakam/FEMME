import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aloud, begin, clear, firstCall, forgot, hills, lately, refused, rowsOf, sent, short, stop, timing } from './pains.js';

const T = Date.parse('2026-12-26T10:00:00Z'), at = (min, sec = 0) => new Date(T + (min * 60 + sec) * 1000).toISOString();
const saved = [{ id: 'b', startedAt: at(8), endedAt: at(8, 50) }, { id: 'a', startedAt: at(0), endedAt: at(1) }];
test('lengths read plainly', () => { assert.deepEqual([short(52), short(60), short(250), short(3900), short(7200)], ['52 sec', '1 min', '4 min 10 sec', '1 hr 5 min', '2 hr']); assert.equal(aloud(61), '1 minute 1 second'); assert.equal(aloud(0), '0 seconds'); });
test('rows are in order, start to start, with the unsent ones among them', () => {
  const rows = rowsOf(saved, [{ key: 'k', startedAt: at(13), endedAt: at(14) }]);
  assert.deepEqual(rows.map((r) => [r.id, r.lasted, r.apart, !!r.waiting]), [['a', 60, null, false], ['b', 50, 480, false], ['k', 60, 300, true]]);
});
test('the last hour leaves out the one before it, and one alone has no gap', () => {
  const rows = rowsOf([...saved, { id: 'old', startedAt: at(-120), endedAt: at(-119) }]);
  assert.deepEqual(lately(rows, T + 10 * 60_000), { count: 2, apart: 480, lasted: 55 });
  assert.equal(lately(rowsOf([saved[1]]), T + 60_000).apart, null);
  assert.deepEqual(lately([], T), { count: 0, apart: null, lasted: null });
});
test('hills: only the last half hour, the live one last at the right edge', () => {
  const list = hills(rowsOf(saved), T + 34 * 60_000, T + 35 * 60_000);
  assert.deepEqual(list.map((h) => h.id), ['b', 'now']); assert.ok(list[1].x > 340 && list[0].x < list[1].x); assert.ok(list.every((h) => !/NaN/.test(h.d)));
});
test('one left running is asked about', () => { assert.equal(forgot(T, T + 4 * 60_000), false); assert.equal(forgot(T, T + 6 * 60_000), true); });
test('before 37 weeks the call is about early labour; unknown weeks get the general one', () => { assert.match(firstCall(30).ask, /before 37 weeks/); for (const w of [37, 41, 0]) assert.match(firstCall(w).ask, /Waters/); });
test('one that could not be sent stays until it is, and belongs to one pregnancy', () => {
  begin('p', T); assert.equal(timing('p').from, T); assert.equal(timing('other').from, 0);
  stop('p', T + 50_000, 'k1'); assert.deepEqual([timing('p').from, timing('p').queue.length], [0, 1]);
  refused('p', 'k1', 'no'); assert.equal(timing('p').queue[0].bad, 'no');
  begin('p', T + 1); clear('p'); assert.equal(timing('p').queue.length, 1);
  sent('p', 'k1'); assert.equal(timing('p').queue.length, 0);
});
