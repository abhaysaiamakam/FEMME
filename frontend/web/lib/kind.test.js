import assert from 'node:assert/strict';
import test from 'node:test';

import { ASKING, asReader, askRating, byVoice, guideOf, isBye, needsPeople, ratingOf, readBack, skips, smallTalk, spokenReply, yesNo } from './kind.js';

const TODAY = '2026-12-26', draft = (over = {}) => ({ id: 'd', label: 'Symptom', status: 'PENDING', canConfirm: true, clinical: false, action: false, question: null, fields: [{ name: 'name', label: 'What', value: 'headache', words: 'headache' }], ...over });
const say = (answer, question, extra = {}) => spokenReply({ reply: { answer, drafts: [], ...extra }, question, today: TODAY }).text;

test('yes and no are only yes and no', () => {
  for (const w of ['Yes.', 'yeah', 'Yes, save it.', 'That’s right', 'OK please']) assert.equal(yesNo(w), 'yes', w);
  for (const w of ['No.', 'No thanks', 'don’t save it', 'cancel']) assert.equal(yesNo(w), 'no', w);
  for (const w of ['Yes but it was yesterday', 'no, it was my back', 'right side pain', 'I am okay']) assert.equal(yesNo(w), '', w);
});
test('she can end it in her own words, and a sentence with "stop" in it does not', () => { for (const w of ['Bye!', 'okay bye', 'That’s all, thank you', 'Good night']) assert.ok(isBye(w), w); for (const w of ['my periods stop early', 'I want to stop my tablets']) assert.ok(!isBye(w), w); });
test('people to call are put in front of her when she speaks of hurting herself', () => { for (const w of ['I want to die', 'I feel like hurting myself', 'I’m suicidal']) assert.ok(needsPeople(w), w); for (const w of ['my head is killing me', 'I cut my finger', 'I hurt my knee']) assert.ok(!needsPeople(w), w); });
test('small talk is answered kindly; health is never taken for small talk', () => {
  assert.match(smallTalk('Hello FEMME'), /\?$/); assert.match(smallTalk('Tell me something nice'), /kindness/); assert.match(smallTalk('are you a real person?'), /not a doctor/);
  for (const w of ['I have a headache', 'When is my next period?', 'I feel low', 'I slept well but my back hurts', 'is my thyroid result good']) assert.equal(smallTalk(w), '', w);
});
test('the feeling keeps her own word for it', () => { assert.equal(asReader('I am feeling really low today'), 'I feel really low today'); assert.equal(asReader('I’m feeling tired.'), 'I feel tired today'); assert.equal(asReader('I am sad about the test I had'), 'I am sad about the test I had'); });
test('only a plain, finished entry can be saved by voice', () => { assert.ok(byVoice(draft())); for (const x of [{ clinical: true }, { action: true }, { question: 'When?' }, { canConfirm: false }, { status: 'CONFIRMED' }]) assert.ok(!byVoice(draft(x)), JSON.stringify(x)); });
test('an entry is read back whole before she is asked', () => {
  const d = draft({ fields: [{ name: 'name', label: 'What', value: 'headache' }, { name: 'severity', label: 'How strong', value: 'MODERATE' }] }), out = spokenReply({ reply: { answer: 'This is a draft. Nothing is saved until you confirm it.', drafts: [d] }, question: 'x', today: TODAY });
  assert.match(readBack(d, TODAY), /headache.*moderate/i); assert.match(out.text, /sorry about the headache.*moderate.*Shall I save it\?$/i); assert.equal(out.ask, d);
});
test('something still missing is asked for; something clinical is left to her finger', () => {
  const answer = 'This is a draft. Nothing is saved until you confirm it.', one = spokenReply({ reply: { answer, drafts: [draft({ question: 'When did it start? Or say skip.' })] }, question: 'x', today: TODAY }), two = spokenReply({ reply: { answer, drafts: [draft({ label: 'Condition', clinical: true })] }, question: 'x', today: TODAY });
  assert.match(one.text, /When did it start\? If you’re not sure, just say skip\./); assert.equal(one.ask, null); assert.match(two.text, /save it there yourself/); assert.equal(two.ask, null);
});
test('no explanation is made up, and nothing found is said so', () => { assert.match(say('', 'What is PCOS?'), /don’t want to guess/); assert.match(say('', 'show me my knees'), /nothing about that/); });
test('urgent guidance is said first and alone', () => { const r = spokenReply({ reply: { answer: 'Get help now.\n\nOther words.', drafts: [], screen: { guidanceShown: 1 } }, question: 'x', today: TODAY }); assert.equal(r.text, 'Get help now.'); assert.ok(r.urgent); });
test('no spoken sentence of ours advises, diagnoses or plays anything down', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('./kind.js', import.meta.url), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('/**')).join('\n');
  assert.doesNotMatch(src, /nothing to worry|perfectly normal|you should|you probably|will go away|don’t worry|take a (tablet|pill)/i);
});
test('a feeling is given its number by her, never by FEMME', () => {
  const d = draft({ label: 'Check-in', fields: [{ name: 'kind', label: 'What', value: 'MOOD' }, { name: 'note', label: 'Note', value: 'I feel low' }] }), out = spokenReply({ reply: { answer: 'This is a draft. Nothing is saved until you confirm it.', drafts: [d] }, question: 'x', today: TODAY });
  assert.ok(out.rate); assert.match(out.text, /From one to five/);
  assert.deepEqual(ratingOf(d, 'Two.'), { rating: 2 }); assert.deepEqual(ratingOf(d, 'I’d say 4 out of 5'), { rating: 4 }); assert.equal(ratingOf(d, 'my back hurts'), null); assert.equal(ratingOf(d, '9'), null);
  const s = draft({ label: 'Check-in', fields: [{ name: 'kind', label: 'What', value: 'STRESS' }] }); assert.deepEqual(ratingOf(s, 'It’s high'), { stressLevel: 'HIGH' }); assert.match(askRating(s), /low, moderate or high/); assert.ok(skips('I’m not sure'));
});
test('when she is sharing, she is heard; records are for questions', () => { const r = 'FEMME AI cannot write an answer right now. These are the records that matter for your question, exactly as they were recorded.\n\n2026-12-20: Symptom: \'Headache\' (7 \'score\'; severe; on 2026-12-20; until 2026-12-20; she recorded it) [R1: entered by her]'; assert.doesNotMatch(say(r, 'My sister visited me'), /Headache/); assert.match(say(r, 'When do my headaches come?'), /Headache/); for (const q of ['Show my sleep', 'okay, what is my weight', 'did I sleep well']) assert.match(q, ASKING); });
test('she can ask to be calmed; trouble breathing is never answered with an exercise', () => { assert.equal(guideOf('Help me relax'), 'wellness-relaxation-grounding'); assert.equal(guideOf('Can you guide me through some breathing?'), 'wellness-breathing-slow'); for (const w of ['I can’t breathe', 'help me, I have trouble breathing', 'I’m short of breath']) assert.equal(guideOf(w), '', w); });
