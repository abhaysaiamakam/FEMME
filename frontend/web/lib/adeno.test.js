import assert from 'node:assert/strict';
import test from 'node:test';
import { KNOW, SOON, betweenOf, dayWords, daysWith, leadOf, levelOn, periodsBy, placeOf, privatePaper, tagOf, widest } from './adeno.js';

const T = '2026-12-25', D = (value) => ({ value, precision: 'DAY' });
const cycles = [{ id: 'b', start: '2026-11-30', last: T, open: true, bleed: 4 }, { id: 'a', start: '2026-11-02', last: '2026-11-29', open: false, bleed: null }];
const flow = new Map([['2026-11-30', 'MEDIUM'], ['2026-12-01', 'HEAVY'], ['2026-12-03', 'LIGHT'], ['2026-12-15', 'SPOTTING'], ['2026-11-02', 'HEAVY'], ['2026-11-03', 'LIGHT'], ['2026-11-05', 'LIGHT']].map(([d, intensity]) => [d, { day: d, intensity }]));
const pains = [{ day: '2026-12-16', score: 4, strength: '4 of 10', impact: null }, { day: '2026-12-01', score: 8, strength: '8 of 10', impact: 2 }], got = { flow, heavy: new Set(['2026-12-02', '2026-12-01']), pains, also: { BLOATING: new Set(['2026-12-01']) } };

test('a day has her own level first, then heavy bleeding logged as a symptom, and otherwise nothing', () => {
  assert.equal(levelOn('2026-12-03', flow, new Set(['2026-12-03'])), 1); assert.equal(levelOn('2026-12-02', flow, got.heavy), 3); assert.equal(levelOn('2026-12-20', flow, got.heavy), null);
});
test('a period runs to the day she gave, or on while bleeding is written down, and a day without an answer stays empty', () => {
  const [now, was] = periodsBy(cycles, got);
  assert.deepEqual(now.days.map((d) => d.level), [2, 3, 3, 1]); assert.deepEqual([now.heavy, now.said, now.hurts], [2, 4, 1]);
  assert.deepEqual(was.days.map((d) => d.level), [3, 1]); assert.equal(widest([now, was]), 6);
  assert.equal(periodsBy([{ ...cycles[0], bleed: 6 }], { ...got, heavy: new Set() })[0].days[2].level, null);
  assert.equal(dayWords(now.days[1]), 'Heavy. Pain 8 of 10. Stopped you doing: a lot. Bloated');
});
test('the lead counts days and never calls bleeding too heavy', () => {
  const P = periodsBy(cycles, got);
  assert.deepEqual(leadOf(P, T), ['Your last period had 2 heavy days', 'From 30 November. Pain on 1 of its 4 days.']);
  assert.equal(leadOf([], T)[0], 'No periods logged yet');
  assert.equal(leadOf(periodsBy([{ ...cycles[0], bleed: 3 }], { flow: new Map(), heavy: new Set(), pains: [], also: {} }), T)[0], 'How heavy was your last period?');
  assert.equal(leadOf(periodsBy([{ id: 'n', start: '2026-12-24', last: T, open: true, bleed: null }], { flow: new Map([['2026-12-24', { intensity: 'HEAVY' }], [T, { intensity: 'LIGHT' }]]), heavy: new Set(), pains: [], also: {} }), T)[0], 'Day 2 of your period');
  assert.equal(tagOf(P[1]), '1 heavy day'); assert.doesNotMatch(JSON.stringify([leadOf(P, T), KNOW, SOON]), /too heavy|abnormal|normal|because of/i);
});
test('bleeding and pain between periods are counted apart', () => {
  const P = periodsBy(cycles, got);
  assert.deepEqual(betweenOf(P, got, '2026-11-02', T), { bled: ['2026-12-15', '2026-11-05'], hurt: ['2026-12-16'] });
  assert.equal(placeOf('2026-12-01', P, cycles, T), 'Day 2 of the period from 30 November.'); assert.match(placeOf('2026-12-15', P, cycles, T), /Not in a period/); assert.equal(placeOf('2020-01-01', P, cycles, T), '');
});
test('two entries on one day are one day, and a set-aside copy is none', () => {
  assert.equal(daysWith([{ termCode: 'BLOATING', startedOn: D(T) }, { termCode: 'BLOATING', startedOn: D(T) }, { termCode: 'BLOATING', startedOn: D('2026-12-01'), duplicateOfId: 'x' }], ['BLOATING']).size, 1);
});
test('private answers are their own part of the summary', () => {
  const raw = { sections: [{ section: 'symptoms', items: [{ date: D('2026-12-01'), painDetail: { duringSex: true, openingBowels: null } }, { date: D('2026-12-02'), painDetail: { duringSex: false } }, { date: D('2026-12-03') }] }] };
  assert.deepEqual(privatePaper(raw).lines, [['1 December 2026', 'Pain with sex']]); assert.equal(privatePaper(null).count, 'None');
});
