import assert from 'node:assert/strict';
import { test } from 'node:test';

import { aboutBody, aboutForm, aboutOf, dayWords, nextReminder, noticeBody, noticeForm, noticedWords, packOf, reminderWords, sinceWords, waiting, withOwn, LEADS, byNeed, doneWords, doseBody, firstPart, formOf, goneWords, lastWords, linesOf, partOf, planOf, planProblem, planSteps, planWords, sumWords, tapPart } from './meds.js';
import { doseLines } from './log.js';

let n = 0;
const T = '2026-12-25', at = (day, t) => new Date(`${day}T${t}:00`).toISOString(), NOW = new Date(`${T}T14:20:00`); // a Friday
const plan = (frequencyType, timesOfDay, more) => ({ id: `s${n += 1}`, frequencyType, timesOfDay, daysOfWeek: [], intervalDays: null, startsAt: at('2026-12-01', '00:00'), endsAt: null, isActive: true, ...more });
const med = (name, schedules, doses = [], more) => ({ id: `m${n += 1}`, name, strength: null, formCode: null, status: 'ACTIVE', endedOn: null, schedules, doses, ...more });
const dose = (status, scheduledFor, takenAt, more) => ({ id: `d${n += 1}`, status, scheduledFor, takenAt, recordedAt: takenAt ?? scheduledFor, revision: 1, ...more });
const show = (l) => l.map((x) => [x.med.name, x.at.toTimeString().slice(0, 5), x.st, x.part]);

test('the day is cut into four parts', () => assert.deepEqual(['03:59', '04:00', '11:59', '12:00', '16:59', '17:00', '21:00'].map(partOf), [3, 0, 0, 1, 1, 2, 3]));

test('a day shows what is due in order, with what she marked', () => {
  const c = med('Calcium', [plan('DAILY', ['09:00', '21:00'])], [dose('TAKEN', at(T, '09:00'), at(T, '09:10')), dose('SKIPPED', at('2026-12-24', '21:00'), null)]), d = med('Vitamin D', [plan('SELECTED_DAYS', ['09:00'], { daysOfWeek: [7] })]);
  const today = linesOf([c, d], T, NOW);
  assert.deepEqual(show(today), [['Calcium', '09:00', 'T', 0], ['Calcium', '21:00', '', 3]]);
  assert.deepEqual([sumWords(today), firstPart(today), doneWords(today[0]), today[1].later, today[1].wait], ['1 of 2 marked', 3, 'Taken at 9:10 am', true, false]);
  assert.deepEqual(show(linesOf([c, d], '2026-12-20', NOW)).length, 3);
  assert.deepEqual(show(linesOf([c], '2026-12-24', NOW)).map((x) => x[2]), ['', 'S']);
  assert.deepEqual(linesOf([c], '2026-11-30', NOW), []);
});

test('a missed note from FEMME is only an open dose', () => assert.deepEqual(linesOf([med('A', [plan('DAILY', ['09:00'])], [dose('MISSED', at(T, '09:00'), null)])], T, NOW).map((l) => [l.st, !!l.dose]), [['', true]]));

test('one taken early fills the first open time, and a later one waits for it', () => {
  const m = med('A', [plan('DAILY', ['09:00', '21:00', '22:00'])]);
  assert.deepEqual(linesOf([m], T, NOW).map((l) => l.wait), [false, true, true]);
  m.doses = [dose('SKIPPED', at(T, '09:00'), null), dose('TAKEN', null, at(T, '14:20'))];
  assert.deepEqual(linesOf([m], T, NOW).map((l) => [l.st, l.wait]), [['S', false], ['T', false], ['', false]]);
});

test('nothing she marked is hidden when the times changed, or when it was taken as needed', () => {
  const m = med('A', [plan('DAILY', ['10:00'])], [dose('TAKEN', at(T, '08:00'), at(T, '08:00'))]), p = med('P', [plan('AS_NEEDED', [])], [dose('TAKEN', null, at(T, '13:00'))]);
  const l = linesOf([m, p], T, NOW);
  assert.deepEqual(show(l), [['A', '08:00', 'T', 0], ['A', '10:00', '', 0], ['P', '13:00', 'T', 1]]);
  assert.deepEqual([sumWords(l), doneWords(l[0]), doneWords(l[2])], ['0 of 1 marked', 'Taken', 'Taken at 1:00 pm']);
  assert.equal(sumWords(linesOf([p], T, NOW)), 'Only what you took when needed');
  assert.equal(lastWords(p, T), 'Last taken today, 1:00 pm');
});

test('a dose is sent with a time she could have taken it, and never one to come', () => {
  const [a, b] = linesOf([med('A', [plan('DAILY', ['06:30', '14:00'])])], T, NOW), [, late] = linesOf([med('A', [plan('DAILY', ['06:30', '21:00'])])], T, NOW);
  assert.equal(doseBody(a, 'T', NOW).takenAt, at(T, '06:30'));
  assert.equal(doseBody(b, 'T', NOW).takenAt, NOW.toISOString());
  assert.deepEqual(doseBody(late, 'T', NOW), { status: 'TAKEN', takenAt: NOW.toISOString() });
  assert.deepEqual(Object.keys(doseBody(a, 'S', NOW)), ['status', 'scheduleId', 'scheduledFor']);
});

test('her plan in words', () => {
  const w = (...a) => planWords(med('A', [plan(...a)]), NOW);
  assert.equal(w('DAILY', ['09:00', '21:00']), 'Every day, 9:00 am and 9:00 pm');
  assert.equal(w('SELECTED_DAYS', ['09:00'], { daysOfWeek: [5, 1] }), 'Mondays and Fridays, 9:00 am');
  assert.equal(w('EVERY_N_DAYS', ['09:00'], { intervalDays: 3 }), 'Every 3 days, 9:00 am');
  assert.equal(w('DAILY', ['09:00'], { startsAt: at('2026-12-26', '00:00') }), 'Every day, 9:00 am, from tomorrow');
  assert.equal(w('AS_NEEDED', []), 'When you need it');
  assert.equal(planWords(med('A', []), NOW), 'No times set');
  assert.equal(byNeed(med('A', [plan('DAILY', ['09:00'], { endsAt: at('2026-12-20', '09:00') })]), NOW), true);
});

test('a stopped medicine leaves the days after it empty', () => {
  const m = med('A', [plan('DAILY', ['09:00'])], [], { status: 'DISCONTINUED', endedOn: { value: '2026-12-10', precision: 'DAY' } });
  assert.deepEqual([linesOf([m], '2026-12-09', NOW).length, linesOf([m], '2026-12-10', NOW).length, linesOf([m], T, NOW).length], [1, 0, 0]);
  assert.equal(goneWords(m, T), 'Stopped on 10 Dec');
  assert.equal(goneWords({ ...m, endedOn: null, status: 'PAUSED' }, T), 'Paused');
});

test('the form: tapping a part puts it in or takes it out, and gaps are named', () => {
  assert.deepEqual(tapPart(['08:00', '10:00', '21:30'], 0), ['21:30']);
  assert.deepEqual(tapPart(['21:30'], 1), ['14:00', '21:30']);
  assert.match(planProblem({ how: 'DAILY', days: [], times: [] }), /part of the day/);
  assert.match(planProblem({ how: 'DAILY', days: [], times: [''] }), /Set each time/);
  assert.match(planProblem({ how: 'SELECTED_DAYS', days: [], times: ['08:00'] }), /one day/);
  assert.equal(planProblem({ how: 'AS_NEEDED', days: [], times: [] }), '');
});

test('changing times keeps the days behind her', () => {
  const m = med('A', [plan('DAILY', ['09:00'])]), f = formOf(m, NOW), id = m.schedules[0].id;
  assert.equal(planSteps(m, f, NOW, 'Z'), null);
  const s = planSteps(m, { ...f, times: ['10:00'] }, NOW, 'Z');
  assert.deepEqual([s.edit, s.day, s.body.startsAt, s.end], [null, T, at(T, '00:00'), [{ id, endsAt: new Date(+new Date(at(T, '00:00')) - 1000).toISOString() }]]);
  m.doses = [dose('TAKEN', at(T, '09:00'), at(T, '09:00'))];
  assert.equal(planSteps(m, { ...f, times: ['10:00'] }, NOW, 'Z').day, '2026-12-26');
  const fresh = med('B', [plan('DAILY', ['09:00'], { startsAt: at(T, '00:00') })]);
  assert.equal(planSteps(fresh, { ...formOf(fresh, NOW), times: ['10:00'] }, NOW, 'Z').edit, fresh.schedules[0].id);
  assert.equal(planSteps(null, { how: 'DAILY', days: [], every: 2, times: ['08:00', '08:00'] }, NOW, 'Z').body.timesOfDay.length, 1);
});

test('a new time for "every 3 days" keeps the same days', () => {
  const m = med('A', [plan('EVERY_N_DAYS', ['09:00'], { intervalDays: 3, startsAt: at('2026-12-24', '00:00') })]);
  assert.equal(planSteps(m, { ...formOf(m, NOW), times: ['10:00'] }, NOW, 'Z').day, '2026-12-27');
});

test('after the change both the old and the new plan read well, here and in Quick log', () => {
  const m = med('A', [plan('DAILY', ['09:00'], { endsAt: at('2026-12-24', '23:59') }), plan('AS_NEEDED', [], { startsAt: at(T, '00:00') })]);
  assert.deepEqual([planOf(m, NOW).frequencyType, linesOf([m], '2026-12-24', NOW).length, linesOf([m], T, NOW).length], ['AS_NEEDED', 1, 0]);
  assert.equal(doseLines(m, T, NOW)[0].off, undefined);
});

test('four weeks as a pack, Monday to Sunday, with what she marked counted', () => {
  const m = med('A', [plan('DAILY', ['09:00', '21:00'], { startsAt: at('2026-12-22', '00:00') })], [dose('TAKEN', at('2026-12-23', '09:00'), at('2026-12-23', '09:00')), dose('SKIPPED', at('2026-12-24', '09:00'), null)]), p = packOf(m, 0, T, NOW);
  assert.deepEqual([p.days.length, p.days[0].day, p.days[27].day, p.from, p.to, p.first], [28, '2026-11-30', '2026-12-27', '2026-11-30', T, true]);
  assert.equal(p.sum, 'Taken 1, skipped 1, not marked 5');
  assert.equal(dayWords(p.days[23]), 'Wednesday 23 December: 9:00 am taken, 9:00 pm not marked');
  assert.deepEqual([p.days[26].ahead, p.days[26].lines.length], [true, 2]);
  assert.equal(packOf(m, 1, T, NOW).to, '2026-11-29');
  const n = packOf(med('P', [plan('AS_NEEDED', [])], [dose('TAKEN', null, at('2026-12-20', '10:00'))]), 0, T, NOW);
  assert.deepEqual([n.sum, n.timed], ['Taken once', false]);
  assert.equal(packOf(med('N', []), 0, T, NOW).sum, 'Nothing marked yet');
});

test('no dose is shown from before the day she says she started', () => {
  const m = med('A', [plan('DAILY', ['09:00'])], [], { startedOn: { value: '2026-12-20', precision: 'DAY' } });
  assert.deepEqual([linesOf([m], '2026-12-19', NOW).length, linesOf([m], '2026-12-20', NOW).length], [0, 1]);
});

test('the next reminder: ahead of now, and not for a dose already marked', () => {
  const m = med('A', [plan('DAILY', ['09:00', '14:30'])]), set = { enabled: true, leadMinutes: 0, paused: false }, off = { pausedAll: false };
  assert.equal(+nextReminder(m, 0, NOW), +new Date(at(T, '14:30')));
  assert.equal(reminderWords({ ...set, leadMinutes: 30 }, off, m, NOW), 'Next: tomorrow, 8:30 am');
  m.doses = [dose('TAKEN', at(T, '09:00'), at(T, '09:00')), dose('TAKEN', null, at(T, '14:00'))];
  assert.equal(reminderWords(set, off, m, NOW), 'Next: tomorrow, 9:00 am');
  assert.deepEqual([reminderWords({ ...set, enabled: false }, off, m, NOW), reminderWords(set, { pausedAll: true }, m, NOW), reminderWords({ ...set, paused: true }, off, m, NOW)], ['Off', 'Every reminder is paused', 'Paused for this medicine']);
  assert.deepEqual(withOwn(LEADS, 15, (v) => `${v} min before`).map((x) => x[0]), [0, 10, 15, 30, 60]);
});

test('a reminder waits only while it was sent, is recent and has no answer', () => {
  const m = med('A', [plan('DAILY', ['09:00', '14:00'])]), r = (t, status = 'SENT') => ({ id: t, status, scheduledFor: at(T, t) });
  assert.equal(waiting([r('09:00'), r('14:00')], m, NOW).id, '14:00');
  assert.equal(waiting([r('14:00', 'PLANNED')], m, NOW), null);
  assert.equal(waiting([{ id: 'x', status: 'SENT', scheduledFor: at('2026-12-24', '14:00') }], m, NOW), null);
  m.doses = [dose('SKIPPED', at(T, '14:00'), null)];
  assert.equal(waiting([r('14:00')], m, NOW), null);
  m.doses = [dose('MISSED', at(T, '14:00'), null)];
  assert.equal(waiting([r('14:00')], m, NOW).id, '14:00');
});

test('what she noticed, in and out', () => {
  const r = { name: 'Tingling', severity: 'MILD', description: 'At night', startedOn: { value: '2026-12-24', precision: 'DAY' } }, f = noticeForm(r, T);
  assert.deepEqual([f.feel, f.other, f.when], ['Something else', 'Tingling', 'yesterday']);
  assert.equal(noticedWords(r, T), 'Mild, from yesterday. At night');
  assert.equal(noticedWords({ ...r, severity: null, description: null }, T), 'From yesterday');
  assert.deepEqual(noticeBody(f, T).body, r);
  assert.match(noticeBody(noticeForm(null, T), T).error, /Choose what/);
  assert.match(noticeBody({ ...f, other: ' ' }, T).error, /Write what/);
  assert.match(noticeBody({ ...f, when: 'other', date: '' }, T).error, /day it started/);
  assert.match(noticeBody({ ...f, when: 'other', date: '2027-01-01' }, T).error, /not come yet/);
  assert.equal('startedOn' in noticeBody(noticeForm({ ...r, startedOn: { value: '2026-11', precision: 'MONTH' } }, T), T).body, false);
});

test('details: only what changed is sent, and a date keeps how exact it was', () => {
  const m = { reasonText: 'Low iron', instructions: null, prescribedBy: 'Dr Rao', startedOn: { value: '2026-11', precision: 'MONTH' } };
  assert.equal(sinceWords(m.startedOn, T), 'November 2026');
  assert.deepEqual(aboutOf(m, T).map((x) => x[0]), ['What it is for', 'Who gave it', 'Taking it since']);
  assert.deepEqual(aboutBody(m, aboutForm(m)), {});
  assert.deepEqual(aboutBody(m, { ...aboutForm(m), prescribedBy: ' ', since: '2026-11-03' }), { prescribedBy: null, startedOn: { value: '2026-11-03', precision: 'DAY' } });
});
