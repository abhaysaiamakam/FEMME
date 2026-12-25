import assert from 'node:assert/strict';
import test from 'node:test';

import { daysSaid, draftRows, editorOf, leadsFor, markHeard, plain, quickFor, readAnswer, shorter, startersFor, toYou, whenSaid, gathered, nothingOf } from './talk.js';

const T = '2026-12-25';
test('a record is put in plain words, and FEMME’s own counting is left out', () => {
  assert.deepEqual(plain("2026-12-18: Symptom: 'Headache' (7 'score'; severe; on 2026-12-18; until 2026-12-18; she recorded it) [R22: entered by her]", T), { rank: 0, title: 'Headache', more: 'Severe, pain 7 out of 10', when: '2026-12-18', at: 'body' });
  assert.equal(plain("2026-12-17: Cycle: 'Menstrual cycle' (heavy; from 2026-12-17; to 2026-12-21; she recorded it) [R22: entered by her]", T).title, 'Period, 17 to 21 December');
  assert.equal(plain("Cycle: 'Menstrual cycle' (medium; from 2026-12-25; end not recorded; she recorded it)", T).title, 'Period from 25 December');
  const a1c = plain("2026-09-02: Series: 'HbA1c' (1), 2 values from 2026-03-10 to 2026-09-02: first 0.059, latest 0.056, previous 0.059, difference -0.003", T);
  assert.equal(a1c.title, 'HbA1c: 5.6%'); assert.equal(a1c.more, 'It was 5.9% on 10 March'); assert.equal(a1c.at, 'labs');
  assert.equal(plain("Series: 'Weight' (g), 9 values from 2026-04-25 to 2026-12-21: first 71600, latest 68800, previous 69500", T).title, 'Weight: 68.8 kg');
  assert.equal(plain("Family history: 'Diabetes' (mother; onsetAgeYears 47; she recorded it)", T).more, 'Your mother, from age 47');
  assert.equal(plain('Her health timeline (2026-06-28 to 2026-12-25) holds, for this kind of records: symptoms 119.', T), null);
  assert.equal(plain('Finding cycle-patterns / recurring-short-cycles (overall): result; cyclesConsidered 8; parameters band_floor_days 3', T), null);
  assert.match(plain('Finding cycle-prediction / next-period (overall): insufficient data; not enough information: data quality too low; limits: Her recorded cycles vary so much.', T).more, /^Your recorded cycles/);
});
test('her words speak to her, not about her', () => assert.equal(toYou('Her entry, she recorded it herself in her records'), 'Your entry, you recorded it yourself in your records'));

const records = ['FEMME AI cannot write an answer right now. These are the records that matter for your question, exactly as they were recorded.', "2024-07: Condition: 'Migraine' (active; from 2024-07; ongoing; she recorded it) [R21: entered by her]", "2026-12-24: Dose: 'Dose' (taken; on 2026-12-24; she recorded it) [linked to medication R19] [R25: entered by her]", "2026-12-23: Dose: 'Dose' (taken; on 2026-12-23; she recorded it) [R29: entered by her]", 'Only the first 12 of 39 records are shown.', 'Please talk to a healthcare professional about anything in your records that concerns you.', '167 records of cycle and reproductive records did not fit and were left out.', 'FEMME AI helps you read your own records. It cannot diagnose.'].join('\n\n');
test('an answer without a model is her records, the same ones joined, and what is about the answer kept apart', () => {
  const a = readAnswer(records, T);
  assert.equal(a.kind, 'records'); assert.deepEqual(a.groups[0].lines.map((l) => [l.title, l.days.length]), [['Migraine', 0], ['Dose taken', 2]]);
  assert.equal(a.about.length, 2); assert.equal(a.care.length, 1); assert.deepEqual(a.text, []);
});
test('a model’s answer keeps its words and says which records it used', () => {
  const a = readAnswer('You recorded PCOS in July 2024. [R1: entered by her]\n\nThis does not show a cause.\n\nFEMME AI helps you read your own records.', T);
  assert.equal(a.kind, 'words'); assert.deepEqual(a.text[0], { text: 'You recorded PCOS in July 2024.', marks: ['R1'] }); assert.equal(a.sources[0].from, 'entered by her'); assert.equal(a.text.length, 2);
});
test('urgent guidance is always first and apart', () => assert.deepEqual(readAnswer('Call 112 now.\n\nMore words', T, 1).urgent, ['Call 112 now.']));
test('a visit sheet keeps its headings and questions', () => {
  const a = readAnswer("This is a sheet of what you have recorded, to bring to your visit.\n\nYour medicines:\n\nMedication: 'Metformin' (active; from 2025-11-17; ongoing) [R1: entered by her]\n\nQuestions you may want to ask:\n\nIs there anything to update?", T);
  assert.equal(a.kind, 'visit'); assert.equal(a.groups[0].title, 'Your medicines'); assert.deepEqual(a.questions, ['Is there anything to update?']);
});
test('days are said together', () => { assert.equal(daysSaid(['2026-12-21', '2026-12-19'], T), '21 and 19 December'); assert.equal(daysSaid(['2026-12-21', '2026-11-19'], T), '21 December and 19 November'); assert.match(daysSaid(['2026-12-21', '2026-12-20', '2026-12-19', '2026-12-18'], T), /and 1 more$/); });
test('questions to start with fit her, and end with the visit', () => {
  assert.deepEqual(startersFor({ stage: 'TRACKING', conditions: ['PCOS', 'Migraine'] }), ['When do my headaches come?', 'Summarise my PCOS history', 'When was my last period?', 'What should I tell my gynaecologist?']);
  assert.ok(!startersFor({ stage: 'PREGNANT' }).some((q) => /last period/.test(q))); assert.equal(startersFor({}).length, 4);
  assert.deepEqual(leadsFor('When do my headaches come?')[0][0], 'insights'); assert.deepEqual(leadsFor('hello'), []);
});
const draft = { fields: [{ name: 'name', label: 'What', value: 'headache', words: 'headache' }, { name: 'severity', label: 'How strong', value: 'VERY_SEVERE', words: null }, { name: 'startedDay', label: 'Started', value: T, words: null }, { name: 'medicationId', label: 'Medicine', value: 'cabc', words: null }] };
test('a draft is read back in plain words and each part has its own way to change', () => {
  assert.deepEqual(draftRows(draft, T).map((r) => r.value), ['Headache', 'Very severe', 'Today, 25 December']);
  assert.deepEqual(draft.fields.map((f) => editorOf(f)?.type ?? null), ['text', 'pick', 'date', null]);
});
test('short answers fit the question', () => {
  assert.equal(quickFor('How strong was it? You can say mild. Or say skip.').at(-1), 'Skip'); assert.deepEqual(quickFor('Which day was this? You can say a day, such as today or yesterday.'), ['Today', 'Yesterday']); assert.deepEqual(quickFor(null), []);
});
test('keeping chats for a shorter time is known to be shorter', () => { assert.ok(shorter('DAYS_90', 'DAYS_30')); assert.ok(!shorter('DAYS_30', 'UNTIL_DELETED')); });
test('when a chat was', () => { const now = new Date(2026, 11, 25, 20); assert.equal(whenSaid(new Date(2026, 11, 25, 9, 5).toISOString(), now), 'Today, 9:05 am'); assert.equal(whenSaid(new Date(2026, 11, 24, 23).toISOString(), now), 'Yesterday'); });
test('numbers she should look at twice are picked out, and every word is kept', () => {
  const parts = markHeard('took paracetamol 500 mg on 3 March', [{ kind: 'DOSE', text: 'paracetamol 500 mg' }, { kind: 'DATE', text: '3 March' }]);
  assert.equal(parts.map((p) => p.text).join(''), 'took paracetamol 500 mg on 3 March'); assert.deepEqual(parts.filter((p) => p.look).map((p) => p.text), ['paracetamol 500 mg', '3 March']);
});

test('what did not fit is told once, as a sum', () => {
  assert.deepEqual(gathered(['An observation.', '180 records of cycle and reproductive records did not fit and were left out.', '20 records of medications did not fit and were left out.']), ['An observation.', 'It answers from the records that fit your question best. 200 others were left out.']);
  assert.deepEqual(gathered(['An observation.']), ['An observation.']);
});

test('counts of her everyday log are said in a few words', () => {
  const row = (line) => { const r = plain(line, T); return r && [r.title, r.more]; };
  assert.deepEqual(row('Days she recorded sleep, 2026-11-26 to 2026-12-25 (30 days): 25 days, 25 entries. The 30 days before (2026-10-27 to 2026-11-25): 27 days. The entries that gave a length averaged 6.9 hours, as she wrote them. This counts what she recorded. [R4: calculated by FEMME from her records]'), ['Sleep recorded on 25 days', 'In the last 30 days. About 6.9 hours a night. It was 27 days in the 30 before.']);
  assert.deepEqual(row('Physical activity she logged, 2026-11-26 to 2026-12-25 (30 days): on 10 days, 10 entries, 418 minutes in the entries that gave a length. The 30 days before (2026-10-27 to 2026-11-25): on 12 days, 12 entries.'), ['Active on 10 days', 'In the last 30 days. It was 12 days in the 30 before.']);
  assert.deepEqual(row('Sleep she logged (2026-06-28 to 2026-12-25): 100 entries. 100 entries had a length, averaging 7 hours (shortest 4.2, longest 8.6). How she rated her sleep: good 43, fair 36, poor 21. This describes what she recorded; it is not an assessment of her health.'), ['About 7 hours of sleep a night', 'Your latest 100 entries, from 4.2 to 8.6 hours. You rated them good 43, fair 36, poor 21.']);
  assert.deepEqual(row('mood check-ins she made (2026-06-28 to 2026-12-25): 35 check-ins; her ratings (1 to 5) averaged 3.6, from 1 to 5. Her own ratings, never scored or interpreted.'), ['Mood: 3.6 out of 5 on average', 'Your own answers, 35 times']);
  assert.deepEqual(row('Hospital bag checklist: 4 of 12 lines ticked. Standard items not yet ticked: Photo ID; A blanket and a hat.'), ['Hospital bag: 4 of 12 packed', 'Still to pack: photo ID, a blanket and a hat.']);
  assert.deepEqual(row('Pregnancy dating: week 30 day 2, trimester 3, estimated due date 2027-03-03 (an estimate)'), ['30 weeks and 2 days pregnant', 'Trimester 3. Due around 3 March 2027, an estimate.']);
  assert.deepEqual(row('Feeding log she kept. Today (2026-12-25): no feed recorded. Last 7 days including today: 20 feeds: 16 breastfeeds (296 minutes), 180 ml of formula. Latest feed: 2026-12-22 at 23:00. Nothing here says whether this is enough.'), ['20 feeds in the last 7 days', '16 breastfeeds (296 minutes), 180 ml of formula. The latest was on 22 December at 11 pm.']);
  assert.equal(row("Memory (preference): 'Keep answers short' (she asked FEMME AI to remember this)"), null);
});
test('a kind of record she does not have is said, not replaced by other records', () => {
  assert.equal(nothingOf('What allergies do I have?', [{ more: '', at: '' }]), 'You have not recorded any allergies.');
  assert.equal(nothingOf('What allergies do I have?', [{ more: 'Allergy', at: '' }]), '');
  assert.equal(nothingOf('How do I sleep?', []), '');
});
