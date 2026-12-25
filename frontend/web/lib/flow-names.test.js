import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// One name once meant a handler in the sign-in page and a picture count in the opening under it, and signing in crashed.
test('the sign-in page never reuses a field of the opening it is built on', () => {
  const fields = (file) => new Set([...readFileSync(new URL(`../components/${file}`, import.meta.url), 'utf8').matchAll(/this\.(\w+)\s*(?:=(?!=)|\+=)/g)].map((m) => m[1]));
  const under = fields('FemmeFlow.jsx');
  assert.ok(under.has('shown'));
  assert.deepEqual([...fields('LiveFlow.jsx')].filter((name) => under.has(name)), []);
});
