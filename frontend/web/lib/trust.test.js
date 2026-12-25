import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DAYS, copyWords, leavingOf, phraseFits, shownCopies, size } from './mydata.js';
import { AFTER, GROUPS, PERMITS, pastOf, readCentre, saidWords } from './privacy.js';
import { qr, qrPath } from './qr.js';
import { deviceName, digits, eventOf, grouped, proven, provedUntil, spareFile, spareLooksRight } from './security.js';

const permit = (key, authorised, state = authorised ? 'GRANTED' : 'NOT_GRANTED', history = []) => ({ key, policy: { id: `p-${key}` }, decision: { authorised, state }, history });

test('every permission shown has words for on and for off', () => { for (const k of GROUPS.flatMap(([, l]) => l)) { assert.ok(PERMITS[k], k); assert.ok(AFTER[k], k); } });
test('permissions: grouped, counted, and one that waits for another says so', () => {
  const got = readCentre({ purposes: [permit('CYCLE_PREDICTION', true), permit('CROSS_CONDITION_INTELLIGENCE', false), permit('LIFESTYLE_INSIGHTS', true), permit('DOCUMENT_REVIEW', false, 'RECONSENT_REQUIRED'), permit('RESEARCH', false), permit('ANALYTICS', true), { ...permit('AI_VOICE_INPUT', false), policy: null }] });
  assert.deepEqual(got.groups.map((g) => g.items.length), [3, 1]); assert.equal(got.on, 2);
  assert.equal(got.all.find((x) => x.key === 'LIFESTYLE_INSIGHTS').waits, 'Look for links in my health'); assert.equal(got.all.find((x) => x.key === 'DOCUMENT_REVIEW').again, true);
  assert.deepEqual(got.extra.map((x) => x.key), ['ANALYTICS']); assert.deepEqual(readCentre(null).all, []);
});
test('her past answers, newest first, both the yes and the taking back', () => {
  const past = pastOf({ purposes: [permit('CYCLE_PREDICTION', false, 'WITHDRAWN', [{ id: 'a', grantedAt: '2026-12-01T10:00:00Z', withdrawnAt: '2026-12-03T10:00:00Z' }]), permit('DOCUMENT_REVIEW', true, 'GRANTED', [{ id: 'b', grantedAt: '2026-12-02T10:00:00Z', withdrawnAt: null }]), permit('CLINICAL_CARE', true, 'GRANTED', [{ id: 'c', grantedAt: '2026-12-09T10:00:00Z' }])] });
  assert.deepEqual(past.map((x) => [x.name, x.yes]), [['Estimate my next period', false], ['Read values from my reports', true], ['Estimate my next period', true]]); assert.equal(saidWords(past[0]), 'You took it back, 3 December 2026');
});

test('devices in words, never guessed', () => {
  assert.equal(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'), 'Chrome on Mac');
  assert.equal(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'), 'Safari on iPhone');
  assert.equal(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0'), 'Edge on Windows');
  assert.equal(deviceName('Dalvik/2.1.0 (Linux; U; Android 16; Pixel 9)'), 'FEMME app on Android'); assert.equal(deviceName('node'), 'Unknown device'); assert.equal(deviceName(null), 'Unknown device');
});
test('events: known ones in words, an unknown one still shown, another person’s device never', () => {
  assert.equal(eventOf({ id: '1', event: 'signed_in', byYou: true, device: 'x Firefox/140 Linux', occurredAt: '' }).where, 'Firefox on Linux');
  assert.equal(eventOf({ id: '1', event: 'support_sessions_revoked', byYou: false, device: null }).where, ''); assert.equal(eventOf({ id: '1', event: 'new_thing', byYou: true }).name, 'Something changed in your account');
});
test('codes: digits only, a spare code by its length, the key in fours', () => {
  assert.equal(digits('123 456 7'), '123456'); assert.ok(spareLooksRight('abcde-fghjk')); assert.ok(!spareLooksRight('abcde')); assert.equal(grouped('ABCDEFGHIJ'), 'ABCD EFGH IJ'); assert.match(spareFile(['aaaaa-bbbbb'], '26 December'), /aaaaa-bbbbb/);
});
test('a second step counts for as long as the server says, and a little less', () => { provedUntil('2026-12-26T10:10:00Z'); assert.ok(proven(Date.parse('2026-12-26T10:09:00Z'))); assert.ok(!proven(Date.parse('2026-12-26T10:09:50Z'))); provedUntil(null); assert.ok(!proven(0)); });

test('copies: words for each state, and only those worth showing', () => {
  const now = new Date(2026, 11, 26, 9), x = (status, o = {}) => ({ status, expiresAt: null, sizeBytes: null, ...o });
  assert.match(copyWords(x('READY', { sizeBytes: 2621440, expiresAt: new Date(2026, 11, 27, 9, 5).toISOString() }), now), /^2\.5 MB\. Here until 27 December, 9:05 am$/);
  assert.match(copyWords(x('READY', { sizeBytes: 10, expiresAt: new Date(2026, 11, 26, 13).toISOString() }), now), /^1 KB\. Here until today, 1:00 pm$/); assert.equal(size(null), '');
  assert.deepEqual(shownCopies([x('CANCELLED'), x('FAILED'), x('READY'), x('RUNNING'), x('EXPIRED')]).map((c) => c.status), ['READY', 'RUNNING']); assert.equal(shownCopies([x('FAILED')]).length, 1);
});
test('the seven days: counted down, gone once cancelled', () => {
  const now = Date.now(), row = (ms, status = 'SCHEDULED') => ({ status, cancellable: true, effectiveAt: new Date(now + ms).toISOString() });
  assert.equal(leavingOf(row(DAYS * 864e5), now).words, '7 days left'); assert.equal(leavingOf(row(DAYS * 864e5), now).gone, 0); assert.equal(leavingOf(row(2.2 * 864e5), now).days, 3); assert.equal(leavingOf(row(36e5), now).words, 'Less than a day left'); assert.equal(leavingOf(row(-5), now).words, 'This is happening now');
  assert.equal(leavingOf(row(5, 'CANCELLED'), now), null); assert.equal(leavingOf(null), null); assert.ok(phraseFits(' delete my  account ')); assert.ok(!phraseFits('delete account'));
});

test('a code of the right size, with its three corners, and none for a text that is too long', () => {
  const m = qr('otpauth://totp/FEMME:someone%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=FEMME&algorithm=SHA1&digits=6&period=30');
  assert.equal((m.length - 17) % 4, 0); for (const [x, y] of [[0, 0], [m.length - 7, 0], [0, m.length - 7]]) { assert.ok(m[y][x] && m[y + 6][x + 6] && m[y + 3][x + 3]); assert.ok(!m[y + 1][x + 1]); }
  assert.ok(qrPath(m).startsWith('M0 0h1')); assert.equal(qr('x'.repeat(600)), null);
});
