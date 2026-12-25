import assert from 'node:assert/strict';
import test from 'node:test';
import { NAME, brief } from './areas.js';
import { LENS, changesOf, cycleLead, cyclesOf, daysIn, dosesOf, howWas, labValue, labWords, labsOf, lastOf, leadOf, mayMiss, paperOf, paragraphs, placesIn, rangeOf, runs, sameBody, scaleOf, sinceOf, tagOf } from './pcos.js';

const T = '2026-12-25', D = (value) => ({ value, precision: 'DAY' });
const sym = (id, day, where, o) => ({ id, termCode: 'ACNE', name: 'Acne', startedOn: D(day), bodyLocation: where, severity: 'MODERATE', description: null, duplicateOfId: null, verification: 'UNVERIFIED', ...o });
const cyc = (id, periodStart, periodEnd, next, o) => ({ id, periodStart, periodEnd, duplicateOfId: null, verification: 'UNVERIFIED', computed: { intervalToNextDays: next, intervalSetAside: false }, ...o });
const HERS = [cyc('a', '2026-08-02', '2026-08-07', 36), cyc('b', '2026-09-07', '2026-09-11', 58), cyc('c', '2026-11-04', null, 32), cyc('d', '2026-12-06', '2026-12-10', null)];

test('places: every place, alone or in a list, is read back from the words the body map writes', () => {
  const keys = Object.keys(NAME);
  for (const k of keys) assert.deepEqual(placesIn(brief([NAME[k]])), { keys: [k], all: true }, NAME[k]);
  for (const [i, k] of keys.entries()) { const three = [k, keys[(i + 7) % keys.length], keys[(i + 19) % keys.length]]; assert.deepEqual(placesIn(brief(three.map((x) => NAME[x]))), { keys: three, all: true }, three.join()); }
  const four = placesIn(brief(['Chin', 'Left jaw', 'Right jaw', 'Nose']));
  assert.deepEqual(four, { keys: ['hChin', 'hJawL'], all: false });
  assert.deepEqual([placesIn('on my knees').keys, placesIn(null).all], [[], false]);
});
test('days are counted once, a wider area fills only what the words leave out, and set-aside entries never count', () => {
  const list = [sym('1', '2026-12-01', 'Chin and left jaw'), sym('2', '2026-12-01', 'Chin'), sym('3', '2026-12-05', 'Chin, left jaw and 2 more'), sym('4', '2026-12-06', 'Chin', { duplicateOfId: '3' }), sym('5', '2026-12-07', 'Chin', { termCode: 'HAIR_LOSS' }), sym('6', '2026-01-01', 'Chin'), sym('7', '2026-12-08', null)];
  const got = changesOf(list, new Map([['3', ['CHIN', 'UPPER_BACK']], ['1', ['FACE', 'CHIN']]]), 'ACNE', '2026-08-02', T);
  assert.equal(got.days.size, 3);
  assert.deepEqual(got.rows.map((r) => [r.name, r.n]), [['Chin', 2], ['Left jaw', 2], ['Upper back', 1]]);
  assert.equal(got.count.hChin, 2);
  assert.ok(got.glow.hChin > got.glow.kUp);
  assert.deepEqual(leadOf(LENS[0], got, '2026-08-02', T), ['Spots on 3 days since August', 'Most often: chin and left jaw.']);
  assert.equal(leadOf(LENS[1], changesOf([], new Map(), 'HAIR_GROWTH', '2025-12-02', T), '2025-12-02', T)[0], 'No extra hair logged since December 2025');
});
test('cycles: lengths, today, and what is set aside', () => {
  const got = cyclesOf([HERS[3], ...HERS.slice(0, 3)], T, 'TRACKING');
  assert.deepEqual(got.map((c) => tagOf(c, 'TRACKING')), ['Day 20 today', '32 days', '58 days', '36 days']);
  assert.deepEqual(got.map((c) => c.bleed), [5, null, 5, 6]);
  assert.equal(cycleLead(got, 'TRACKING')[0], 'Your cycles took 32 to 58 days');
  assert.deepEqual(got.map((c) => mayMiss(c, got)), [false, false, true, false]);
  assert.deepEqual(daysIn(got[1], new Set(['2026-11-04', '2026-12-05', '2026-12-06'])), [1, 32]);
  assert.deepEqual(scaleOf(got), { max: 60, marks: [1, 20, 40, 60] });
  assert.equal(sinceOf(got, T), '2026-08-02');
  assert.equal(sinceOf([], T), '2026-09-25');
});
test('a pregnancy pauses the open cycle, and a gap the history sets aside has no length', () => {
  const got = cyclesOf([HERS[0], cyc('b', '2026-09-07', null, null), HERS[2]].map((c, i) => (i === 1 ? { ...c, computed: { intervalToNextDays: 58, intervalSetAside: true } } : c)), T, 'PREGNANT');
  assert.deepEqual(got.map((c) => tagOf(c, 'PREGNANT')), ['Last before pregnancy', 'Not counted', '36 days']);
  assert.equal(cycleLead(got, 'PREGNANT')[1], 'They stay here for later.');
  assert.deepEqual(got.map((c) => c.drawn), [14, 14, 36]);
  assert.deepEqual(cycleLead([], 'TRACKING')[0], 'Your cycles');
  assert.deepEqual(cyclesOf([cyc('x', '2027-01-02', null, null), cyc('y', '2026-12-01', null, null, { verification: 'REJECTED' })], T, 'TRACKING'), []);
});
test('the scale fits a very long cycle, and runs of days are said plainly', () => {
  assert.deepEqual(scaleOf([{ drawn: 131 }]), { max: 150, marks: [1, 50, 100, 150] });
  assert.equal(runs([8, 9, 12, 44, 45, 46]), '8 and 9, 12, 44 to 46');
});
test('the same again copies her last entry, and is not offered twice in a day', () => {
  const list = [sym('1', '2026-12-20', 'Chin', { description: 'Felt like: under the skin' }), sym('2', '2026-12-22', null), sym('3', '2026-11-01', 'Nose')], got = lastOf(list, 'ACNE', T);
  assert.deepEqual([got.today, got.last.id], [false, '1']);
  assert.equal(howWas(got.last), 'Some. Under the skin.');
  assert.deepEqual(sameBody(got.last), { name: 'Acne', termCode: 'ACNE', bodyLocation: 'Chin', severity: 'MODERATE', description: 'Felt like: under the skin' });
  assert.equal(lastOf([sym('9', T, null)], 'ACNE', T).today, true);
});
test('results: only her confirmed list, newest first, with the range as printed', () => {
  const r = (id, testCode, day, o) => ({ id, testCode, testName: testCode, testDisplay: null, value: '5.60000', textValue: null, unit: '%', referenceRange: 'below 5.7', collectedOn: D(day), duplicateOfId: null, ...o });
  const got = labsOf([r('1', 'HBA1C', '2026-05-01'), r('2', 'HBA1C', '2026-11-12'), r('3', 'HAEMOGLOBIN', '2026-11-12'), r('4', 'TSH', '2026-11-12', { referenceRange: null })]);
  assert.deepEqual(got.map((g) => [g.code, g.list.map((x) => x.id)]), [['TSH', ['4']], ['HBA1C', ['2', '1']]]);
  assert.equal(labValue(got[1].list[0]), '5.6 %');
  assert.equal(labWords(got[1].list[0], T), '12 November. Report’s range: below 5.7');
  assert.equal(labWords(got[0].list[0], T), '12 November. No range on the report');
});
test('doses, reading and the summary', () => {
  assert.equal(dosesOf({ result: { months: [{ month: '2026-12', doses: { taken: 45, skipped: 2, missed: 0 } }] } }, T), 'In December: taken 45 times, skipped 2.');
  assert.equal(dosesOf(null, T), '');
  const text = 'One. Speak to your doctor about periods that stop. This is general wellbeing information. This is demonstration content.';
  assert.equal(paragraphs(text).length, 4);
  assert.equal(paragraphs(text).join(' '), text);
  assert.deepEqual(['3', '6', 'all'].map((s) => rangeOf(s, '2026-05-31')), ['?from=2026-02-28', '?from=2025-11-30', '']);
  const got = paperOf({ sections: [{ section: 'periods', total: 4, undated: 0, items: [{ type: 'CYCLE_PERIOD_ENDED', title: 'x', date: D(T) }, { type: 'CYCLE_RECORD', title: 'Menstrual period started', summary: null, date: D('2026-12-06') }] }, { section: 'measurements', total: 1, undated: 0, items: [{ type: 'MEASUREMENT', title: 'WEIGHT', summary: '64.2000 kg', date: D('2026-12-20') }] }, { section: 'symptoms', total: 1, undated: 0, items: [{ type: 'SYMPTOM', title: 'Acne', summary: 'MODERATE · Chin', date: D('2026-12-16') }] }, { section: 'food', total: 0, undated: 0, items: [] }] });
  assert.deepEqual(got.map((p) => [p.name, p.count, p.lines]), [['Periods', '1 period', [['6 December 2026', 'Menstrual period started']]], ['Weight, blood pressure and glucose', '1 reading', [['20 December 2026', 'Weight. 64.2 kg']]], ['Skin, hair and how you felt', '1 entry', [['16 December 2026', 'Acne. Moderate. Chin']]], ['Food', 'None', []]]);
  assert.equal(got[0].cut, 2);
  const none = { sections: [{ section: 'conditions', total: 0, undated: 0, items: [] }] };
  assert.deepEqual(paperOf(none, [{ id: 'c', status: 'ACTIVE', diagnosedOn: { value: '2021', precision: 'YEAR' }, resolvedOn: null }])[0].lines, [['PCOS', 'Has it now. Told in 2021.']]);
  assert.equal(paperOf(none)[0].count, 'None');
});
test('the summary counts what is written every day, and keeps a printed range as it is', () => {
  const dose = (what, n) => Array.from({ length: n }, () => ({ type: 'MEDICATION_DOSE', title: `Dose ${what}: Metformin`, summary: null, date: D(T) })), sec = (section, items) => ({ section, total: items.length, undated: 0, items });
  const night = (q) => ({ type: 'SLEEP', title: 'Sleep', summary: `430 min · ${q}`, date: D(T) }), meds = [{ name: 'Metformin', strength: '500 mg', derivedFrequency: { text: 'Every day at 09:00, 21:00' } }];
  const got = paperOf({ sections: [sec('medications', [...dose('taken', 93), ...dose('skipped', 2), ...dose('missed', 4)]), sec('sleep', [night('GOOD'), night('GOOD'), night('POOR')]), sec('check-ins', [{ type: 'CHECK_IN', title: 'Stress', summary: 'LOW', date: D(T) }]), sec('laboratory', [{ type: 'LABORATORY_RESULT', title: 'HbA1c', summary: '5.60000 · % · Reference: 4.0 - 5.6', date: D('2026-09-02') }])] }, [], meds);
  assert.deepEqual(got.map((p) => [p.count, p.lines]), [
    ['1 medicine', [['Metformin', '500 mg. Every day, 9:00 am and 9:00 pm. Taken 93 times, skipped 2, missed 4']]],
    ['3 nights', [['Good', '2 nights'], ['Poor', '1 night']]],
    ['1 check-in', [['Stress, low', '1 check-in']]],
    ['1 result', [['2 September 2026', 'HbA1c. 5.6 %. Reference: 4.0 - 5.6']]],
  ]);
  assert.equal(paperOf({ sections: [sec('medications', [])] })[0].count, 'None');
});
