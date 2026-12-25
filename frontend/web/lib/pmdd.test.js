import assert from 'node:assert/strict';
import test from 'node:test';
import { ASK, bodyOf, countOf, cycleWords, dailyPaper, daysOf, linesOf, marksOf, placeOf, scaleOf, sizeOf, tapOf } from './pmdd.js';

const T = '2026-12-25', closed = { id: 'a', start: '2026-11-01', last: '2026-11-28', open: false, length: 28, bleed: 5 }, now = { id: 'b', start: '2026-11-29', last: T, open: true, length: null, day: 27, bleed: 4 };
const e = (day, o) => [day, { day, irritability: 'NOT_SAID', anxiety: 'NOT_SAID', lowMood: 'NOT_SAID', dayAffected: 'NOT_SAID', lifeAffected: 'NOT_SAID', ...o }];
const days = new Map([e('2026-11-02', { irritability: 'NONE' }), e('2026-11-25', { irritability: 'SEVERE', lowMood: 'A_LITTLE' }), e('2026-11-28', { irritability: 'QUITE_A_LOT' }), e(T, { lowMood: 'A_LITTLE' })]);

test('a tap adds, changes, takes back, and removes the day when nothing is left', () => {
  assert.deepEqual(tapOf(undefined, 'anxiety', 'NONE'), { do: 'add', body: { anxiety: 'NONE' } });
  assert.deepEqual(tapOf(days.get('2026-11-25'), 'anxiety', 'NONE'), { do: 'change', body: { anxiety: 'NONE' } });
  assert.deepEqual(tapOf(days.get('2026-11-25'), 'lowMood', 'A_LITTLE'), { do: 'change', body: { lowMood: 'NOT_SAID' } });
  assert.deepEqual(tapOf(days.get(T), 'lowMood', 'A_LITTLE'), { do: 'remove' });
});
test('a day is placed from recorded periods, both ways, and never by a guess', () => {
  const m = marksOf(closed, days, 'irritability');
  assert.deepEqual(m.map((x) => [x.n, x.left, x.h]), [[2, 27, 0], [25, 4, 3], [28, 1, 2]]);
  assert.equal(marksOf(now, days, 'lowMood')[0].left, null);
  assert.equal(placeOf('2026-11-25', [now, closed], T), 'Day 25, counted from 1 November. 4 days before the next period.');
  assert.equal(placeOf(T, [now, closed], T), 'Day 27, counted from 29 November.'); assert.match(placeOf(T, [], T), /Add your periods/); assert.equal(placeOf('2026-01-01', [now, closed], T), '');
});
test('a day without an answer is counted apart from none', () => {
  assert.deepEqual(countOf(closed, marksOf(closed, days, 'irritability')), [['Severe', '1 day'], ['Quite a lot', '1 day'], ['None', '1 day'], ['No answer', '25 days']]);
  assert.doesNotMatch(cycleWords(closed, marksOf(closed, days, 'irritability'), 'Irritable', T), /pattern|usual|average|score|because|worse|better/i);
});
test('with no periods the last five weeks are shown, and not called a cycle', () => {
  const [w] = linesOf([], T); assert.equal(sizeOf(w), 35); assert.equal(marksOf(w, days, 'lowMood').length, 2);
  assert.deepEqual(scaleOf([w]).marks, [1, 10, 20, 30]); assert.equal(linesOf([now, closed, now, closed, now], T).length, 4); assert.equal(scaleOf([{ start: '2026-01-01', last: '2026-04-10' }]).marks[1], 30);
});
test('days in words, other symptoms once a day, and the private part of the summary', () => {
  assert.deepEqual(daysOf(closed, days)[1], { day: '2026-11-25', n: 25, said: 'Irritable: severe. Low: a little' });
  const s = (termCode, day) => ({ termCode, startedOn: { value: day, precision: 'DAY' }, duplicateOfId: null });
  assert.deepEqual(bodyOf([s('BLOATING', T), s('BLOATING', T), s('FATIGUE', '2026-12-01'), s('LOW_ENERGY', '2026-12-02'), s('FATIGUE', '2025-01-01')], '2026-10-01', T), [{ name: 'Tired', n: 2 }, { name: 'Bloating', n: 1 }]);
  const p = dailyPaper({ dailyEntries: { total: 1, truncated: 0, items: [{ ...days.get('2026-11-25'), cycle: { cycleDay: 25 } }] } });
  assert.deepEqual([p.count, p.lines], ['1 day', [['25 November 2026', 'Day 25 of the cycle. Irritable: severe. Low: a little']]]); assert.equal(dailyPaper({}).count, 'None');
});
test('nothing here asks about self-harm', () => assert.doesNotMatch(JSON.stringify(ASK), /harm|suicid|hopeless|die/i));
