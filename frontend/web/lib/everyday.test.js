import assert from 'node:assert/strict';
import { test } from 'node:test';

import { across, amountOf, byDay, dayLead, dayLines, dayOf, drinkLine, enough, entryOf, hm, minuteOf, moveWords, nightOf, overlaps, skyOf, skyWords, sleepAt, totals, weekHead, weekOf, weekView, weeksAgo } from './everyday.js';

let n = 0;
const T = '2026-12-25', at = (day, t) => new Date(`${day}T${t}:00`).toISOString(), id = () => `r${n += 1}`, on = (day) => ({ value: day, precision: 'DAY' }), createdAt = at(T, '12:00');
const sleep = (d1, a, d2, b, more) => ({ id: id(), startedAt: at(d1, a), endedAt: at(d2, b), durationMinutes: null, quality: null, createdAt, ...more });
const drink = (day, t, amount = 250, more) => ({ id: id(), amount, unit: 'mL', drink: 'Water', termCode: 'WATER', createdAt, occurredAt: t ? at(day, t) : null, occurredOn: t ? null : on(day), ...more });
const food = (day, t, categories, more) => ({ id: id(), mealType: 'LUNCH', description: 'Dal and rice', categories, createdAt, occurredAt: t ? at(day, t) : null, occurredOn: t ? null : on(day), ...more });
const move = (day, t, durationMinutes, more) => ({ id: id(), name: 'Walking', termCode: 'WALKING', durationMinutes, steps: null, effort: null, createdAt, startedAt: t ? at(day, t) : null, startedOn: t ? null : on(day), ...more });
const NIGHT = () => sleep('2026-12-24', '23:00', T, '05:30', { quality: 'FAIR' });

test('sleep belongs to the day she woke, and a month belongs to no day', () => {
  assert.equal(dayOf('sleep', NIGHT()), T);
  assert.equal(dayOf('sleep', { startedAt: at('2026-12-24', '23:00'), durationMinutes: 120 }), T);
  assert.equal(dayOf('sleep', { startedOn: on('2026-12-20') }), '2026-12-20');
  assert.equal(dayOf('drink', { occurredOn: { value: '2026-12', precision: 'MONTH' } }), null);
  assert.equal(dayOf('move', move(T, '23:50', 20)), T);
});

test('two clock times make one sleep that ended on the day', () => {
  assert.deepEqual([sleepAt(T, '23:00', '05:30').minutes, sleepAt(T, '23:00', '05:30').a], [390, -60]);
  assert.equal(sleepAt(T, '14:00', '15:10').minutes, 70);
  assert.equal(sleepAt(T, '06:00', '06:00').minutes, 1440);
  const s = NIGHT();
  assert.equal(overlaps([s], new Date(at(T, '05:00')), new Date(at(T, '06:00'))), true);
  assert.equal(overlaps([s], new Date(at(T, '05:30')), new Date(at(T, '06:00'))), false);
  assert.equal(overlaps([s], new Date(at(T, '05:00')), new Date(at(T, '06:00')), s.id), false);
});

test('a day adds up only what she gave, and keeps units it cannot add apart', () => {
  const e = entryOf(byDay({ sleep: [NIGHT()], drink: [drink(T, '09:00'), drink(T, null, 1, { unit: 'L' }), drink(T, '10:00', 2, { unit: 'cups' })], food: [food(T, '13:00', ['PULSES', 'GRAINS']), food(T, '20:00', null)], move: [move(T, '16:00', 25), move(T, null, null, { steps: 4210 })] }), T), t = totals(e);
  assert.deepEqual([t.slept, t.ml, t.odd, t.moved, t.steps, t.groups.map(([k]) => k)], [390, 1250, 1, 25, 4210, ['GRAINS', 'PULSES']]);
  assert.equal(dayLead(e, true), 'You slept 6 h 30 min and moved for 25 min');
  assert.match(drinkLine(e), /^3 drinks, 1,250 ml where you gave an amount in ml\./);
  assert.equal(amountOf(e.drink[1]), '2 cups');
  assert.match(skyWords(e), /Asleep 11:00 pm to 5:30 am\. 3 drinks, 2 meals, 25 min of activity\.$/);
});

test('the first line never calls an empty day missed', () => {
  const none = entryOf(new Map(), T);
  assert.equal(dayLead(none, true), 'Your day starts here');
  assert.equal(dayLead(none, false), 'Nothing logged on this day');
  assert.equal(dayLead(entryOf(byDay({ drink: [drink(T, '09:00')] }), T), true), 'Your day so far');
  assert.deepEqual(dayLines(none).map(([, t]) => t), ['No sleep logged', 'No drinks logged', 'No food logged', 'No activity logged']);
});

test('the strip places only what has a time, and gathers what is close', () => {
  const e = entryOf(byDay({ sleep: [NIGHT()], drink: [drink(T, '09:00'), drink(T, '09:20'), drink(T, '15:00'), drink(T, null)] }), T), sky = skyOf(T, e, 720);
  assert.deepEqual(sky.marks.map((m) => m.n), [2, 1]);
  assert.equal(sky.naps.length, 1);
  assert.ok(Math.abs(sky.naps[0].x - across(-60)) < 0.01 && Math.abs(sky.now - across(720)) < 0.01 && sky.sun);
  assert.equal(skyOf(T, e, 1300).sun, null);
  assert.equal(skyOf(T, e, null).now, null);
  assert.equal(minuteOf(T, at('2026-12-24', '23:00')), -60);
});

test('her night is the longest one that ended by the afternoon', () => {
  const nap = sleep(T, '15:00', T, '16:00'), bit = sleep('2026-12-24', '22:00', '2026-12-24', '23:30');
  assert.equal(nightOf([nap]), null);
  const night = NIGHT();
  assert.equal(nightOf([nap, bit, night]).id, night.id);
});

test('an activity reads as she logged it', () => {
  assert.deepEqual(moveWords(move(T, '16:00', 25, { effort: 'VIGOROUS', steps: 3000 })), ['Walking, 25 min', 'Hard, 4:00 pm, 3,000 steps']);
  assert.deepEqual(moveWords(move(T, null, null, { steps: 4210 })), ['Walking, 4,210 steps', '']);
  assert.equal(moveWords(move(T, null, 10, { name: 'Garba', termCode: 'OTHER' }))[0], 'Garba, 10 min');
  assert.equal(moveWords(move(T, null, 10, { name: 'Skipping', termCode: null }))[0], 'Skipping, 10 min');
  assert.equal(moveWords(move(T, null, 10, { name: 'Evening walk' }))[0], 'Evening walk, 10 min');
});

test('a week of sleep floats between her own times and averages only what she logged', () => {
  const days = weekOf(T, 0), book = byDay({ sleep: [NIGHT(), sleep('2026-12-23', '22:00', '2026-12-24', '06:00'), sleep('2026-12-20', '23:30', '2026-12-21', '07:00')] }), v = weekView({ book, days, lens: 'sleep' });
  assert.deepEqual([days[0], days.length], ['2026-12-19', 7]);
  assert.deepEqual(v.axis.map((a) => a.name), ['9 pm', '12 am', '3 am', '6 am', '9 am']);
  assert.deepEqual(v.cols.map((c) => c.label), ['', '', '7h 30', '', '', '8h', '6h 30']);
  assert.match(v.cols[1].said, /Sunday 20 December, nothing logged/);
  assert.deepEqual(weekHead({ book, days, lens: 'sleep' })[0], '7 h 20 min a night, on average');
  assert.match(weekHead({ book, days, lens: 'sleep' })[1], /^Of the 3 nights you logged\./);
  const early = weekView({ book: byDay({ sleep: [sleep('2026-12-24', '19:00', T, '11:00')] }), days, lens: 'sleep' });
  assert.ok(early.cols[6].bars[0].y >= 0 && early.cols[6].bars[0].y + early.cols[6].bars[0].h <= 100);
  assert.match(weekHead({ book: byDay({ sleep: [NIGHT()] }), days, lens: 'sleep' })[0], /^Sleep on 1 of 7 days$/);
});

test('bars never leave the chart, and a record with no amount still shows', () => {
  const days = weekOf(T, 0), book = byDay({ drink: [drink(T, '09:00', 3400), drink('2026-12-24', null, 2, { unit: 'cups' })], move: [move(T, null, 25), move('2026-12-24', null, null, { steps: 900 })], food: [food(T, '13:00', ['FRUIT']), food('2026-12-23', null, null)] });
  const d = weekView({ book, days, lens: 'drink' }), m = weekView({ book, days, lens: 'move' }), f = weekView({ book, days, lens: 'food' });
  assert.deepEqual([d.axis.map((a) => a.name), d.cols[6].label, d.cols[5].label], [['4 L', '2 L', '0'], '3.4 L', '✓']);
  assert.ok(d.cols[6].bars[0].y >= 0);
  assert.deepEqual([m.axis.map((a) => a.name), m.cols[6].label, m.cols[5].label], [['60', '30', '0'], '25', 'steps']);
  assert.deepEqual([f.grid.map((g) => g.name), f.plain.filter(Boolean).length], [['Fruit'], 2]);
  assert.equal(weekHead({ book, days, lens: 'food' })[0], 'Food on 2 of 7 days');
  assert.equal(weekHead({ book, days: weekOf(T, 1), lens: 'food' })[0], 'No food logged these days');
  assert.deepEqual([weeksAgo(T, T), weeksAgo(T, '2026-12-19'), weeksAgo(T, '2026-12-18')], [0, 0, 1]);
});

test('older pages are read until one is from before the days wanted', () => {
  const rows = [drink(T, '09:00'), drink('2026-12-18', '09:00')];
  assert.equal(enough('drink', rows, 'next', '2026-12-18'), false);
  assert.equal(enough('drink', rows, 'next', '2026-12-19'), true);
  assert.equal(enough('drink', rows, null, '2026-01-01'), true);
  assert.equal(enough('drink', [], 'next', T), false);
  assert.equal(hm(45) + hm(120), '45 min2 h');
});
