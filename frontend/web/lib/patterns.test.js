import assert from 'node:assert/strict';
import { test } from 'node:test';

import { adds, daysOf, headline, loggedDays, monthsOf, nameOf, nearWords, notYet, pairsOf, stateOf, usualCount } from './patterns.js';

const N = 'symptoms.night_sweats', H = 'symptoms.headache', p = { first: N, second: H, events: 4, hits: 3, days: 100, windowDays: 20, expected: 1.2 };
const result = { window: { from: '2026-01-10', to: '2026-03-05' }, withinDays: { from: 0, to: 1 }, searchedDays: [['2026-01-10', '2026-02-02'], ['2026-03-01', '2026-03-05']], patterns: [p], spells: { [N]: ['2026-01-12', '2026-01-31', '2026-03-02'], [H]: ['2026-01-13', '2026-01-20', '2026-02-01', '2026-03-02'] } };

test('names are said as she would, and an unknown one still reads', () => {
  assert.equal(nameOf(H, true), 'headaches'); assert.equal(nameOf(N, true), 'night sweats'); assert.equal(nameOf('symptoms.dry_eyes'), 'dry eyes'); assert.equal(nameOf('migraine-episodes'), 'migraine');
});
test('the finding is said with its own days', () => {
  assert.deepEqual(headline(p, result.withinDays), { title: 'Headaches often came with night sweats', line: '3 of your 4 headaches began on the same day as night sweats, or the day after.' });
  assert.equal(nearWords({ from: 1, to: 3 }, 'nausea'), '1 to 3 days after nausea'); assert.equal(nearWords({ from: 1, to: 1 }, 'nausea'), '1 day after nausea'); assert.equal(nearWords({ from: 0, to: 0 }, 'nausea'), 'on the same day as nausea');
});
test('two things are joined only inside the days that were searched, also over the end of a month', () => {
  assert.deepEqual(pairsOf(p, result.spells, result.withinDays).map((x) => x.from), ['2026-01-12', null, '2026-01-31', '2026-03-02']);
  assert.equal(adds(p, result), true); assert.equal(adds({ ...p, hits: 2 }, result), false);
  const feb = monthsOf(p, result)[1]; assert.equal(feb.second[0].at, 0); assert.deepEqual(feb.logged, [[1, 2]]);
});
test('every month of the window is there, newest first', () => {
  const m = monthsOf(p, result); assert.deepEqual(m.map((x) => x.key), ['2026-03', '2026-02', '2026-01']); assert.deepEqual(m[2].logged, [[10, 31]]); assert.deepEqual(m[2].first, [12, 31]);
  assert.deepEqual(daysOf(m[0], p), [{ day: '2026-03-02', what: 'Night sweats and headache', together: true }]);
});
test('what would be usual comes from her cycle, or from plain days without one', () => { assert.equal(usualCount(p), 1); assert.equal(usualCount({ ...p, expected: undefined, windowDays: 50 }), 2); });
test('days are counted once', () => assert.equal(loggedDays(result.searchedDays), 29));
test('each state is told apart', () => {
  const on = { on: true, available: true };
  assert.equal(stateOf({ search: { on: false, available: false } }), 'off'); assert.equal(stateOf({ search: { on: false, available: true } }), 'ask'); assert.equal(stateOf({ search: on, closed: 'NOT_ELIGIBLE' }), 'closed'); assert.equal(stateOf({ search: on, finding: null }), 'wait');
  assert.equal(stateOf({ search: on, finding: { outcome: 'INSUFFICIENT_DATA' } }), 'early'); assert.equal(stateOf({ search: on, finding: { outcome: 'RESULT', result: { patterns: [] } } }), 'none'); assert.equal(stateOf({ search: on, finding: { outcome: 'RESULT', result } }), 'found');
});
test('a reason it does not know still gets kind words', () => assert.equal(notYet({ missingInformation: ['SOMETHING_NEW'] })[0], 'FEMME needs a longer history'));
