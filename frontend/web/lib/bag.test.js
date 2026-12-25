import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOPICS, bagOf, groupsOf, packed, planOf, saidOf, sectionOf, titleOf, wrongWith } from './bag.js';

const line = (id, kind, section, position, done = false) => ({ id, kind, section, text: id, position, done, createdAt: '2026-12-01' });
const items = [line('d', 'CHECKLIST', 'Snacks for Ravi', 9), line('c', 'CHECKLIST', 'For the baby', 3, true), line('b', 'CHECKLIST', 'Documents', 1), line('a', 'CHECKLIST', 'Documents', 0, true), line('p', 'BIRTH_PLAN', 'Pain relief', 4), line('q', 'BIRTH_PLAN', 'Music', 5)];
test('the bag is in packing order, with her own groups last', () => { assert.deepEqual(bagOf(items).map(([n, l]) => [n, l.map((x) => x.id)]), [['Documents', ['a', 'b']], ['For the baby', ['c']], ['Snacks for Ravi', ['d']]]); assert.equal(groupsOf(items).at(-1), 'Snacks for Ravi'); });
test('packed counts the bag only', () => { assert.deepEqual(packed(items), [2, 4]); assert.equal(saidOf([2, 4]), '2 left to pack'); assert.equal(saidOf([4, 4]), 'Everything is packed'); assert.equal(saidOf([0, 0]), 'Nothing on the list yet'); assert.equal(saidOf([0, 3]), 'Nothing packed yet'); });
test('the plan shows every part, hers too', () => { const plan = planOf(items); assert.equal(plan.length, TOPICS.length + 1); assert.deepEqual(plan.find((p) => p.key === 'Pain relief').lines.map((x) => x.id), ['p']); assert.equal(plan.at(-1).title, 'Music'); assert.equal(titleOf('Support'), 'Who is with me'); });
test('names and lines fit what the server takes', () => { for (const [key, , starts] of TOPICS) { assert.ok(key.length <= 60); starts.forEach((s) => assert.ok(s.length <= 300)); } });
test('a line needs words and a place', () => { assert.ok(wrongWith({ text: ' ', group: 'Other', own: '' })); assert.ok(wrongWith({ text: 'x', group: '+', own: ' ' })); assert.equal(wrongWith({ text: 'x', group: '+', own: 'Mine' }), ''); assert.equal(sectionOf({ group: '+', own: ' Mine ' }), 'Mine'); });
