import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { DeactivationService } from '../src/modules/data-rights/account/deactivation.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { emailsTo, extractVerificationToken, waitForEmail } from './helpers/mailpit.js';
import { currentCode, enrolMfa, freshCode, requestResetToken } from './helpers/mfa-flow.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer } from './helpers/staff-flow.js';

/**
 * M2.7 stage C (D15, IDN-081, IDN-103, IDN-105): deactivation pauses and reactivation resumes. No account existence is
 * revealed, no record changes owner, and only the shares deactivation suspended come back. Synthetic data.
 */
const SUBJECT = 'Reactivate your FEMME account';

describe('account deactivation and reactivation (e2e, M2.7 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const session = await login(app, created);
    return { ...created, token: session.accessToken };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const auth = (who: { token: string }) => ({ Authorization: `Bearer ${who.token}` });
  const deactivate = (her: Her, password: string | null = her.password) => http().post('/account/deactivate').set(auth(her)).send(password === null ? {} : { password });
  const signIn = (email: string, password: string) => http().post('/auth/login').send({ email, password });
  const askToReactivate = (email: string) => http().post('/auth/reactivation/request').send({ email });
  const reactivate = (token: string, extra: object = {}) => http().post('/auth/reactivation/confirm').send({ token, ...extra });
  /** A link that is not `previous`: two requests close together must not be read as the same email. */
  const linkFor = async (her: Her, previous?: string) => {
    const since = new Date(Date.now() - 1_000);
    await askToReactivate(her.email).expect(202);
    for (let i = 0; i < 100; i += 1) {
      const token = extractVerificationToken(await waitForEmail(her.email, SUBJECT, since));
      if (token !== previous) return token;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('no new reactivation email arrived');
  };
  const statusOf = async (her: Her) => (await prisma.user.findUniqueOrThrow({ where: { id: her.userId } })).status;
  const share = (ownerId: string, recipientId: string, over: Record<string, unknown> = {}) =>
    prisma.sharePermission.create({ data: { ownerId, recipientId, scopes: ['MEASUREMENTS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date(), ...over } });
  const shares = async (ownerId: string) =>
    Object.fromEntries((await prisma.sharePermission.findMany({ where: { ownerId } })).map((row) => [row.id, [row.status, row.suspensionReason, row.suspendedByDeactivation]]));
  const events = (her: Her) => prisma.auditEvent.findMany({ where: { subjectId: her.userId, resourceType: 'ACCOUNT' }, orderBy: { occurredAt: 'asc' } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await removeTestStaff(prisma);
    await app.close();
  });

  it('pauses the account: sessions end, sign-in answers like a wrong password, records stay hers', async () => {
    const her = await account();
    await http().post('/health/cycles').set(auth(her)).send({ periodStart: '2026-03-01' }).expect(201);
    const records = async () => JSON.stringify([await prisma.cycleRecord.findMany({ where: { userId: her.userId } }), await prisma.recordRevision.count({ where: { userId: her.userId } })]);
    const before = await records();

    const done = await deactivate(her).expect(200);
    expect(done.body).toEqual({ deactivated: true, sharesSuspended: 0 });
    expect(String(done.headers['set-cookie'])).toMatch(/refresh.*Expires=Thu, 01 Jan 1970/i);
    expect(await statusOf(her)).toBe('DEACTIVATED');
    expect(await records()).toBe(before);

    // every session is over
    await http().get('/health/cycles').set(auth(her)).expect(401);
    expect(await prisma.authSession.count({ where: { userId: her.userId, revokedAt: null } })).toBe(0);

    // the same answer as a wrong password, and as an unknown address
    const right = await signIn(her.email, her.password).expect(401);
    const wrong = await signIn(her.email, 'wrong-password-123').expect(401);
    const unknown = await signIn(`nobody-${randomUUID()}@femme.test`, her.password).expect(401);
    for (const response of [wrong, unknown]) {
      expect([response.body.message, response.body.error, response.body.statusCode]).toEqual([right.body.message, right.body.error, right.body.statusCode]);
    }
    expect((await events(her)).map((event) => (event.metadata as { operation: string }).operation)).toEqual(['account_deactivated']);
  });

  it('asks for her password again, and refuses a wrong one, changing nothing', async () => {
    const her = await account();
    for (const password of [null, 'wrong-password-123']) {
      const refused = await deactivate(her, password).expect(401);
      expect(refused.body.error).toBe('PASSWORD_INVALID');
    }
    expect(await statusOf(her)).toBe('ACTIVE');
    await http().get('/health/cycles').set(auth(her)).expect(200);
    await http().post('/account/deactivate').send({ password: her.password }).expect(401);
  });

  it('suspends the shares that were giving access, and restores exactly those', async () => {
    const her = await account();
    const [one, two, three, four, received] = [await account(), await account(), await account(), await account(), await account()];
    const active = await share(her.userId, one.userId);
    const revoked = await share(her.userId, two.userId, { status: 'REVOKED', revokedAt: new Date() });
    const lockedEarlier = await share(her.userId, three.userId, { status: 'SUSPENDED', suspendedAt: new Date(), suspensionReason: 'ACCOUNT_LOCKDOWN' });
    const pending = await share(her.userId, four.userId, { status: 'PENDING', acceptedAt: null });
    const toHer = await share(received.userId, her.userId);
    await http().get(`/health/measurements/shared/${her.userId}`).set(auth(one)).expect(200);

    expect((await deactivate(her).expect(200)).body.sharesSuspended).toBe(1);
    await http().get(`/health/measurements/shared/${her.userId}`).set(auth(one)).expect(403);
    expect(await shares(her.userId)).toEqual({
      [active.id]: ['SUSPENDED', 'OWNER_DEACTIVATED', true],
      [revoked.id]: ['REVOKED', null, false],
      [lockedEarlier.id]: ['SUSPENDED', 'ACCOUNT_LOCKDOWN', false],
      [pending.id]: ['PENDING', null, false],
    });
    expect((await prisma.sharePermission.findUniqueOrThrow({ where: { id: toHer.id } })).status).toBe('ACTIVE');

    expect((await reactivate(await linkFor(her)).expect(200)).body).toEqual({ reactivated: true, sharesRestored: 1 });
    expect(await shares(her.userId)).toEqual({
      [active.id]: ['ACTIVE', null, false],
      [revoked.id]: ['REVOKED', null, false],
      [lockedEarlier.id]: ['SUSPENDED', 'ACCOUNT_LOCKDOWN', false],
      [pending.id]: ['PENDING', null, false],
    });
    await http().get(`/health/measurements/shared/${her.userId}`).set(auth(one)).expect(200);
  }, 60_000);

  it('reactivates with the emailed link, once; she then signs in again herself', async () => {
    const her = await account();
    await deactivate(her).expect(200);
    const token = await linkFor(her);
    const done = await reactivate(token).expect(200);
    expect(done.body).toEqual({ reactivated: true, sharesRestored: 0 });
    expect(done.headers['set-cookie']).toBeUndefined();
    expect(await statusOf(her)).toBe('ACTIVE');
    await http().get('/health/cycles').set(auth(her)).expect(401); // the old session stays ended
    await signIn(her.email, her.password).expect(200);
    await reactivate(token).expect(400);
    expect((await events(her)).map((event) => (event.metadata as { operation: string }).operation)).toEqual(['account_deactivated', 'account_reactivated']);
    const stored = await prisma.accountReactivationToken.findMany({ where: { userId: her.userId } });
    expect(JSON.stringify([stored, await events(her)])).not.toContain(token);
  });

  it('answers every reactivation request the same, and writes only to a deactivated account', async () => {
    const active = await account();
    const since = new Date(Date.now() - 1_000);
    const responses = [
      await askToReactivate(active.email).expect(202),
      await askToReactivate(`nobody-${randomUUID()}@femme.test`).expect(202),
    ];
    const paused = await account();
    await deactivate(paused).expect(200);
    responses.push(await askToReactivate(paused.email.toUpperCase()).expect(202));
    expect(new Set(responses.map((response) => JSON.stringify(response.body))).size).toBe(1);
    await waitForEmail(paused.email, SUBJECT, since);
    expect((await emailsTo(active.email, since)).filter((subject) => subject === SUBJECT)).toEqual([]);
    expect(await prisma.accountReactivationToken.count({ where: { userId: active.userId } })).toBe(0);
    const message = JSON.stringify(await waitForEmail(paused.email, SUBJECT, since));
    expect(message).toContain('#token=');
    expect(message).not.toContain(paused.password);
  });

  it('only the newest link works, and not after it expires; every refusal is the same', async () => {
    const her = await account();
    await deactivate(her).expect(200);
    const first = await linkFor(her);
    const second = await linkFor(her, first);
    expect(second).not.toBe(first);
    const refusals = [await reactivate(first).expect(400), await reactivate('x'.repeat(43)).expect(400)];
    await prisma.accountReactivationToken.updateMany({ where: { userId: her.userId, usedAt: null }, data: { expiresAt: new Date(Date.now() - 1) } });
    refusals.push(await reactivate(second).expect(400));
    expect(new Set(refusals.map((response) => response.body.message)).size).toBe(1);
    expect(await statusOf(her)).toBe('DEACTIVATED');
  });

  it('with a second factor, needs a recent check to deactivate and the factor to reactivate', async () => {
    const her = await account();
    const { secret, recoveryCodes } = await enrolMfa(app, prisma, her, her.token);
    await prisma.authSession.updateMany({ where: { userId: her.userId }, data: { mfaVerifiedAt: new Date(Date.now() - 60 * 60_000) } });
    expect((await deactivate(her).expect(403)).body.error).toBe('MFA_STEP_UP_REQUIRED');
    await prisma.authSession.updateMany({ where: { userId: her.userId }, data: { mfaVerifiedAt: new Date() } });
    await deactivate(her, null).expect(200);

    const token = await linkFor(her);
    // the mailbox alone is not enough
    expect((await reactivate(token).expect(401)).body.error).toBe('MFA_REQUIRED');
    // a wrong code answers as it does for a password reset
    await reactivate(token, { code: '000000' }).expect(401);
    await reactivate(token, { code: currentCode(secret), recoveryCode: recoveryCodes[0] }).expect(400);
    expect(await statusOf(her)).toBe('DEACTIVATED');
    await reactivate(token, { code: await freshCode(prisma, her.userId, secret) }).expect(200);
    expect(await statusOf(her)).toBe('ACTIVE');
  });

  it('stops accepting a link after too many wrong codes', async () => {
    const her = await account();
    const { secret } = await enrolMfa(app, prisma, her, her.token);
    await prisma.authSession.updateMany({ where: { userId: her.userId }, data: { mfaVerifiedAt: new Date() } });
    await deactivate(her, null).expect(200);
    const token = await linkFor(her);
    for (let i = 0; i < 5; i += 1) expect([401, 429]).toContain((await reactivate(token, { code: '000000' })).status);
    // even with the account's own code lock cleared, this link is spent
    await prisma.mfaTotpFactor.update({ where: { userId: her.userId }, data: { failedAttempts: 0, lockedUntil: null } });
    await reactivate(token, { code: await freshCode(prisma, her.userId, secret) }).expect(400);
    expect(await statusOf(her)).toBe('DEACTIVATED');
  });

  it('is not a staff suspension: neither undoes the other', async () => {
    const support = await createStaff(app, prisma, ['SUPPORT'], 'deactivation-support');
    const paused = await account();
    await deactivate(paused).expect(200);
    const reason = { reason: 'Synthetic support case for the test' };
    for (const action of ['suspend', 'reactivate']) {
      const response = await http().post(`/staff/support/accounts/${paused.userId}/${action}`).set(staffBearer(support.token)).send(reason);
      expect(response.status, action).toBe(409);
    }
    expect(await statusOf(paused)).toBe('DEACTIVATED');

    const suspended = await account();
    await prisma.user.update({ where: { id: suspended.userId }, data: { status: 'SUSPENDED' } });
    const since = new Date(Date.now() - 1_000);
    await askToReactivate(suspended.email).expect(202);
    expect(await prisma.accountReactivationToken.count({ where: { userId: suspended.userId } })).toBe(0);
    expect((await emailsTo(suspended.email, since)).filter((subject) => subject === SUBJECT)).toEqual([]);
  });

  it('an account support locks down while paused gets no share back', async () => {
    const support = await createStaff(app, prisma, ['SUPPORT'], 'deactivation-lockdown');
    const her = await account();
    const reader = await account();
    const given = await share(her.userId, reader.userId);
    await deactivate(her).expect(200);
    await http().post(`/staff/support/accounts/${her.userId}/lockdown`).set(staffBearer(support.token)).send({ reason: 'Synthetic suspected compromise' }).expect(200);
    expect((await reactivate(await linkFor(her)).expect(200)).body).toEqual({ reactivated: true, sharesRestored: 0 });
    expect(await shares(her.userId)).toEqual({ [given.id]: ['SUSPENDED', 'ACCOUNT_LOCKDOWN', false] });
    // sign-in stays refused until she sets a new password
    await signIn(her.email, her.password).expect(401);
  }, 60_000);

  it('a password reset link from before the pause stays dead after reactivation', async () => {
    const her = await account();
    const reset = await requestResetToken(app, her.email);
    await deactivate(her).expect(200);
    await reactivate(await linkFor(her)).expect(200);
    await http().post('/auth/password-reset/confirm').send({ token: reset, newPassword: `New-${randomUUID()}` }).expect(400);
    await signIn(her.email, her.password).expect(200);
  });

  it('only an active account can be paused, so reactivation can never lift a staff suspension', async () => {
    const her = await account();
    await prisma.user.update({ where: { id: her.userId }, data: { status: 'SUSPENDED' } });
    await expect(app.get(DeactivationService).deactivate(her.userId, her.password)).rejects.toMatchObject({ status: 409 });
    expect(await statusOf(her)).toBe('SUSPENDED');
  });

  it('uses a link once even when it is sent many times at the same moment', async () => {
    const her = await account();
    await deactivate(her).expect(200);
    const token = await linkFor(her);
    const results = await Promise.all(Array.from({ length: 6 }, () => reactivate(token)));
    expect(results.filter((response) => response.status === 200)).toHaveLength(1);
    expect(results.every((response) => [200, 400, 409].includes(response.status))).toBe(true);
    expect((await events(her)).filter((event) => (event.metadata as { operation: string }).operation === 'account_reactivated')).toHaveLength(1);
  });

  it('cannot be deactivated twice, and a password reset cannot be used while paused', async () => {
    const her = await account();
    const since = new Date(Date.now() - 1_000);
    await deactivate(her).expect(200);
    await deactivate(her).expect(401);
    await http().post('/auth/password-reset/request').send({ email: her.email }).expect(202);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect((await emailsTo(her.email, since)).filter((subject) => subject === 'Reset your FEMME password')).toEqual([]);
  });
});
