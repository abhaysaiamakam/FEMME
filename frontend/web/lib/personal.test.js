import assert from 'node:assert/strict';
import test from 'node:test';

import { counter, didWords, flipped, layoutFor, learning, mine, moved, orderOf, undoable, valueWords, worth } from './personal.js';

test('her order first, the rest under More, and pregnancy only while it fits', () => {
  const layout = { sections: ['today', 'labs', 'pregnancy', 'cycle'] };
  assert.deepEqual(orderOf(layout, false).near, ['labs', 'cycle']); assert.deepEqual(orderOf(layout, true).near, ['labs', 'pregnancy', 'cycle']); assert.equal(orderOf(layout, false).more.includes('pregnancy'), false); assert.equal(orderOf(layout, false).more.length, 6); assert.equal(orderOf(null, true).near.length, 9);
  assert.deepEqual(layoutFor(['cycle', 'labs'], layout), ['today', 'cycle', 'labs', 'pregnancy']); assert.deepEqual(layoutFor(['cycle'], null), ['today', 'cycle']);
});
test('moving stops at the ends', () => { assert.deepEqual(moved(['a', 'b', 'c'], 2, -1), ['a', 'c', 'b']); assert.deepEqual(moved(['a', 'b'], 0, -1), ['a', 'b']); assert.deepEqual(moved(['a', 'b'], 1, 1), ['a', 'b']); });
test('one to six buttons', () => { assert.deepEqual(flipped(['a'], 'a'), ['a']); assert.deepEqual(flipped(['a', 'b'], 'a'), ['b']); const six = [...'abcdef']; assert.deepEqual(flipped(six, 'g'), six); assert.deepEqual(flipped(['a'], 'b'), ['a', 'b']); });
test('values and changes in words', () => {
  assert.equal(valueWords('quickActions', ['log-food'], () => 'Food'), 'Food'); assert.equal(valueWords('dashboard.layout', ['today', 'labs', 'ai']), 'Lab results, FEMME AI'); assert.equal(valueWords('adaptation.mode', 'AUTO'), 'By itself'); assert.equal(valueWords('content.emphasis', []), 'Nothing in particular'); assert.equal(valueWords('quickActions', null), '');
  assert.equal(didWords({ kind: 'ACCEPTED', at: '2026-12-26T03:00:00Z' }), 'You said yes, 26 December'); assert.equal(mine([{ key: 'proactive.master' }, { key: 'quickActions' }]).length, 1); assert.equal(worth([{ key: 'view.density' }, { key: 'quickActions' }]).length, 1);
});
test('only the newest change of a setting can be undone', () => { const log = [{ id: '1', key: 'q', kind: 'SET' }, { id: '2', key: 'q', kind: 'SET' }, { id: '3', key: 'd', kind: 'REVERTED' }, { id: '4', key: 'd', kind: 'SET' }]; assert.deepEqual([...undoable(log)], ['1']); });
test('what it says about counting', () => { assert.match(learning({ consent: false }), /does not count/); assert.match(learning({ consent: true, paused: true }), /Paused/); assert.match(learning({ consent: true, daysHeld: 1 }), /1 day\./); });
test('counts go together, and stop when she has not said yes', async () => {
  const sent = []; const c = counter(async (e) => { sent.push(e); return { collecting: false }; }, 1e6);
  c.add('A', 'x'); c.add('A', 'y'); await c.flush(); c.add('A', 'z'); await c.flush(); assert.equal(sent.length, 1); assert.equal(sent[0].length, 2);
  c.again(); c.add('A', 'z'); await c.flush(); assert.equal(sent.length, 2);
  const bad = counter(async () => { throw new Error('away'); }, 1e6); bad.add('A', 'x'); await bad.flush();
});
