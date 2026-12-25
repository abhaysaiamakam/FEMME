import test from 'node:test';
import assert from 'node:assert/strict';

import { siteFrom } from './server.js';

test('an address is always encrypted, and only its front door is kept', () => {
  assert.equal(siteFrom(' femme.someone.workers.dev '), 'https://femme.someone.workers.dev');
  assert.equal(siteFrom('http://a-b.trycloudflare.com/x?y=1#z'), 'https://a-b.trycloudflare.com');
  assert.equal(siteFrom('https://femme.example.com:8443/'), 'https://femme.example.com:8443');
});
test('what is no web address is refused', () => { for (const t of ['', 'femme', '127.0.0.1', 'ftp://a.com', 'https://me:pw@a.com', 'a b.com', 'javascript:alert(1)']) assert.equal(siteFrom(t), '', t); });
test('her own address is used until she goes back to the packed one', async () => {
  const kept = new Map(); Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) } });
  const { keepSite, server, site } = await import('./server.js');
  assert.equal(site(), ''); assert.equal(server(), 'http://127.0.0.1:4000');
  keepSite('https://a.com'); assert.equal(server(), 'https://a.com/api'); keepSite(''); assert.equal(kept.size, 0);
});
