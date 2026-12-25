import assert from 'node:assert/strict';
import test from 'node:test';

import { ageOn, changesOf, countries, countryName, formOf, goalName, goalsLeft, initial, known, lifeDiff, lifeForm, lifeWords, stageName, viaWeeks, wrongWith } from './profile.js';

test('her age turns on her birthday', () => { assert.equal(ageOn('1998-04-18', '2026-12-26'), 28); assert.equal(ageOn('1998-12-26', '2026-12-26'), 28); assert.equal(ageOn('1998-12-27', '2026-12-26'), 27); assert.equal(ageOn(null, '2026-12-26'), null); assert.equal(ageOn('1802-01-01', '2026-12-26'), null); });
test('countries have names, each once', () => { const all = countries(); assert.equal(countryName('IN'), 'India'); assert.equal(new Set(all.map(([c]) => c)).size, all.length); assert.ok(all.length > 180); });
test('only what she changed is sent', () => {
  const was = { displayName: 'Asha', dateOfBirth: '1998-04-18', countryCode: 'IN' }, f = formOf(was);
  assert.deepEqual(changesOf(f, was), {}); assert.deepEqual(changesOf({ ...f, displayName: ' Asha M ' }, was), { displayName: 'Asha M' }); assert.deepEqual(changesOf({ displayName: 'New', dateOfBirth: '', countryCode: '' }, null), { displayName: 'New' });
  assert.equal(wrongWith(f, was, '2026-12-26'), ''); assert.match(wrongWith({ ...f, displayName: ' ' }, was, '2026-12-26'), /name/); assert.match(wrongWith({ ...f, dateOfBirth: '2027-01-01' }, was, '2026-12-26'), /future/); assert.match(wrongWith({ ...f, dateOfBirth: '' }, was, '2026-12-26'), /not taken out/); assert.equal(wrongWith({ ...f, dateOfBirth: '' }, null, '2026-12-26'), '');
});
test('goals she already has are not offered again, but a reached one is', () => {
  const list = [{ goalKey: 'STAY_ACTIVE', status: 'ACTIVE' }, { goalKey: 'NOTICE_SLEEP', status: 'ACHIEVED' }, { goalKey: 'OTHER', customText: 'Walk to work', status: 'ACTIVE' }], left = goalsLeft(list).map(([k]) => k);
  assert.equal(left.includes('STAY_ACTIVE'), false); assert.equal(left.includes('NOTICE_SLEEP'), true); assert.equal(goalName(list[2]), 'Walk to work'); assert.equal(goalName(list[0]), 'Stay active');
});
test('everyday life in words, and an answer can be taken back', () => {
  const item = { activityLevel: 'LIGHT', smokingStatus: 'NEVER' };
  assert.deepEqual(lifeWords(item), [['Moving', 'A little'], ['Smoking', 'Never']]); assert.deepEqual(lifeWords(null), []);
  assert.deepEqual(lifeDiff({ ...lifeForm(item), smokingStatus: '', dietPattern: 'VEGAN' }, item), { dietPattern: 'VEGAN', smokingStatus: null });
});
test('what FEMME knows says what she said, and where to change it', () => {
  const got = known([{ section: 'ALLERGIES', state: 'ASSERTED', assertionKind: 'NONE_KNOWN' }, { section: 'CONTRACEPTION', state: 'ASSERTED', assertionKind: 'PREFER_NOT_TO_SAY' }, { section: 'LIFESTYLE', state: 'NOT_PROVIDED' }, { section: 'NEW_ONE', state: 'ENTRIES' }]);
  assert.deepEqual(got.map((g) => [g.said, g.done]), [['None, you said', true], ['You’d rather not say', true], ['Not told yet', false]]); assert.equal(got[2].to, 'life');
});
test('stages, and how a pregnancy ends', () => { assert.equal(stageName('UNSET'), 'Not chosen yet'); assert.equal(viaWeeks('PREGNANT', 'POSTPARTUM'), true); assert.equal(viaWeeks('PREGNANT', 'TRACKING'), false); assert.equal(initial(' asha'), 'A'); assert.equal(initial(''), ''); });
