import assert from 'node:assert/strict';
import { test } from 'node:test';

import { basisOf, besideOf, changesOf, daysWords, leadOf, overlaysOf, piecesOf, rangeOf, repeatsOf, scaleOf, strandsOf } from './cycles.js';

const TODAY = '2026-12-25';
const rec = (periodStart, periodEnd, computed) => ({ id: periodStart, periodStart, periodEnd, bleedingIntensity: 'VERY_HEAVY', verification: 'UNVERIFIED', computed: computed === null ? null : { state: 'INCLUDED', periodLengthDays: 5, intervalToNextDays: null, intervalSetAside: false, ...computed } });
const LIST = [rec('2025-12-20', '2025-12-24', { intervalToNextDays: 291, intervalSetAside: true }), rec('2026-10-07', '2026-10-11', { intervalToNextDays: 31 }), rec('2026-11-07', '2026-11-11', { intervalToNextDays: 29 }), rec('2026-12-06', '2026-12-10')];
const summary = (low, high, count, flag, more) => ({ variability: [{ label: 'LAST_6', intervalCount: count, minimumDays: low, maximumDays: high }], variabilityFlag: { exceedsThreshold: flag, observedRangeDays: high - low }, ...more });
const trend = (over) => ({ analytics: { state: 'AVAILABLE' }, trends: [{ series: 'CYCLE_LENGTH', status: 'GENERATED', direction: 'NO_CLEAR_TREND', sampleSize: 6, earlierMedianDays: 29, laterMedianDays: 29, ...over }] });
const pattern = (kind, over) => ({ kind, state: 'AVAILABLE', present: false, usualRangeLowDays: null, usualRangeHighDays: null, ...over });

test('strands are newest first, and the newest one counts the days so far', () => {
  const rows = strandsOf(LIST, TODAY, false);
  assert.deepEqual(rows.map((r) => [r.label, r.days, r.year]), [['So far', 20, ''], ['7 Nov', 29, ''], ['7 Oct', 31, ''], ['20 Dec', 291, '2025']]);
  assert.deepEqual([rows[1].until, rows[1].flow, rows[3].missed], ['2026-12-05', 'very heavy', true]);
});
test('a pregnancy or a birth pauses the count', () => {
  const [row] = strandsOf(LIST, TODAY, true);
  assert.deepEqual([row.days, row.last, row.until], [null, true, '2026-12-10']);
});
test('without the calculations lengths are still counted, and what the server left out stays out', () => {
  assert.deepEqual(strandsOf(LIST.map((c) => ({ ...c, computed: null })), TODAY, false).map((r) => [r.days, r.period]), [[20, 5], [29, 5], [31, 5], [291, 5]]);
  assert.equal(strandsOf([...LIST, rec('2026-12-07', '2026-12-10', { state: 'EXCLUDED' })], TODAY, false).length, 4);
});
test('“usually” is only said when the rule looked and found little difference', () => {
  const rows = strandsOf(LIST, TODAY, false), lead = (s, t) => leadOf({ rows, summary: s, trends: t }).lead;
  assert.equal(lead(summary(29, 30, 6, false)), 'Your cycles are usually 29 to 30 days');
  assert.equal(lead(summary(29, 30, 5, null)), 'Your last 5 cycles were 29 to 30 days');
  assert.equal(lead(summary(28, 41, 6, true)), 'Your cycles change in length');
  assert.match(leadOf({ rows, summary: summary(28, 41, 6, true) }).note, /up to 13 days apart/);
  assert.equal(lead(summary(29, 29, 1, null)), 'Your last cycle was 29 days');
  assert.equal(lead(null), '4 periods, side by side');
  assert.equal(lead(summary(31, 62, 6, true), trend({ direction: 'LENGTHENING', earlierMedianDays: 33, laterMedianDays: 57 })), 'Your cycles are getting longer');
  const fresh = strandsOf([...LIST, rec('2026-12-24', '2026-12-24', { periodLengthDays: 1 })], TODAY, false);
  assert.match(leadOf({ rows: fresh, summary: summary(29, 30, 6, false) }).sub, /lasts 5 days/);
  assert.equal(leadOf({ rows: [] }).first, true);
  assert.equal(leadOf({ rows: rows.slice(0, 1) }).lead, 'Your first cycle is growing');
  assert.equal(leadOf({ rows, paused: true, pregnant: true }).lead, 'Your cycles before this pregnancy');
});
test('a change is named only when the server found one', () => {
  assert.equal(changesOf(trend({ direction: 'SHORTENING', earlierMedianDays: 31, laterMedianDays: 27 }))[0].a, 'Cycle length: getting shorter');
  assert.equal(changesOf(trend({}))[0].b, 'About 29 days, then and now');
  assert.equal(changesOf(trend({ laterMedianDays: 40.5 }))[0].b, 'It goes up and down, without a direction');
  assert.equal(changesOf(trend({ status: 'INSUFFICIENT_DATA', direction: null, sampleSize: 5 }))[0].b, 'FEMME needs 6 full cycles. You have 5.');
  assert.deepEqual(changesOf({ analytics: { state: 'UNAVAILABLE' } }), []);
});
test('what repeats, what does not, and when FEMME may not look', () => {
  const kinds = ['RECURRING_SHORT_CYCLES', 'RECURRING_LONG_CYCLES', 'RECURRING_SPOTTING_TIMING'];
  const found = repeatsOf({ consentGranted: true, patterns: [pattern(kinds[0]), pattern(kinds[1]), pattern(kinds[2], { present: true, occurrences: 5, cyclesConsidered: 7, cycleDayFrom: 15, cycleDayTo: 18 })] });
  assert.deepEqual(found.rows.map((r) => [r.a, r.b]), [['Spotting around days 15 to 18', 'In 5 of your last 7 cycles'], ['Nothing else keeps coming back', 'No repeated short cycles or long cycles']]);
  assert.equal(repeatsOf({ consentGranted: true, patterns: kinds.map((k) => pattern(k, { state: 'WITHHELD' })) }).rows[0].key, 'few');
  assert.equal(repeatsOf({ consentGranted: false, patterns: kinds.map((k) => pattern(k, { state: 'CONSENT_REQUIRED' })) }).ask, true);
  assert.equal(repeatsOf({ consentGranted: true, patterns: kinds.map((k) => pattern(k, { state: 'WAITING' })) }).waiting, true);
});
test('symptoms land on the right day of the right cycle', () => {
  const rows = strandsOf(LIST, TODAY, false), sym = (date) => ({ date, recorded: [{ labelCode: 'RECORDED_SYMPTOM', termCode: 'HEADACHE', termDisplay: 'Headache' }] });
  const all = overlaysOf(rows, [sym('2026-12-05'), sym('2026-12-06'), sym('2026-12-04'), { date: '2026-11-20', recorded: [{ labelCode: 'RECORDED_BLEEDING', intensity: 'SPOTTING' }] }, sym('2025-01-01')]);
  assert.deepEqual(all.map((o) => [o.name, [...o.on]]), [['Headache', [['2026-11-07', [28, 29]], ['2026-12-06', [1]]]], ['Spotting', [['2026-11-07', [14]]]]]);
  assert.equal(daysWords([1, 2, 5]), 'days 1, 2 and 5');
});
test('the picture fits, and the calendar is read in pieces', () => {
  assert.deepEqual(scaleOf(strandsOf(LIST.slice(1), TODAY, false), { high: 31 }), { max: 34, marks: [10, 20, 30] });
  assert.equal(scaleOf(strandsOf(LIST, TODAY, false), null).max, 120);
  assert.deepEqual(piecesOf('2025-12-20', TODAY), [['2025-12-20', '2026-12-20'], ['2026-12-21', TODAY]]);
  assert.equal(rangeOf(summary(null, null, 0, null)), null);
  assert.equal(besideOf({ days: 33 }, { low: 29, high: 30, count: 5 }, true), 'Longer than your usual 29 to 30 days.');
  assert.equal(basisOf({ dataQuality: { excluded_record_count: 1, set_aside_interval_count: 1 } }, LIST).length, 4);
});
