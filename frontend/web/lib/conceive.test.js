import assert from 'node:assert/strict';
import test from 'node:test';
import { DOCTOR, FACTS, TIPS, estimatesOf, headOf, pathOf, petalsOf, readDay, spanOf, testLine, whereOf } from './conceive.js';
import { range } from './calendar.js';

const T = '2026-12-25', cycles = [{ periodStart: '2026-12-12', periodEnd: '2026-12-16' }, { periodStart: '2026-11-14', periodEnd: '2026-11-18' }], open = [{ id: 'a', startedOn: '2026-08-03', endedOn: null }];
const cal = (fertile, next, egg = []) => ({ days: range('2026-12-01', '2027-01-31').map((date) => ({ date, estimated: [[fertile, 'FERTILE_WINDOW'], [next, 'NEXT_PERIOD'], [egg, 'OVULATION']].filter(([l]) => l.length && date >= l[0] && date <= l.at(-1)).map(([, type]) => ({ type })) })) });
const est = (f, n, e) => estimatesOf(cal(f, n, e), '2026-12-12'), none = est([], []), JAN = ['2027-01-08', '2027-01-10'];
const where = (e, more = {}) => whereOf({ trying: open, tests: [], cycles, est: e, today: T, ...more });

test('each moment of the cycle has its own screen', () => {
  assert.equal(where(est(['2026-12-27', '2027-01-02'], JAN)), 'BEFORE');
  assert.equal(where(est(['2026-12-20', '2026-12-26'], JAN)), 'DURING');
  assert.equal(where(est(['2026-12-20', '2026-12-25'], JAN)), 'DURING');
  assert.equal(where(est(['2026-12-15', '2026-12-21'], JAN)), 'WAIT');
  assert.equal(where(est([], ['2026-12-20', '2026-12-23'])), 'LATE');
  assert.equal(where(none), 'NONE');
});

test('nothing starts, or starts again, without her', () => {
  assert.equal(where(none, { trying: [] }), 'START');
  assert.equal(where(none, { trying: [{ startedOn: '2026-08-03', endedOn: '2026-12-18', ending: 'PAUSED' }] }), 'PAUSED');
  assert.equal(where(none, { trying: [{ startedOn: '2026-08-03', endedOn: '2026-12-18', ending: 'STOPPED' }] }), 'START');
});

test('a positive test counts only for this cycle, and a later negative replaces it', () => {
  const pos = (day) => ({ day, result: 'POSITIVE' });
  assert.equal(where(none, { tests: [pos('2026-12-24')] }), 'POSITIVE');
  assert.equal(where(none, { tests: [pos('2026-12-01')] }), 'NONE');
  assert.equal(where(none, { tests: [pos('2026-12-22'), { day: '2026-12-24', result: 'NEGATIVE' }] }), 'NONE');
  assert.equal(where(none, { tests: [pos('2026-12-24'), { day: T, result: 'UNCLEAR' }] }), 'POSITIVE');
});

test('petals are the server’s days, the same for each, with gold dots only on its ovulation days', () => {
  const e = est(['2026-12-20', '2026-12-26'], JAN, ['2026-12-24', '2026-12-26']), p = petalsOf({ where: 'DURING', est: e, today: T });
  assert.deepEqual(p.days.map((d) => d.date), [20, 21, 22, 23, 24, 25, 26]);
  assert.deepEqual(p.days.filter((d) => d.egg).map((d) => d.date), [24, 25, 26]);
  assert.deepEqual([p.red, p.days[5].week, p.days[4].gone, p.days[6].gone], [false, 'Today', true, false]);
  assert.equal(petalsOf({ where: 'WAIT', est: e, today: T }).red, true);
  assert.equal(petalsOf({ where: 'NONE', est: none, today: T }), null);
});

test('the words follow the dates and never promise', () => {
  const e = est(['2026-12-20', '2026-12-26'], JAN), h = (w, more) => headOf({ where: w, est: e, today: T, cycles, ...more });
  assert.match(h('DURING')[1], /from now to tomorrow may count/);
  assert.match(headOf({ where: 'DURING', est: est(['2026-12-20', T], JAN), today: T, cycles })[1], /today may still count/);
  assert.match(h('WAIT')[1], /by 11 January/);
  assert.match(h('NONE')[1], /2 periods/);
  assert.match(h('NONE', { denied: true })[1], /permission/);
  assert.equal(headOf({ where: 'BEFORE', est: est(['2026-12-26', '2026-12-30'], JAN), today: T, cycles })[0], 'Your fertile days may start tomorrow');
  assert.doesNotMatch(JSON.stringify([TIPS, FACTS, DOCTOR]), /chance|%|guarantee|best day/i);
});

test('the path shows only what is known', () => {
  const e = est(['2026-12-27', '2027-01-02'], JAN);
  assert.deepEqual(pathOf({ where: 'BEFORE', est: e, cycles, today: T }), [{ name: 'Period', when: '12 to 16 Dec', on: true }, { name: 'Fertile days', when: '27 Dec to 2 Jan', on: false }, { name: 'Next period', when: '8 to 10 Jan', on: false }]);
  assert.deepEqual(pathOf({ where: 'NONE', est: none, cycles, today: T }), []);
  assert.equal(spanOf(T, T), '25 Dec');
});

test('the test line and the days she types', () => {
  const e = est([], ['2026-12-27', '2026-12-29']);
  assert.equal(testLine({ tests: [], where: 'WAIT', est: e, today: T, cycles }).text, 'Best from 30 December');
  assert.deepEqual(testLine({ tests: [{ day: T, result: 'NEGATIVE' }], where: 'WAIT', est: e, today: T, cycles }), { has: true, text: 'Negative, today' });
  assert.equal(testLine({ tests: [{ day: '2026-11-20', result: 'NEGATIVE' }], where: 'NONE', est: none, today: T, cycles }).text, 'Not logged');
  assert.deepEqual([readDay('2026-12-26', T).error?.slice(0, 11), readDay('2026-02-31', T).error, readDay('', T).error, readDay(T, T).day], ['That day is', 'Choose a day.', 'Choose a day.', T]);
});
