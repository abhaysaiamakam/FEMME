import assert from 'node:assert/strict';
import test from 'node:test';

import { countWords, covers, forName, fromOf, dayOf, pages, partsFor, purposesFor, readPart, spanOf, switched, why } from './doctor.js';

const table = (key, ...rows) => ({ key, blocks: [{ type: 'table', rows: rows.map((cells, i) => ({ key: `k${i}`, cells })) }] }), one = (key, ...cells) => { const r = readPart(table(key, cells)).rows[0]; return [r.a, r.b]; };

test('what fits her stage comes first, and pregnancy is not offered after a loss', () => {
  assert.equal(purposesFor('TRACKING')[0].key, 'APPOINTMENT'); assert.equal(purposesFor('PREGNANT')[0].key, 'PREGNANCY'); assert.equal(purposesFor('CONCEIVING')[0].key, 'FERTILITY');
  assert.equal(purposesFor('PREGNANCY_ENDED').some((p) => p.key === 'PREGNANCY'), false); assert.equal(purposesFor('TRACKING').length, 5); assert.equal(forName('NEW'), 'A summary');
});
test('a span starts on the same day some months back, and the shorter month ends it', () => {
  assert.equal(fromOf('6', '2026-12-26'), '2026-06-26'); assert.equal(fromOf('3', '2026-05-31'), '2026-02-28'); assert.equal(fromOf('all', '2026-12-26'), null); assert.equal(fromOf('12', '2026-12-26'), '2025-12-26');
  assert.equal(spanOf('2026-06-26', '2026-12-26'), '6'); assert.equal(spanOf(null, '2026-12-26'), 'all'); assert.equal(spanOf('2026-06-20', '2026-12-26'), ''); assert.equal(covers({ from: '2026-06-26' }), 'From 26 June 2026');
});
test('records read as words, never as codes', () => {
  assert.deepEqual(one('CYCLES', '2026-11-16', '2026-11-18'), ['16 to 18 November 2026', '']); assert.deepEqual(one('CYCLES', '2026-10-30', '2026-11-02'), ['30 October to 2 November 2026', '']); assert.deepEqual(one('CYCLES', '2026-11-16', ''), ['16 November 2026', 'No end date added']);
  assert.deepEqual(one('MEDICATIONS', 'Metformin', 'active', '2025-11-19', ''), ['Metformin', 'You take this now. From 19 November 2025']);
  assert.deepEqual(one('LABS', 'TSH', '2.1 uIU/mL', '0.4 - 4.0', '2026-09-02'), ['TSH', '2.1 uIU/mL. 2 September 2026. Range on the report: 0.4 - 4.0']);
  assert.deepEqual(one('ALLERGIES', 'Penicillin · DRUG · Itchy rash'), ['Penicillin', 'Itchy rash']); assert.deepEqual(one('MEASUREMENTS', 'WEIGHT', '68.8 kg', '2026-12-21'), ['Weight', '68.8 kg. 21 December 2026']);
  assert.deepEqual(one('FAMILY_HISTORY', 'father: High blood pressure, from age 52'), ['Father', 'High blood pressure, from age 52']);
});
test('the first page and the counts of a condition', () => {
  const lines = (key, ...texts) => readPart({ key, blocks: [{ type: 'lines', lines: texts.map(([text, date], i) => ({ key: `${i}`, text, date })) }] }).rows.map((r) => [r.a, r.b]);
  assert.deepEqual(lines('FIRST_PAGE', ['medicines: Metformin', '2025-11-19'], ['allergies: Penicillin · DRUG']), [['Metformin', 'Medicine, since 19 November 2025'], ['Penicillin', 'Allergy']]);
  assert.deepEqual(lines('CONDITIONS', ['pcos · symptoms: 63']), [['PCOS', 'Symptoms recorded: 63']]);
});
test('a part says how much is in it, with what is cut counted too', () => {
  const p = readPart({ key: 'SYMPTOMS', blocks: [...table('SYMPTOMS', ['Acne', '2026-12-19', '', 'mild']).blocks, { type: 'note', code: 'TRUNCATED', params: { n: 36 } }, { type: 'chart', chart: { kind: 'BARS', title: 'symptomsPerMonth', points: [{ label: 'a', value: 1 }, { label: 'b', value: 2 }] } }] });
  assert.equal(countWords('SYMPTOMS', p), '37 entries'); assert.equal(p.chart.points.length, 2);
  const none = readPart({ key: 'LABS', blocks: [{ type: 'note', code: 'NOTHING_RECORDED' }] }); assert.equal(countWords('LABS', none), 'Nothing in this time'); assert.equal(countWords('FINDINGS', readPart({ key: 'FINDINGS', blocks: [{ type: 'note', code: 'WITHHELD_CONSENT' }] })), 'Not allowed yet');
});
test('switching a part keeps the printed order', () => {
  assert.deepEqual(switched(['FIRST_PAGE', 'LABS'], 'CYCLES'), ['FIRST_PAGE', 'CYCLES', 'LABS']); assert.deepEqual(switched(['FIRST_PAGE', 'LABS'], 'LABS'), ['FIRST_PAGE']);
  assert.equal(partsFor(['LABS'], 'TRACKING').includes('PREGNANCY'), false); assert.equal(partsFor(['LABS'], 'PREGNANT').includes('PREGNANCY'), true); assert.equal(partsFor([], 'TRACKING').includes('HER_WORDS'), false);
});
test('pages, days and failures in words', () => { assert.equal(pages({ pageCount: 1 }), '1 page'); assert.equal(dayOf('2026-09-02'), '2026-09-02'); assert.match(dayOf('2026-12-26T12:00:00.000Z'), /^2026-12-2[67]$/); assert.match(why('REPORT_TOO_LONG'), /shorter/); assert.match(why('RENDER_FAILED'), /try again/); });
