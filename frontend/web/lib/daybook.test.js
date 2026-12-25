import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readDay, spansOf } from './calendar.js';
import { along, dayFor, itemsFor, nearDays, partsOf, pastOf, readBook, sourceOf, stripOf, takeOf, whenOf, windowOf } from './daybook.js';
import { localTime } from './log.js';

const D = '2026-12-25', moods = ['Low', 'Flat', 'Okay', 'Good', 'Great'].map((label) => ({ label })), at = (time, day = D) => localTime(day, time).toISOString();
let n = 0;
const item = (type, title, summary, when, more = {}) => { const id = `r${n += 1}`, exact = when.includes('T'); return { id: `${type}:${id}`, type, title, summary, date: { value: when, precision: exact ? 'DATETIME' : 'DAY' }, datePrecision: exact ? 'DATETIME' : 'DAY', dateBasis: 'OCCURRED_AT', provenance: { sourceId: id, informationClass: 'USER_REPORTED', inputChannel: 'FORM' }, revision: { revision: 1, edited: false }, history: { recordType: 'x', recordId: id }, relationships: {}, ...more }; };
const book = (pairs, more = {}) => readBook({ day: D, items: pairs.map(([x]) => x), read: new Map(pairs.filter(([, r]) => r).map(([x, r]) => [x.provenance.sourceId, r])), moods, ...more });

test('a night belongs to the day she woke up, and the window reaches back far enough to find it', () => {
  const x = item('SLEEP', 'Sleep', null, at('23:00', '2026-12-24')), record = { startedAt: at('23:00', '2026-12-24'), endedAt: at('06:25'), quality: 'GOOD', durationMinutes: null, revision: 1 };
  assert.equal(dayFor(x, record), D);
  const { rows } = book([[x, record]]);
  assert.equal(rows[0].name, '7 h 25 min of sleep');
  assert.equal(rows[0].t, -60);
  assert.equal(whenOf(rows[0], D), '11:00 pm to 6:25 am');
  assert.ok(windowOf(D).from <= x.date.value && windowOf(D).to > at('23:59'));
  assert.equal(book([[x, { ...record, endedAt: at('06:25', '2026-12-26'), startedAt: at('23:00') }]]).rows.length, 0);
});

test('other days, plans and the moment something was typed in are not shown as things that happened', () => {
  const all = [item('SYMPTOM', 'Cramps', null, '2026-12-24'), item('MEDICATION_SCHEDULE', 'Planned', null, D), item('CONDITION', 'Condition record: PCOS', 'ACTIVE', at('09:00'), { dateBasis: 'RECORDED_AT' }), item('SYMPTOM', 'Headache', null, D)];
  assert.deepEqual(itemsFor(all, D).map((x) => x.title), ['Headache']);
});

test('a time is shown only when she gave one', () => {
  const { rows } = book([[item('SYMPTOM', 'Headache', null, at('11:30')), { severity: 'MODERATE', bodyLocation: 'Left side', painScore: null, revision: 2 }], [item('SYMPTOM', 'Cramps', null, D), { severity: null, revision: 1 }]]);
  assert.deepEqual(partsOf(rows).map((p) => [p.name, p.list.map((r) => [r.name, r.detail])]), [['Morning', [['Headache', 'Moderate, left side']]], ['Through the day', [['Cramps', '']]]]);
});

test('her last mood is the face, earlier ones stay in the list, and her words are kept with what they belong to', () => {
  const { face, rows, words } = book([[item('CHECK_IN', 'Mood', '2 of 5', at('08:00')), { kind: 'MOOD', rating: 2, occurredAt: at('08:00') }], [item('CHECK_IN', 'Mood', '4 of 5', at('18:00')), { kind: 'MOOD', rating: 4, occurredAt: at('18:00'), note: 'Better' }], [item('JOURNAL', 'Journal entry', null, at('20:00')), { content: 'A long day', revision: 3 }]]);
  assert.equal(face.mood, 3);
  assert.deepEqual(rows.map((r) => r.name), ['Felt flat']);
  assert.deepEqual(words.map((w) => [w.kind, w.text]), [['note', 'Better'], ['journal', 'A long day']]);
});

test('drinks are one line, and only the newest is taken away', () => {
  const a = item('HYDRATION', 'Water', '250 mL', at('15:00')), b = item('HYDRATION', 'Water', '250 mL', at('09:00')), tea = item('HYDRATION', 'Tea', '1 cup', D);
  const [water] = book([[a], [b]]).rows;
  assert.equal(water.name, '2 glasses of water'); assert.equal(water.detail, '500 ml in all'); assert.equal(water.remove, `/health/hydration/${a.provenance.sourceId}`);
  assert.equal(book([[a], [tea]]).rows[0].detail, 'Water, Tea');
});

test('blood pressure is one reading, a dose says what happened to it, and a feed count gives its times', () => {
  const t = at('09:30'), { rows } = book([[item('MEASUREMENT', 'BLOOD_PRESSURE_SYSTOLIC', '112 mmHg', t)], [item('MEASUREMENT', 'BLOOD_PRESSURE_DIASTOLIC', '72 mmHg', t)], [item('MEDICATION_DOSE', 'Dose skipped: Iron', null, at('08:00'), { relationships: { medicationId: 'm1' } })]], { feeds: [{ startTime: '19:15' }, { startTime: '01:20' }, {}] });
  assert.deepEqual(rows.map((r) => [r.name, r.detail]), [['Iron', 'Skipped'], ['Blood pressure 112 over 72', 'mmHg'], ['3 feeds', 'First at 1:20 am, last at 7:15 pm']]);
  assert.match(rows[0].remove, /^\/health\/medications\/m1\/doses\//);
  assert.equal(stripOf(rows).marks.length, 1); // a skipped dose did not happen, so it is not on the strip
});

test('the strip runs from 9 pm to midnight and marks never sit on each other', () => {
  assert.equal(along(-180), 0); assert.equal(along(1440), 100); assert.equal(Math.round(along(720)), 56);
  const { marks } = stripOf([540, 545, 550, 555, 560].map((t, i) => ({ id: i, t, icon: `i${i}` })));
  for (const a of marks) for (const b of marks) if (a !== b && a.line === b.line) assert.ok(Math.abs(a.left - b.left) >= 9.6 - 1e-9);
  assert.equal(marks.length, 5);
  assert.equal(stripOf([500, 520, 600].map((t, i) => ({ id: i, t, icon: 'pulse' }))).marks.length, 2);
});

test('the same day of earlier cycles is only compared when that cycle reached it', () => {
  const rec = (id, periodStart, periodEnd) => ({ id, periodStart, periodEnd, verification: 'UNVERIFIED' }), days = new Map();
  for (const d of ['2026-11-26', '2026-10-25']) days.set(d, readDay({ recorded: [{ labelCode: 'RECORDED_SYMPTOM', termCode: 'HEADACHE', termDisplay: 'Headache', severity: 'MILD' }] }));
  const spans = spansOf([rec('a', '2026-10-06', '2026-10-10'), rec('b', '2026-11-07', '2026-11-11'), rec('c', '2026-12-06', '2026-12-10')], days);
  const near = nearDays({ day: D, spans, days, cycling: true });
  assert.equal(near.title, 'Day 20 in your last cycles');
  assert.deepEqual(near.rows.map((r) => [r.day, r.text]), [['2026-11-26', 'Headache, mild'], ['2026-10-25', 'Headache, mild']]);
  assert.equal(nearDays({ day: '2027-01-05', spans, days, cycling: true }), null); // day 31: the cycles before were shorter or not read
  assert.equal(nearDays({ day: '2026-12-24', spans, days: new Map([['2026-11-25', readDay({})], ['2026-10-24', readDay({})]]), cycling: true }), null); // nothing to put side by side
  assert.equal(nearDays({ day: '2026-11-27', spans, days, cycling: false }).title, 'The days before');
});

test('earlier versions say what it said, and only then', () => {
  const past = pastOf({ recordType: 'symptoms', revisions: [{ snapshot: { severity: 'MILD' }, createdAt: at('13:05') }, { snapshot: { severity: 'MODERATE' }, createdAt: at('14:00') }] }, D);
  assert.deepEqual(past, ['It said “mild” until you changed it today at 1:05 pm.', 'It said “moderate” until you changed it today at 2:00 pm.']);
  assert.match(pastOf({ recordType: 'symptoms', revisions: [{ snapshot: { severity: 'MILD' }, createdAt: at('13:05') }, { snapshot: { severity: 'MILD' }, createdAt: at('14:00') }] }, D)[0], /^A detail/);
});

test('where a record came from is never overstated', () => {
  assert.equal(sourceOf({ informationClass: 'USER_REPORTED' }), 'You logged this in FEMME');
  assert.equal(sourceOf({ informationClass: 'USER_CONFIRMED', inputChannel: 'DOCUMENT' }), 'Read from your document, then confirmed by you');
  assert.equal(sourceOf({ informationClass: 'IMPORTED' }), 'From a connected app or device');
});

test('a visit takes only what she has', () => {
  assert.deepEqual(takeOf({ period: { from: '2026-10-05' }, symptoms: [{ name: 'Headache', count: 4 }, { name: 'Cramps', count: 1 }], medicines: [], reports: [], weight: [], bloodPressure: { systolic: [] }, bloodGlucose: [], questions: [{ text: 'Why?' }] }), { take: ['Headache, logged 4 times since 5 October', 'Cramps, logged once since 5 October'], ask: ['Why?'] });
  assert.deepEqual(takeOf(null), { take: [], ask: [] });
});
