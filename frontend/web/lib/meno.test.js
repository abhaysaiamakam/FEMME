import assert from 'node:assert/strict';
import test from 'node:test';
import { KNOW, SOON, closePart, flushesOf, lastPeriod, leadOf, monthOne, openPart, partsOf, seriesOf, startsOf, todays } from './meno.js';

const T = '2026-12-25', D = (value) => ({ value, precision: 'DAY' }), at = (day, h) => new Date(`${day}T${String(h).padStart(2, '0')}:10:00`).toISOString();
const e = (termCode, day, h, o) => ({ id: `${termCode}${day}${h ?? ''}`, termCode, ...(h === undefined ? { startedOn: D(day) } : { startedAt: at(day, h) }), ...o });
const list = [e('HOT_FLUSHES', T, 9), e('HOT_FLUSHES', T, 14), e('HOT_FLUSHES', '2026-12-10', 3), e('HOT_FLUSHES', '2026-12-10', 23), e('HOT_FLUSHES', '2026-11-20'), e('HOT_FLUSHES', '2026-12-11', 9, { duplicateOfId: 'x' }), e('NIGHT_SWEATS', '2026-12-10'), e('VAGINAL_DRYNESS', '2026-12-10')];
const cycles = [{ id: 'c', start: '2026-11-27', open: true, length: null }, { id: 'b', start: '2026-10-11', length: 47 }, { id: 'a', start: '2026-01-02', length: null, aside: true }];

test('flushes are counted by day, the latest first, with the time only when there is one', () => {
  const f = flushesOf(list, T);
  assert.equal(f.length, 5); assert.equal(todays(f, T).length, 2);
  assert.deepEqual(leadOf(f, T), ['Hot flushes on 2 days in the last 4 weeks', 'The latest one: today, 2:10 pm.']);
  assert.deepEqual(leadOf(f.slice(-1), T), ['No hot flushes logged in the last 4 weeks', 'The latest one: 20 November.']); assert.equal(leadOf([], T)[0], 'No hot flushes logged yet');
});
test('the parts of the day use plain clock hours, and flushes without a time are said apart', () => {
  const p = partsOf(flushesOf(list, T), '2026-10-01');
  assert.deepEqual(p.rows.map((r) => r.n), [1, 1, 0, 2]); assert.deepEqual([p.timed, p.untimed], [4, 1]);
});
test('a gap is given only when the history counts it', () => {
  assert.deepEqual(startsOf(cycles, '2026-01-01', T).map((p) => p.gap), [null, null, 47]);
  assert.deepEqual(lastPeriod(cycles, T), ['Your last period began on 27 November', '28 days ago, from what you logged.']); assert.equal(lastPeriod([], T)[0], 'No periods logged');
});
test('one month lists her records and never the private ones', () => {
  const f = flushesOf(list, T), rows = monthOne('2026-12-01', { series: seriesOf(list, T), starts: startsOf(cycles, '2026-01-01', T), flushes: f, cycles, summary: { result: { months: [{ month: '2026-12', weight: [{ unit: 'kg', lowest: 64.8, highest: 64.8 }] }] } }, today: T });
  assert.deepEqual(rows, [['Hot flushes', '2 days'], ['Night sweats', '1 day'], ['Hot flushes by time', 'morning 1, afternoon 1, night 2'], ['Weight', '64.8 kg']]);
  assert.doesNotMatch(JSON.stringify(rows), /vagin/i);
});
test('what she keeps close is out of the summary until she adds it', () => {
  const raw = { sections: [{ section: 'symptoms', total: 3, undated: 0, items: [{ title: 'Hot flushes', date: D(T) }, { title: 'Vaginal dryness', date: D(T) }, { title: 'Urinary symptoms', date: D('2026-12-01') }] }, { section: 'periods', total: 0, undated: 0, items: [] }] };
  assert.deepEqual(openPart(raw).sections[0], { section: 'symptoms', total: 1, undated: 0, items: [raw.sections[0].items[0]] });
  assert.deepEqual(closePart(raw).lines, [['25 December 2026', 'Vaginal dryness'], ['1 December 2026', 'Urinary symptoms']]);
  const own = { sections: [{ section: 'symptoms', total: 1, undated: 0, items: [{ title: 'Dry and sore', date: D(T), provenance: { sourceId: 'v' } }] }] };
  assert.equal(openPart(own, new Set(['v'])).sections[0].total, 0); assert.equal(closePart(own, new Set(['v'])).n, 1);
});
test('it names no stage for her and compares nothing', () => {
  assert.doesNotMatch(JSON.stringify([leadOf(flushesOf(list, T), T), lastPeriod(cycles, T)]), /menopause|worse|better|more than|fewer|normal/i); assert.equal(SOON.length + KNOW.length, 6);
});
