import assert from 'node:assert/strict';
import test from 'node:test';
import { changesOf, daysOffered, doubtsOf, docWhen, endOf, fileName, fileProblem, formOf, formProblem, kindOf, labelFor, markOf, offerWords, pastOf, rangeWords, readingOf, shelvesOf, sizeWords, standing, tagName, toCheck, typeName, unclearWords, valueWords } from './documents.js';

const T = '2026-12-25', local = (v) => v.slice(0, 10), D = (value, precision = 'DAY') => ({ value, precision });
const doc = (id, o) => ({ id, type: 'LAB_REPORT', status: 'CONFIRMED', documentOn: D('2026-10-27'), uploadedAt: '2026-12-25T10:00:00.000Z', ...o });
const row = { testName: 'TSH', value: '2.6', unit: 'uIU/mL', referenceRange: '0.4 - 4.0', reportedFlag: null };
const obs = (reviewStatus, o) => ({ id: 'o', original: row, reviewed: { testName: null }, reviewStatus, ...o });

test('a file: only what FEMME can keep, by its type or by its name when the phone gives none', () => {
  assert.equal(kindOf({ type: '', name: 'Scan.JPEG' }), 'image/jpeg');
  assert.equal(kindOf({ type: 'image/heic', name: 'a.jpg' }), '');
  assert.match(fileProblem({ type: 'text/plain', name: 'a.txt', size: 5 }), /PDF/);
  assert.match(fileProblem({ type: 'application/pdf', name: 'a.pdf', size: 0 }), /empty/);
  assert.match(fileProblem({ type: 'application/pdf', name: 'a.pdf', size: 26.5 * 1048576 }), /26\.5 MB.*25 MB/);
  assert.equal(fileProblem({ type: 'application/pdf', name: 'a.pdf', size: 25 * 1048576 }), '');
  assert.deepEqual([500, 1639, 2 * 1048576].map(sizeWords), ['500 bytes', '2 KB', '2 MB']);
});
test('a name in another script is put together again, and a plain one is left alone', () => {
  const broken = (s) => String.fromCharCode(...new TextEncoder().encode(s));
  for (const name of ['रिपोर्ट.png', 'నివేదిక.pdf', 'résumé.pdf']) { assert.equal(fileName({ originalFilename: broken(name) }), name); assert.equal(fileName({ originalFilename: name }), name); }
  assert.equal(fileName({ originalFilename: 'report 1.pdf' }), 'report 1.pdf');
});
test('the list: by the year on the paper, else the day it was added, newest first', () => {
  const found = shelvesOf([doc('a', { documentOn: D('2025', 'YEAR') }), doc('b'), doc('c', { documentOn: null }), doc('d', { documentOn: D('2026-11', 'MONTH') })], local);
  assert.deepEqual(found.map((s) => [s.year, s.list.map((d) => d.id)]), [['2026', ['c', 'd', 'b']], ['2025', ['a']]]);
  assert.equal(docWhen(doc('d', { documentOn: D('2026-11', 'MONTH') }), T, local), 'November 2026');
  assert.equal(docWhen(doc('c', { documentOn: { value: null, precision: 'UNKNOWN' } }), T, local), 'Added today');
});
test('where it stands: nothing to check is never shown as waiting', () => {
  const s = (status, read) => standing(doc('x', { status }), read).key;
  assert.deepEqual(['UPLOADED', 'PROCESSING', 'FAILED', 'CONFIRMED'].map((k) => s(k)), ['kept', 'reading', 'failed', 'done']);
  assert.equal(s('AWAITING_REVIEW', { observations: [] }), 'none');
  assert.equal(s('AWAITING_REVIEW', null), 'check');
  assert.equal(standing(doc('x', { status: 'AWAITING_REVIEW' }), { observations: [obs('PENDING_REVIEW'), obs('REJECTED')] }).text, '1 to check');
  assert.equal(toCheck(undefined).length, 0);
});
test('what happened: values checked on one day are one line, and an unknown event is left out', () => {
  const e = (kind, day = '2026-12-25') => ({ kind, occurredAt: `${day}T10:00:00Z` });
  assert.deepEqual(pastOf([e('UPLOADED', '2026-12-24'), e('VALUE_CONFIRMED'), e('VALUE_CORRECTED'), e('VALUE_CONFIRMED'), e('SOMETHING_NEW'), e('REVIEW_FINISHED')], T, local).map((l) => l[1]), ['You added it', 'You checked 3 values: 2 right, 1 fixed', 'Everything was checked']);
});
test('the printed line is cut around the value itself, never inside another number or the name', () => {
  assert.deepEqual(markOf('TSH  2.6  uIU/mL  0.4 - 4.0', row), ['TSH  ', '2.6', '  uIU/mL  0.4 - 4.0']);
  assert.deepEqual(markOf('Vitamin B12  12  pg/mL', { testName: 'Vitamin B12', value: '12' }), ['Vitamin B12  ', '12', '  pg/mL']);
  assert.deepEqual(markOf('T4 14.2 4.2 ng', { testName: 'T4', value: '4.2' }), ['T4 14.2 ', '4.2', ' ng']);
  assert.deepEqual(markOf('CRP 5.1 5', { testName: 'CRP', value: '5' }), ['CRP 5.1 ', '5', '']);
  assert.deepEqual(markOf('CRP: 5.', { testName: 'CRP', value: '5' }), ['CRP: ', '5', '.']);
  assert.deepEqual(markOf('Nothing here', row), ['Nothing here', '', '']);
});
test('words: the range and the mark are the paper’s, and doubt is never a score', () => {
  assert.equal(rangeWords(row), 'The range printed beside it: 0.4 to 4.0');
  assert.equal(rangeWords({ referenceRange: 'Non-reactive' }), 'The range printed beside it: Non-reactive');
  assert.equal(rangeWords({}), 'No range was printed beside it');
  assert.equal(valueWords({ value: 'Positive', unit: null }), 'Positive');
  assert.equal(doubtsOf({ confidence: { level: 'HIGH', reasons: ['Unit is written like a unit'] }, notes: [] }), '');
  assert.equal(doubtsOf({ confidence: { level: 'LOW', reasons: ['Scanned page; the scan was hard to read here', 'No unit printed'] }, notes: ['The scan was hard to read here; check this row against the document.'] }), 'Look at this one twice: the picture was hard to read here and no unit was printed.');
  assert.equal(doubtsOf({ confidence: { level: 'LOW', reasons: ['New reason'] }, notes: [] }), 'Look at this one twice.');
  assert.equal(doubtsOf({ confidence: null, notes: [] }), '');
});
test('fixing: only what changed is sent, and an emptied unit is taken away', () => {
  const f = formOf(row);
  assert.deepEqual(changesOf(row, f), {});
  assert.deepEqual(changesOf(row, { ...f, value: ' 2.9 ', unit: '' }), { value: '2.9', unit: null });
  assert.match(formProblem({ ...f, value: ' ' }), /value/);
  assert.equal(readingOf(obs('USER_CORRECTED', { reviewed: { ...row, value: '2.9' } })).value, '2.9');
  assert.equal(readingOf(obs('REJECTED')).value, '2.6');
});
test('dates: as printed; an unclear one gives both ways, and the same day is offered once', () => {
  const found = daysOffered([{ kind: 'COLLECTED', printed: '03/04/2026', date: null, readings: ['2026-04-03', '2026-03-04'] }, { kind: 'REPORTED', printed: '4 Apr 2026', date: '2026-04-04', readings: [] }], { documentOn: D('2026-04-03') });
  assert.deepEqual(found.map((r) => r.day), ['2026-04-03', '2026-03-04', '2026-04-04']);
  assert.equal(unclearWords(found), 'The paper says “03/04/2026”, which can be read two ways.');
  assert.equal(unclearWords([found[2]]), '');
  assert.equal(offerWords(found[2]), 'Report printed: “4 Apr 2026”');
  assert.deepEqual(daysOffered(undefined, { documentOn: D('2026', 'YEAR') }), []);
  assert.equal(offerWords(daysOffered([], { documentOn: D('2026-04-03') })[0]), 'The date you gave this document');
});
test('the same words are the same label', () => {
  const tags = [{ kind: 'CONDITION', name: 'PCOS' }, { kind: 'PROVIDER', label: 'Dr. S. Iyer' }];
  assert.deepEqual(labelFor(tags, ' dr.  s. iyer '), { kind: 'PROVIDER', label: 'Dr. S. Iyer' });
  assert.deepEqual(labelFor(tags, 'City clinic'), { kind: 'CUSTOM', label: 'City clinic' });
});
test('the end is counted, and names never fall back to a code', () => {
  assert.deepEqual(endOf([obs('USER_CONFIRMED'), obs('USER_CORRECTED'), obs('REJECTED'), obs('PENDING_REVIEW')]), { kept: 2, right: 1, fixed: 1, out: 1, left: 1 });
  assert.equal(typeName('NEW_KIND'), 'Document');
  assert.deepEqual([{ kind: 'LIFE_STAGE', lifeStage: 'PREGNANCY' }, { kind: 'CONDITION', name: 'PCOS' }, { kind: 'CUSTOM', label: 'Dr. Rao' }].map(tagName), ['Pregnancy', 'PCOS', 'Dr. Rao']);
});
