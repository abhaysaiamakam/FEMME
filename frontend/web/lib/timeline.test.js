import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS, askOf, filterWords, rowsOf, shelvesOf, symptomsOf, whenWords, wordsOf } from './timeline.js';

let n = 0;
const x = (type, title, summary, value, more = {}) => { n += 1; return { id: `${type}:${n}`, type, title, summary, date: value ? { value } : { value: null }, datePrecision: !value ? 'UNKNOWN' : value.length > 10 ? 'DATETIME' : value.length === 10 ? 'DAY' : value.length === 7 ? 'MONTH' : 'YEAR', dateBasis: 'OCCURRED_AT', provenance: { sourceId: `r${n}` }, ...more }; };

test('no stored code ever reaches the page', () => {
  const list = [['CONDITION', 'Condition record: PCOS', 'ACTIVE'], ['HEALTH_EVENT', 'Appendix removed', 'PROCEDURE'], ['ALLERGY', 'Allergy record: Penicillin', 'REACTION_REPORTED · MODERATE · ACTIVE'], ['MEDICATION', 'Medication: Metformin', '500 mg · 500 · ACTIVE'], ['MEDICATION_SCHEDULE', 'Planned medication schedule start: Paracetamol', 'AS_NEEDED · Active schedule'], ['MEASUREMENT', 'WEIGHT', '68.8000 kg'], ['LABORATORY_RESULT', 'HbA1c', '5.60000 · % · Reference: 4.0 - 5.6'], ['CYCLE_RECORD', 'Menstrual cycle record', 'VERY_HEAVY'], ['SLEEP', 'Sleep', '430 min · GOOD'], ['CHECK_IN', 'Stress', 'MODERATE'], ['MEDICAL_DOCUMENT', 'Medical document uploaded', 'LAB_REPORT · AWAITING_REVIEW'], ['CYCLE_PREDICTION', 'Predicted NEXT_PERIOD', null], ['SYMPTOM', 'Pelvic pain', 'MODERATE · pain 5/10 · Lower tummy, middle'], ['APPOINTMENT', 'Appointment planned', 'Gynaecologist, about PCOS'], ['MILESTONE', 'Stage changed to tracking my cycle', null], ['MILESTONE', 'First period', 'at age 13'], ['HYDRATION', 'Water', '250 mL'], ['FOOD', 'Poha', 'BREAKFAST']].map((a) => wordsOf(x(...a, '2026-01-01')));
  for (const w of list) assert.doesNotMatch(`${w.name} ${w.detail}`.replace(/PCOS|FEMME/g, ''), /[A-Z]{3,}|undefined|null|_/);
  assert.deepEqual(list.map((w) => `${w.name} | ${w.detail}`).slice(0, 8), ['PCOS | Diagnosed', 'Appendix removed | Operation or procedure', 'Penicillin allergy | Moderate', 'Started Metformin | 500 mg', 'Paracetamol: plan starts | Only when needed', 'Weight | 68.8 kg', 'HbA1c | 5.6 %', `Period started | ${list[7].detail}`]);
  assert.equal(list[8].name, '7 h 10 min of sleep'); assert.equal(list[12].detail, 'Moderate, pain 5 of 10, lower tummy, middle'); assert.equal(list[11].guess, true);
  assert.equal(wordsOf(x('SOMETHING_NEW', 'A new kind', 'ODD_CODE · 3', '2026-01-01')).detail, 'Odd code, 3');
});
test('small things of one day are one line, and big ones come first', () => {
  const water = (i) => x('HYDRATION', 'Water', '250 mL', '2026-12-01', { id: `w${i}` }), rows = rowsOf([water(1), water(2), water(3), x('MEDICATION_DOSE', 'Dose taken: Metformin', null, '2026-12-01'), x('MEDICATION_DOSE', 'Dose taken: Metformin', null, '2026-12-01'), x('MEDICATION_DOSE', 'Dose missed: Metformin', null, '2026-12-01'), x('MEASUREMENT', 'BLOOD_PRESSURE_SYSTOLIC', '116.0000 mmHg', '2026-12-01'), x('MEASUREMENT', 'BLOOD_PRESSURE_DIASTOLIC', '76.0000 mmHg', '2026-12-01'), x('CONDITION', 'Condition record: Migraine', 'ACTIVE', '2026-12-01')]);
  assert.deepEqual(rows.map((r) => `${r.name} | ${r.detail}`), ['Migraine | Diagnosed', '3 glasses of water | 750 ml in all', 'Metformin | Taken, 2 times', 'Metformin | Missed', 'Blood pressure | 116 over 76']);
  assert.equal(rows.reduce((a, r) => a + r.items.length, 0), 9);
});
test('a report of many results is one line, and a result printed later the same day is not said twice', () => {
  const a = x('LABORATORY_RESULT', 'TSH', '2.1', '2026-09-02'), rows = rowsOf([a, x('LABORATORY_RESULT', 'HbA1c', '5.6', '2026-09-02'), x('LABORATORY_RESULT', 'HDL', '46', '2026-09-02'), x('LABORATORY_RESULT', 'LDL', '90', '2026-09-02'), { ...a, id: 'again', type: 'LABORATORY_RESULT_REPORTED' }]);
  assert.equal(rows.length, 1); assert.equal(rows[0].name, '4 test results'); assert.equal(rows[0].detail, 'TSH, HbA1c and 2 more');
});
test('a headache that came and went on one day is one line; one that ended on a later day says so there', () => {
  const a = x('SYMPTOM', 'Headache', 'pain 7/10', '2026-12-17'), rows = rowsOf([{ ...a, id: 'end', type: 'SYMPTOM_ENDED', title: 'Symptom ended: Headache' }, a]);
  assert.deepEqual(rows.map((r) => `${r.name} | ${r.detail}`), ['Headache | Pain 7 of 10']); assert.equal(rowsOf([{ ...a, type: 'SYMPTOM_ENDED', title: 'Symptom ended: Headache' }])[0].name, 'Headache ended');
});
test('days are under their months, dates only half known say so, and what is still to come is apart', () => {
  const s = shelvesOf([x('APPOINTMENT', 'Appointment planned', 'Visit', '2027-01-04'), x('SYMPTOM', 'Acne', 'MILD', '2026-12-25'), x('SYMPTOM', 'Acne', 'MILD', '2026-12-02'), x('CONDITION', 'Condition record: Migraine', '', '2024-03'), x('HEALTH_EVENT', 'Appendix removed', 'PROCEDURE', '2015')], '2026-12-25');
  assert.deepEqual(s.map((m) => [m.title, m.year, m.days.length]), [['Still to come', '', 1], ['December', '2026', 2], ['March', '2024', 1], ['2015', '', 1]]);
  assert.equal(s[1].days[0].week, 'Friday'); assert.equal(s[2].days[0].loose, 'Some time this month'); assert.equal(s[3].days[0].loose, 'Some time this year');
});
test('while older ones wait, the last day is held back so that it is never shown half full', () => {
  const list = [x('SYMPTOM', 'Acne', '', '2026-12-25'), x('SYMPTOM', 'Acne', '', '2026-12-24')];
  assert.equal(shelvesOf(list, '2026-12-25', true)[0].days.length, 1); assert.equal(shelvesOf(list, '2026-12-25')[0].days.length, 2); assert.equal(shelvesOf(list.slice(0, 1), '2026-12-25', true)[0].days.length, 1); assert.deepEqual(shelvesOf([], '2026-12-25'), []);
});
test('what is asked of the server: a view, or everything about one condition or symptom', () => {
  assert.ok(VIEWS.every(([, , q]) => (q.types?.split(',').length ?? 0) <= 32)); assert.match(askOf('big'), /types=CONDITION/); assert.doesNotMatch(askOf('all'), /types|domains/);
  const q = new URLSearchParams(askOf('big', { condition: { id: 'c1', name: 'PCOS' }, from: '2026-01-01', to: '2026-01-31' }, 'abc')); assert.equal(q.get('conditionId'), 'c1'); assert.equal(q.get('types'), null); assert.equal(q.get('cursor'), 'abc'); assert.ok(new Date(q.get('to')) - new Date(q.get('from')) > 30.9 * 864e5);
  assert.equal(filterWords({ condition: { name: 'PCOS' }, from: '2026-01-01' }), 'PCOS, since 1 January 2026'); assert.equal(filterWords({}), '');
});
test('dates in words, and the symptoms she logs most', () => {
  assert.equal(whenWords('2026-12-24', '2026-12-25'), 'Yesterday'); assert.equal(whenWords('2015', '2026-12-25'), 'Some time in 2015'); assert.match(whenWords('2025-03-10', '2026-12-25'), /10 March 2025$/);
  assert.deepEqual(symptomsOf([{ termCode: 'A', name: 'Acne' }, { termCode: 'H', name: 'Headache' }, { termCode: 'H', name: 'Headache' }, { name: 'own words' }]).map((s) => s.code), ['H', 'A']);
});
