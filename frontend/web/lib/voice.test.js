import assert from 'node:assert/strict';
import test from 'node:test';

const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
const { aloudWanted, choices, keepAloud, keepVoice, sentences, voiceFor, voiceNow } = await import('./voice.js');
const V = (id, lang, name = id) => ({ id, lang, name });

test('she is answered aloud until she turns it off', () => { assert.equal(aloudWanted(), true); keepAloud(false); assert.equal(aloudWanted(), false); keepAloud(true); assert.equal(aloudWanted(), true); });
test('soft at first; her own voice stays within what sounds human', () => {
  assert.equal(voiceNow().style, 'soft');
  assert.deepEqual(keepVoice({ style: 'own', rate: 9, pitch: 0 }), { style: 'own', id: '', rate: 1.3, pitch: .7 });
  kept.set('femme-voice', '{broken'); assert.equal(voiceNow().style, 'soft');
});
test('India first, no joke voices, phones’ voices named by country', () => {
  const list = choices([V('a', 'en-US', 'Samantha'), V('b', 'en-US', 'Zarvox'), V('en-in-x-ene-local', 'en-IN'), V('c', 'hi-IN', 'Lekha')]);
  assert.deepEqual(list.map((v) => v.label), ['India 1', 'Samantha, United States']);
});
test('another language is read by a voice of that language, or not at all', () => {
  const all = [V('a', 'en-US'), V('h', 'hi-IN')];
  assert.equal(voiceFor(all, 'hi', 'a').id, 'h');
  assert.equal(voiceFor(all, 'en', 'a').id, 'a');
  assert.equal(voiceFor(all, 'te', 'a'), null);
});
test('a number keeps its point', () => assert.deepEqual(sentences('TSH was 2.3 in May. It was 3.4 in June.  . Is it right?'), ['TSH was 2.3 in May.', 'It was 3.4 in June.', 'Is it right?']));
