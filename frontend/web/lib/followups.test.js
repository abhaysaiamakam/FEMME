import assert from 'node:assert/strict';
import { test } from 'node:test';

import { aboutOf, amountOf, answeredToday, choicesFor, everyOf, laterChoices, nextOf, plain, quietReasons, stepsOf, supportOf, waitingOf, weekOf, whyOf } from './followups.js';

const at = (text) => new Date(`2026-12-25T${text}:00`), iso = (text) => at(text).toISOString();
const occ = (id, scheduleId, time, more) => ({ id, scheduleId, kind: 'WELLBEING', scheduledFor: iso(time), canRespond: true, deferUntil: null, laterLeft: 2, ...more });

test('what waits for her: the newest of each check-in, not old ones, and not ones put off to later', () => {
  const now = +at('20:00');
  const history = [occ('a', 's1', '19:00'), occ('b', 's1', '07:00'), occ('c', 's2', '10:00', { canRespond: false }), occ('d', 's3', '18:00', { deferUntil: iso('21:00') }), occ('e', 's4', '17:00', { deferUntil: iso('19:30') }), { ...occ('f', 's5', '08:00'), scheduledFor: new Date(+at('08:00') - 3 * 864e5).toISOString() }];
  const { ready, later } = waitingOf(history, now);
  assert.deepEqual(ready.map((o) => o.id), ['a', 'e']);
  assert.deepEqual(later.map((o) => o.id), ['d']);
});

test('a feeling already given today is found, and yesterday’s is not', () => {
  const done = { ...occ('a', 's1', '19:00'), wellbeingCheckInId: 'w1', answeredAt: iso('19:05') };
  assert.equal(answeredToday([done], '2026-12-25').id, 'a');
  assert.equal(answeredToday([done], '2026-12-26'), null);
});

test('times are said in words', () => {
  assert.equal(everyOf({ daysOfWeek: [], timeOfDay: '19:00' }), 'Every day, 7:00 pm');
  assert.equal(everyOf({ daysOfWeek: [7], timeOfDay: '00:05' }), 'Sundays, 12:05 am');
  assert.equal(everyOf({ daysOfWeek: [1, 5], timeOfDay: '12:30' }), 'Mon, Fri, 12:30 pm');
  const s = { kind: 'TRACKING', trackingKind: 'SLEEP', enabled: true, upcoming: [{ scheduledFor: new Date(+at('08:00') + 864e5).toISOString() }] };
  assert.equal(nextOf([s, { ...s, enabled: false, upcoming: [{ scheduledFor: iso('21:00') }] }], [], +at('20:00'), '2026-12-25'), 'Next: My sleep, tomorrow at 8:00 am.');
  assert.equal(nextOf([], [], 0, '2026-12-25'), '');
});

test('putting off: tomorrow morning is counted to nine and never more than a day', () => {
  assert.deepEqual(laterChoices(+at('20:00')).map((c) => c.hours), [1, 3, 13]);
  assert.equal(laterChoices(+at('06:00')).at(-1).hours, 24);
});

test('choices follow her stage and her own conditions', () => {
  const conditions = [{ id: 'c1', name: 'PCOS', status: 'ACTIVE' }, { id: 'c2', name: 'Old', status: 'RESOLVED' }];
  assert.deepEqual(choicesFor({ stage: 'CYCLE', conditions }).map((c) => c.name), ['How I feel', 'My cycle', 'My symptoms', 'My PCOS', 'My sleep', 'My water']);
  for (const stage of ['PREGNANT', 'POSTPARTUM', 'MENOPAUSE']) assert.ok(!choicesFor({ stage, conditions: [] }).some((c) => c.kind === 'CYCLE'));
  assert.equal(aboutOf({ kind: 'CONDITION', conditionId: 'gone' }, conditions).name, 'My condition');
});

test('seven days of moods: the last one each day, and empty days stay empty', () => {
  const week = weekOf([{ kind: 'MOOD', rating: 2, occurredAt: iso('09:00') }, { kind: 'MOOD', rating: 4, occurredAt: iso('19:00') }, { kind: 'STRESS', stressLevel: 'HIGH', occurredAt: iso('20:00') }, { kind: 'MOOD', rating: 1, occurredAt: null, occurredOn: { value: '2026-12-20' }, createdAt: iso('08:00') }], '2026-12-25');
  assert.deepEqual(week.map((d) => d.mood), [null, 0, null, null, null, null, 3]);
  assert.deepEqual(week.map((d) => d.name), ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Today']);
});

test('how much FEMME points out is read from the server’s own presets', () => {
  const presets = [{ key: 'OFF', master: 'OFF', kinds: [], notify: [], digest: 'WEEKLY' }, { key: 'QUIET', master: 'ON', kinds: ['A', 'B'], notify: [], digest: 'WEEKLY' }];
  assert.equal(amountOf({ master: 'ON', kinds: ['B', 'A'], notify: [], digest: 'WEEKLY', presets }), 'QUIET');
  assert.equal(amountOf({ master: 'ON', kinds: ['A'], notify: [], digest: 'WEEKLY', presets }), 'MIXED');
  assert.equal(amountOf({ master: 'OFF', kinds: ['A', 'B'], notify: [], digest: 'WEEKLY', presets }), 'OFF');
});

test('the server’s words keep their meaning', () => {
  assert.equal(plain('Your appointment is on 2027-01-03.'), 'Your appointment is on 3 January.');
  assert.equal(whyOf({ why: 'Why you see this: the entry still has no end after 9 days.' }), 'The entry still has no end after 9 days.');
  assert.deepEqual(supportOf('SYMPTOM', { name: 'Lower back ache', severity: 'MILD', startedOn: { value: '2026-12-15', precision: 'DAY' } }), { name: 'Lower back ache, mild', text: 'Since 15 December' });
  assert.equal(supportOf('SYMPTOM', { name: 'Headache', startedOn: { value: '2026-12', precision: 'MONTH' } }).text, '');
  assert.equal(stepsOf({ kind: 'SOMETHING_NEW' }).length, 1);
  assert.deepEqual(quietReasons({ reasons: [{ code: 'A', sentence: 'x', times: 9, lastDay: '2026-12-20' }, { code: 'B', sentence: 'y', times: 1, lastDay: '2026-12-24' }] }).map((r) => r.text), ['On 24 December', '9 times, last on 20 December']);
  assert.deepEqual(quietReasons(null), []);
});
