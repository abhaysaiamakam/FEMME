import assert from 'node:assert/strict';
import test from 'node:test';

import { isPutOff, newer, putOff } from './update.js';

const good = { code: 4, name: '1.3', bytes: 8640336, sha256: 'a'.repeat(64), about: 'Speaking works' };
test('only a newer app is offered', () => {
  assert.equal(newer(3, good).name, '1.3');
  assert.equal(newer(3, good).size, '9 MB');
  assert.equal(newer(4, good), null);
  assert.equal(newer(5, good), null);
});
test('a wrong answer offers nothing', () => {
  for (const bad of [null, {}, { message: 'no' }, { ...good, code: '4' }, { ...good, sha256: 'short' }, { ...good, name: '<b>' }]) assert.equal(newer(3, bad), null);
});
test('later is a day, for that version only', () => {
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.equal(isPutOff(4, 1000), false);
  putOff(4, 1000);
  assert.equal(isPutOff(4, 2000), true);
  assert.equal(isPutOff(5, 2000), false);
  assert.equal(isPutOff(4, 1000 + 864e5), false);
});
