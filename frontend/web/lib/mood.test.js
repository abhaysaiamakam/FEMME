import assert from 'node:assert/strict';
import { test } from 'node:test';

import { byDay, dayOf, earlier, enough, monthHead, monthView, pagesOf, valueOf, wordOf } from './mood.js';
import { MOODS } from './moods.js';

let n = 0;
const local = (day, h) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, h).toISOString(); };
const mood = (day, rating, h) => ({ id: `m${n += 1}`, kind: 'MOOD', rating, createdAt: local('2026-12-25', 12), ...(h === undefined ? { occurredAt: null, occurredOn: { value: day, precision: 'DAY' } } : { occurredAt: local(day, h) }) });
const page = (day, content, h = 9) => ({ id: `p${n += 1}`, content, createdAt: local(day, h), occurredAt: local(day, h) });
const T = '2026-12-25', MONTH = '2026-12-01';

test('a record belongs to the day it was for her, also late at night', () => {
  assert.equal(dayOf(mood('2026-12-20', 3, 23)), '2026-12-20');
  assert.equal(dayOf(mood('2026-12-19', 3)), '2026-12-19');
});

test('the newest mood of a day is the one shown, and the others are told', () => {
  const book = byDay([mood(T, 1, 9), mood(T, 4, 18), { id: 'e', kind: 'ENERGY', rating: 2, occurredAt: local(T, 8), createdAt: local(T, 8) }, { id: 's', kind: 'STRESS', stressLevel: 'HIGH', occurredAt: local(T, 8), createdAt: local(T, 8) }]);
  const e = book.get(T);
  assert.deepEqual([valueOf(e, 'MOOD'), valueOf(e, 'ENERGY'), valueOf(e, 'STRESS'), valueOf(undefined, 'MOOD')], [4, 2, 3, 0]);
  assert.match(earlier(e, MOODS), /^Earlier: low at 9:00\sam\.$/);
  assert.match(earlier(e, MOODS, true), /low at 9:00\sam, good at 6:00\spm/);
  assert.equal(earlier(undefined, MOODS), '');
  assert.equal(wordOf('STRESS', 3, MOODS), 'High stress');
});

test('a gap breaks the line, and a period is shaded inside the month only', () => {
  const book = byDay([mood('2026-12-01', 3, 9), mood('2026-12-02', 4, 9), mood('2026-12-05', 1, 9)]);
  const v = monthView({ book, month: MONTH, today: T, kind: 'MOOD', moods: MOODS, cycles: [{ periodStart: '2026-11-29', periodEnd: '2026-12-02' }, { periodStart: '2026-12-30', periodEnd: '2027-01-03' }, { periodStart: '2026-10-01', periodEnd: '2026-10-04' }] });
  assert.equal(v.dots.length, 3);
  assert.deepEqual(v.path.match(/[ML]/g), ['M', 'L', 'M']);
  assert.equal(v.spans.length, 2);
  assert.ok(Math.abs(v.spans[0].left) < 1e-9 && Math.abs(v.spans[0].width - (2 / 31) * 100) < 1e-9);
  assert.ok(v.spans[1].left + v.spans[1].width <= 100 + 1e-9);
  assert.deepEqual(v.counts, [1, 0, 1, 1, 0]);
  assert.equal(v.days.length, 25);
});

test('the headline only counts what she logged', () => {
  const head = (list, kind = 'MOOD', month = MONTH) => { const view = monthView({ book: byDay(list), month, today: T, kind, moods: MOODS }); return monthHead({ view, kind, month, today: T, moods: MOODS }); };
  const good = ['01', '02', '03'].map((d) => mood(`2026-12-${d}`, 4, 9)), low = ['04', '05', '06'].map((d) => mood(`2026-12-${d}`, 1, 9));
  assert.deepEqual(head([...good, low[0]]), ['You logged good most often', '3 of the 4 days you logged in December so far.']);
  assert.deepEqual(head([...good, ...low]), ['You logged low and good most often', '3 days each, of the 6 you logged in December so far.']);
  assert.deepEqual(head([good[0]]), ['Your moods, day by day', '1 day logged in December so far.']);
  assert.equal(head([])[0], 'No mood logged in December');
  assert.equal(head([], 'STRESS', '2026-11-01')[0], 'No stress logged in November');
});

test('her pages come newest first, with the face of their day', () => {
  const book = byDay([mood('2026-12-09', 5, 9)], [page('2026-12-09', 'one', 9), page('2026-12-09', 'two', 20), page('2026-12-19', 'three'), page('2026-11-30', 'before')]);
  assert.deepEqual(pagesOf(book, MONTH).map((p) => [p.text, p.mood]), [['three', -1], ['two', 4], ['one', 4]]);
});

test('reading stops once the month is covered', () => {
  assert.equal(enough([mood('2026-12-03', 3, 9)], 'more', MONTH), false);
  assert.equal(enough([mood('2026-11-30', 3, 9)], 'more', MONTH), true);
  assert.equal(enough([], null, MONTH), true);
});
