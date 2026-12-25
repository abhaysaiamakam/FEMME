import assert from 'node:assert/strict';
import test from 'node:test';
import { FRESH, allergyWords, backBody, byGravity, changeBody, formOf, grave, low, newBody, newest, pregnancyName, pregnancyWords, shared, tellOf, withReason, wrong } from './history.js';

const T = '2026-12-25', Y = (value) => ({ value, precision: 'YEAR' }), D = (value) => ({ value, precision: 'DAY' });
const al = (o) => ({ id: 'a', substance: 'Peanuts', category: 'FOOD', reaction: null, severity: null, assertion: 'REACTION_REPORTED', clinicalStatus: 'ACTIVE', onsetOn: null, revision: 1, ...o });
const fa = (o) => ({ id: 'f', relative: 'MOTHER', relativeDetail: null, conditionText: 'Diabetes', onsetAgeYears: null, ...o });
const pr = (o) => ({ id: 'p', status: 'ENDED', outcome: 'LIVE_BIRTH', outcomeDetail: null, endedOn: D('2021-03-04'), gestationWeeksAtEnd: 39, deliveryMode: 'VAGINAL', plurality: null, revision: 2, ...o });

test('allergies: the gravest first, what is over last, and never graver than she said', () => {
  const list = [al({ id: '1', severity: 'LIFE_THREATENING', clinicalStatus: 'RESOLVED' }), al({ id: '2' }), al({ id: '3', severity: 'MILD' }), al({ id: '4', severity: 'LIFE_THREATENING' })];
  assert.deepEqual(byGravity(list).map((x) => x.id), ['4', '3', '2', '1']);
  assert.deepEqual(list.map(grave), [false, false, false, true]);
  assert.equal(allergyWords(al({ reaction: 'Sneezing', assertion: 'SUSPECTED' })), 'Sneezing. You suspect it');
  assert.equal(allergyWords(al({})), 'Food');
});
test('adding sends only what she gave', () => {
  assert.deepEqual(newBody('al', { ...FRESH.al, n: ' Peanuts ', cat: 'FOOD' }), { substance: 'Peanuts', category: 'FOOD', assertion: 'REACTION_REPORTED', clinicalStatus: 'ACTIVE' });
  assert.deepEqual(newBody('op', { ...FRESH.op, t: 'TREATMENT', n: 'Iron drip', w: 'X' }), { type: 'TREATMENT', title: 'Iron drip', occurredOn: { value: null, precision: 'UNKNOWN' } });
  assert.deepEqual(newBody('bc', { ...FRESH.bc, n: 'IMPLANT', now: 'N' }), { method: 'IMPLANT', startedOn: { value: null, precision: 'UNKNOWN' }, isCurrent: false, endedOn: { value: null, precision: 'UNKNOWN' } });
  assert.deepEqual(newBody('pr', { ...FRESH.pr, out: 'UNDISCLOSED', wk: '9', mode: 'CAESAREAN', many: '2', own: 'x' }), { status: 'ENDED', outcome: 'UNDISCLOSED' });
});
test('changing sends only what changed, keeps an exact date, and Undo puts it back', () => {
  const x = pr({});
  assert.deepEqual(changeBody('pr', x, formOf('pr', x)), {});
  const body = changeBody('pr', x, { ...formOf('pr', x), out: 'MISCARRIAGE' });
  assert.deepEqual(body, { outcome: 'MISCARRIAGE', deliveryMode: null });
  assert.deepEqual(withReason('pr', x, body), { ...body, expectedRevision: 2, revisionReason: 'USER_CORRECTION' });
  const moved = changeBody('pr', x, { ...formOf('pr', x), y: '2020' });
  assert.deepEqual([moved, backBody(x, moved)], [{ endedOn: Y('2020') }, { endedOn: D('2021-03-04') }]);
  assert.deepEqual(changeBody('al', al({}), { ...formOf('al', al({})), sus: 'Y', sev: 'MILD' }), { severity: 'MILD' });
  assert.deepEqual(changeBody('fp', { menarcheAgeYears: null, menarcheOn: Y('2008') }, { age: '13' }), { menarcheAgeYears: 13, menarcheOn: null });
  assert.deepEqual(changeBody('fp', null, { age: '13' }), { menarcheAgeYears: 13 });
  const stay = { type: 'HOSPITAL_ADMISSION', title: 'A', occurredOn: Y('2011'), endedOn: Y('2011'), facilityName: null };
  assert.deepEqual(changeBody('op', stay, { ...formOf('op', stay), t: 'PROCEDURE' }), { type: 'PROCEDURE', endedOn: null });
});
test('a mixed or molar ending recorded elsewhere survives an unrelated change', () => {
  const x = pr({ outcome: 'MIXED', plurality: 2, deliveryMode: null });
  assert.deepEqual(changeBody('pr', x, { ...formOf('pr', x), wk: '38' }), { gestationWeeksAtEnd: 38 });
});
test('what is wrong is said in words', () => {
  assert.match(wrong('al', { ...FRESH.al, n: 'peanuts', cat: 'FOOD' }, [al({})], null, T), /already here/);
  assert.equal(wrong('al', formOf('al', al({})), [al({})], al({}), T), '');
  assert.match(wrong('op', { ...FRESH.op, n: 'A', y: '2027' }, [], null, T), /still to come/);
  assert.match(wrong('fa', { ...FRESH.fa, r: 'OTHER', n: 'Diabetes' }, [], null, T), /who they are/);
  assert.match(wrong('fa', { ...FRESH.fa, r: 'MOTHER', own: 'DIABETES' }, [fa({})], null, T), /already here/);
  assert.equal(wrong('fa', { ...FRESH.fa, r: 'SISTER', d: 'Older', n: 'Diabetes' }, [fa({ relative: 'SISTER', relativeDetail: 'Younger' })], null, T), '');
  assert.match(wrong('pr', FRESH.pr, [], null, T), /rather not/);
  assert.match(wrong('bc', { ...FRESH.bc, n: 'IMPLANT', now: 'N', y: '2020', ey: '2018' }, [], null, T), /ends before/);
  assert.match(wrong('fp', { age: '5' }, [], null, T), /between 8 and 25/);
  assert.equal(wrong('fp', { age: '' }, [], { menarcheAgeYears: 13 }, T), '');
});
test('the same illness across the family is one line, however it was written', () => {
  const g = shared([fa({ id: '1', conditionText: 'PCOS', relative: 'SISTER' }), fa({ id: '3', relative: 'AUNT', conditionText: 'diabetes ' }), fa({ id: '2', onsetAgeYears: 45 })]);
  assert.deepEqual(g.map((x) => [x.name, x.words]), [['Diabetes', 'Aunt. Mother, from 45'], ['PCOS', 'Sister']]);
});
test('words', () => {
  assert.equal(pregnancyName(pr({ plurality: 2 })), 'Twins were born');
  assert.equal(pregnancyName(pr({ outcome: 'UNDISCLOSED' })), 'A pregnancy');
  assert.equal(pregnancyWords(pr({})), 'At 39 weeks. Vaginal birth');
  assert.deepEqual(tellOf('pr', pr({})), ['March 2021. At 39 weeks. Vaginal birth.']);
  assert.deepEqual(tellOf('fa', fa({ relative: 'AUNT', relativeDetail: 'Mother’s side', onsetAgeYears: 51 })), ['Your aunt (Mother’s side), from the age of 51.']);
  assert.deepEqual([low('Copper coil'), low('PCOS'), low('Crohn’s')], ['copper coil', 'PCOS', 'Crohn’s']);
  assert.deepEqual(newest('bc', [{ id: 1, startedOn: Y('2022') }, { id: 2, isCurrent: true, startedOn: Y('2015') }, { id: 3, startedOn: Y('2024') }]).map((x) => x.id), [2, 3, 1]);
});
