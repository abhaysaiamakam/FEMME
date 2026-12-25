import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MOMENTS, STARTS, againOf, altOf, fit, pagesOf, placeIn, thenNow, whenOf } from './book.js';

const from = '2026-05-26', photo = (id, day) => ({ id, day, caption: null, createdAt: `${day}T0` });
test('weeks count from her first day, and months without one', () => { assert.equal(placeIn('2026-05-26', from), 'Week 0'); assert.equal(placeIn('2026-12-26', from), 'Week 30'); assert.equal(placeIn('2026-12-26', null), 'December 2026'); assert.equal(placeIn('2026-01-01', from), 'January 2026'); });
test('the book: newest week first, a moment before pictures before words, and words without a page left out', () => {
  const pages = pagesOf({ dates: [{ id: 'w', date: '2026-12-26' }, { id: 'gone', date: '2026-12-26' }], words: [{ id: 'w', content: 'x' }], photos: [photo('p', '2026-12-26'), photo('q', '2026-09-01')], moments: [{ id: 'm', day: '2026-12-26', title: 't' }] }, from);
  assert.deepEqual(pages.map((g) => [g.name, g.list.map((x) => x.id)]), [['Week 30', ['m', 'p', 'w']], ['Week 14', ['q']]]);
  assert.deepEqual(pagesOf({ photos: [photo('p', '2026-12-26')], moments: [{ id: 'm', day: '2026-12-26' }] }, from, 'moment').flatMap((g) => g.list.map((x) => x.id)), ['m']);
});
test('then and now needs two pictures at least a week apart', () => { assert.equal(thenNow([photo('a', '2026-12-26')], from), null); assert.equal(thenNow([photo('a', '2026-12-26'), photo('b', '2026-12-22')], from), null); assert.deepEqual(thenNow([photo('b', '2026-12-26'), photo('a', '2026-09-01')], from).map((p) => [p.id, p.name]), [['a', 'Week 14'], ['b', 'Week 30']]); });
test('undo keeps the time an entry had', () => { assert.deepEqual(againOf({ content: 'x', occurredAt: 'T' }, 'd'), { content: 'x', occurredAt: 'T' }); assert.deepEqual(againOf({ content: 'x' }, 'd'), { content: 'x', occurredOn: { value: 'd', precision: 'DAY' } }); assert.ok(whenOf('a', 'a').occurredAt); assert.ok(whenOf('a', 'b').occurredOn); });
test('pictures are made smaller, never larger', () => { assert.deepEqual(fit(4000, 3000), [2000, 1500]); assert.deepEqual(fit(800, 600), [800, 600]); });
test('names fit what the server takes, and a picture has words for a screen reader', () => { assert.ok(MOMENTS.every((m) => m.length <= 120) && STARTS.length === 3); assert.match(altOf(photo('p', '2026-12-26'), from), /^Your picture, week 30/); });
