import assert from 'node:assert/strict';
import test from 'node:test';
import { fromGoogle, isFromGoogle, toGoogle } from './google.js';

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const begin = (now = 0) => { const s = store(), q = new URL(toGoogle('id.apps', 'http://localhost:3000', s, now)).searchParams; return { s, q }; };
const token = (nonce) => `h.${Buffer.from(JSON.stringify({ nonce })).toString('base64url')}.s`;

test('she is sent to Google with this site’s address and asked only who she is', () => {
  const { q } = begin();
  assert.equal(q.get('redirect_uri'), 'http://localhost:3000/');
  assert.equal(q.get('response_type'), 'id_token');
  assert.equal(q.get('scope'), 'openid email');
});
test('a matching return gives the token, once', () => {
  const { s, q } = begin(), hash = `#state=${q.get('state')}&id_token=${token(q.get('nonce'))}`;
  assert.ok(isFromGoogle(hash));
  assert.deepEqual(fromGoogle(hash, s, 1000), { idToken: token(q.get('nonce')) });
  assert.deepEqual(fromGoogle(hash, s, 1000), { failed: true });
});
test('another state, another nonce, a late return or a broken token is refused', () => {
  for (const [make, at] of [[(q) => `#state=x&id_token=${token(q.get('nonce'))}`, 1], [(q) => `#state=${q.get('state')}&id_token=${token('x')}`, 1], [(q) => `#state=${q.get('state')}&id_token=${token(q.get('nonce'))}`, 11 * 60e3], [(q) => `#state=${q.get('state')}&id_token=zz`, 1]]) {
    const { s, q } = begin();
    assert.deepEqual(fromGoogle(make(q), s, at), { failed: true });
  }
});
test('closing Google’s page is a cancel, and FEMME’s own email links are not Google’s', () => {
  const { s, q } = begin();
  assert.deepEqual(fromGoogle(`#error=access_denied&state=${q.get('state')}`, s, 1), { cancelled: true });
  assert.equal(isFromGoogle('#token=abc'), false);
  assert.equal(isFromGoogle(''), false);
});
