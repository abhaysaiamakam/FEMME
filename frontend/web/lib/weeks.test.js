import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NAME } from './areas.js';
import { KINDS, bellyAt, careWith, datingBody, datingWrong, endBody, endWrong, glowOf, inWeek, kindAt, kindName, placeOf, rangeFor, stageAfter, weekOn, zeroOf } from './weeks.js';

const due = '2027-03-05';
test('a day is placed in its week of pregnancy', () => {
  assert.equal(zeroOf(due), '2026-05-29'); assert.equal(weekOn('2026-05-29', due), 0); assert.equal(weekOn('2026-06-04', due), 0); assert.equal(weekOn('2026-06-05', due), 1); assert.equal(weekOn(due, due), 40);
  assert.equal(placeOf('2026-05-01', due), 'Before this pregnancy'); assert.equal(placeOf('2026-12-18', due), 'Week 29');
});
test('her own week can always be reached, however early or late', () => { assert.deepEqual(rangeFor(3), [3, 40]); assert.deepEqual(rangeFor(30), [5, 40]); assert.deepEqual(rangeFor(42), [5, 42]); assert.equal(bellyAt(5), 0); assert.equal(bellyAt(40), 1); });
test('every place that can light up is a real area of the body', () => { for (const [, , places] of KINDS) for (const p of places) assert.ok(NAME[p], p); });
test('notes light the body only once they were made, and strongest in their own week', () => {
  const notes = [{ day: '2026-12-18', category: 'BACK_AND_HIPS' }, { day: '2026-10-30', category: 'BELLY' }, { day: '2026-12-18', category: 'ENERGY' }];
  assert.deepEqual(glowOf(notes, due, 10), {}); assert.equal(glowOf(notes, due, 22).tNav, 0.95); assert.equal(glowOf(notes, due, 22).kLow, undefined);
  const late = glowOf(notes, due, 29); assert.equal(late.kLow, 0.95); assert.equal(late.tNav, 0.42); assert.equal(inWeek(notes, due, 29).length, 2);
});
test('a tap on the body starts the right kind of note', () => { assert.equal(kindAt('tummy'), 'BELLY'); assert.equal(kindAt('legL'), 'SWELLING'); assert.equal(kindAt('x'), ''); assert.equal(kindName('SKIN'), 'Skin'); });
test('sudden swelling is always answered with a call, from the weeks the reviewed text names it', () => { assert.match(careWith('SWELLING', 28), /Call your care team now/); assert.equal(careWith('SWELLING', 8), ''); assert.equal(careWith('BELLY', 28), ''); });
test('the date her weeks are counted from', () => {
  const today = '2026-12-26';
  assert.match(datingWrong({}, today), /Choose/); assert.match(datingWrong({ basis: 'LAST_PERIOD', date: '2027-01-01' }, today), /still to come/); assert.equal(datingWrong({ basis: 'CLINICIAN_DUE_DATE', date: due }, today), '');
  assert.match(datingWrong({ basis: 'ULTRASOUND', date: '2026-08-20', weeks: '', days: '' }, today), /weeks/); assert.match(datingWrong({ basis: 'ULTRASOUND', date: '2026-08-20', weeks: '12', days: '7' }, today), /0 to 6/);
  assert.deepEqual(datingBody({ basis: 'ULTRASOUND', date: '2026-08-20', weeks: '12', days: '3' }), { basis: 'ULTRASOUND', basisDate: '2026-08-20', ageDays: 87 }); assert.deepEqual(datingBody({ basis: 'IVF_TRANSFER', date: '2026-06-20', embryo: '5' }), { basis: 'IVF_TRANSFER', basisDate: '2026-06-20', ageDays: 5 });
  assert.deepEqual(datingBody({ basis: 'LAST_PERIOD', date: '2026-05-29', weeks: '9' }), { basis: 'LAST_PERIOD', basisDate: '2026-05-29' });
});
test('a pregnancy that has ended', () => {
  assert.equal(stageAfter('LIVE_BIRTH'), 'POSTPARTUM'); for (const o of ['MISCARRIAGE', 'STILLBIRTH', 'UNDISCLOSED']) assert.equal(stageAfter(o), 'PREGNANCY_ENDED');
  assert.deepEqual(endBody({ out: 'UNDISCLOSED', own: '', date: '' }, 2), { status: 'ENDED', outcome: 'UNDISCLOSED', expectedRevision: 2 });
  assert.deepEqual(endBody({ out: 'OTHER', own: ' mine ', date: '2026-12-20' }, 1), { status: 'ENDED', outcome: 'OTHER', outcomeDetail: 'mine', endedOn: { value: '2026-12-20', precision: 'DAY' }, expectedRevision: 1 });
  assert.match(endWrong({ out: '', own: '', date: '' }, '2026-12-26'), /Choose/); assert.match(endWrong({ out: 'OTHER', own: ' ', date: '' }, '2026-12-26'), /own words/); assert.equal(endWrong({ out: 'LIVE_BIRTH', own: '', date: '' }, '2026-12-26'), '');
});
