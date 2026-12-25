import assert from 'node:assert/strict';
import { test } from 'node:test';

import { amountsWith, bandsOf, controlFor, kindOf, marksOf, noticeOf, otherClock, quietWords, sorted, whenOf } from './notices.js';

const TODAY = '2026-12-25', at = (day, h, m = 0) => new Date(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`), NOW = at(TODAY, 20).getTime();
const note = (over = {}) => ({ id: 'a', type: 'checkin.due', category: 'REMINDERS', createdAt: at(TODAY, 19).toISOString(), dueAt: at(TODAY, 19).toISOString(), dismissedAt: null, deliveries: [{ channel: 'IN_APP', status: 'SENT' }], message: { title: 'T', lines: ['L'] }, ...over });

test('days are named the way people say them', () => {
  assert.equal(whenOf(at(TODAY, 19), TODAY), 'Today, 7:00 pm');
  assert.equal(whenOf(at('2026-12-24', 14), TODAY), 'Yesterday, 2:00 pm');
  assert.equal(whenOf(at('2026-12-23', 9, 5), TODAY), 'Wednesday, 9:05 am');
  assert.equal(whenOf(at('2026-12-18', 10), TODAY), '18 December, 10:00 am');
});

test('what is not due yet or was held back is not shown', () => {
  const { fresh, old } = sorted([note({ id: '1' }), note({ id: '2', dueAt: at(TODAY, 21).toISOString() }), note({ id: '3', deliveries: [{ channel: 'IN_APP', status: 'SUPPRESSED' }] }), note({ id: '4', deliveries: [{ channel: 'EMAIL', status: 'SENT' }] }), note({ id: '5', dismissedAt: at(TODAY, 19).toISOString() }), note({ id: '6', dueAt: at(TODAY, 19, 30).toISOString() })], NOW);
  assert.deepEqual([fresh.map((n) => n.id), old.map((n) => n.id)], [['6', '1'], ['5']]);
});

test('each kind leads somewhere, and an unknown one still reads well', () => {
  assert.equal(noticeOf(note(), TODAY, NOW).word, 'Answer');
  assert.equal(noticeOf(note({ dueAt: at('2026-12-23', 9).toISOString() }), TODAY, NOW).word, 'Open follow-ups');
  assert.equal(noticeOf(note({ type: 'security.new-device' }), TODAY, NOW).no, true);
  assert.equal(noticeOf(note({ type: 'reminder.medication' }), TODAY, NOW).go, 'med');
  assert.match(noticeOf(note({ type: 'reminder.medication.detail', message: { lines: ['Iron is scheduled for 25 December 2026 at 20:30 (Asia/Calcutta).'] } }), TODAY, NOW).b, /^Iron is scheduled for 25 December 2026 at 20:30\. Reminders/);
  const odd = noticeOf(note({ type: 'later.kind' }), TODAY, NOW);
  assert.deepEqual([odd.a, odd.b, odd.go], ['T', 'L', undefined]);
});

test('quiet hours across midnight are two dark parts', () => {
  assert.deepEqual(bandsOf({ enabled: true, start: '21:00', end: '08:00' }), [{ left: '0.00%', width: '33.33%' }, { left: '87.50%', width: '12.50%' }]);
  assert.equal(bandsOf({ enabled: true, start: '13:00', end: '14:00' }).length, 1);
  assert.equal(bandsOf({ enabled: true, start: '21:00', end: '00:00' }).length, 1);
  assert.equal(bandsOf({ enabled: false, start: '21:00', end: '08:00' }).length, 0);
  assert.equal(quietWords({ enabled: true, start: '21:00', end: '07:30' }), 'Quiet from 9 pm to 7:30 am');
  assert.deepEqual(marksOf([note(), note({ dueAt: at('2026-12-24', 9).toISOString() })], TODAY, NOW), ['79.17%']);
});

test('a kind is on, paused for a while, or off', () => {
  const prefs = (inApp, mail) => [{ category: 'REMINDERS', channel: 'IN_APP', enabled: inApp }, { category: 'REMINDERS', channel: 'EMAIL', enabled: mail }];
  const is = (control, p) => kindOf('REMINDERS', { categories: [{ category: 'REMINDERS', paused: false, snoozedUntil: null, ...control }] }, p, NOW);
  assert.equal(is({}, prefs(true, true)).words, 'On, also by email');
  assert.equal(is({}, prefs(false, false)).is, 'OFF');
  assert.equal(is({ paused: true }, prefs(true, false)).is, 'OFF');
  assert.equal(is({ snoozedUntil: at('2026-12-20', 8).toISOString() }, prefs(true, false)).is, 'ON');
  for (const choice of ['ON', 'DAY', 'WEEK', 'OFF']) assert.equal(is(controlFor(choice, NOW), prefs(true, false)).is, choice);
  assert.equal(is({ snoozedUntil: at('2026-12-28', 8).toISOString() }, prefs(true, false)).words, 'Quiet until 28 December');
});

test('an amount set elsewhere stays in the list, and another clock is noticed', () => {
  assert.equal(amountsWith(5).length, 4);
  assert.deepEqual(amountsWith(7).map(([n]) => n), [1, 3, 5, 7, 10]);
  assert.equal(otherClock(Intl.DateTimeFormat().resolvedOptions().timeZone, NOW), false);
  assert.equal(otherClock('Pacific/Kiritimati', NOW), true);
});
