import { createHash } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AuditAction } from '../src/generated/prisma/client.js';
import { createVerifiedAccount, login, refresh } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { emailsTo, PASSWORD_RESET_SUBJECT } from './helpers/mailpit.js';
import { requestResetToken } from './helpers/mfa-flow.js';
import { createTestAccount } from './helpers/test-account.js';

/**
 * IDN-034 / IDN-071 password recovery, and the IDN-077 recovery hold, against
 * PostgreSQL, Redis and Mailpit.
 */
describe('Password reset (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const newPassword = () => `Femme-Reset-${Math.random().toString(36).slice(2)}-Pw!`;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
  });

  const confirm = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/auth/password-reset/confirm').send(body);

  it('answers identically for an unknown and a known address, and only emails the known one', async () => {
    const account = await createVerifiedAccount(app, prisma);
    const unknown = createTestAccount().email;
    const since = new Date(Date.now() - 1_000);

    const known = await request(app.getHttpServer())
      .post('/auth/password-reset/request')
      .send({ email: account.email.toUpperCase() })
      .expect(202);
    const missing = await request(app.getHttpServer())
      .post('/auth/password-reset/request')
      .send({ email: unknown })
      .expect(202);

    expect(missing.body).toEqual(known.body);
    expect(Object.keys(known.headers).sort()).toEqual(Object.keys(missing.headers).sort());

    await expect.poll(() => emailsTo(account.email, since), { timeout: 15_000 }).toContain(PASSWORD_RESET_SUBJECT);
    expect(await emailsTo(unknown, since)).toEqual([]);
  });

  it('does not issue reset links to accounts that are not verified', async () => {
    const account = createTestAccount();
    await request(app.getHttpServer()).post('/auth/register').send(account).expect(201);
    const since = new Date();

    await request(app.getHttpServer()).post('/auth/password-reset/request').send({ email: account.email }).expect(202);
    await new Promise((resolve) => setTimeout(resolve, 1_000));

    expect(await emailsTo(account.email, since)).not.toContain(PASSWORD_RESET_SUBJECT);
  });

  it('stores only a hash of the token, with a short expiry', async () => {
    const account = await createVerifiedAccount(app, prisma);
    const token = await requestResetToken(app, account.email);

    const rows = await prisma.passwordResetToken.findMany({ where: { userId: account.userId } });

    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    // createdAt comes from the database clock, expiresAt from the app clock.
    expect(Math.abs(rows[0].expiresAt.getTime() - rows[0].createdAt.getTime() - 30 * 60_000)).toBeLessThan(1_000);
  });

  it('resets the password, revokes every session, and the link works only once', async () => {
    const account = await createVerifiedAccount(app, prisma);
    const phone = await login(app, account, 'phone');
    const laptop = await login(app, account, 'laptop');
    const token = await requestResetToken(app, account.email);
    const password = newPassword();

    const response = await confirm({ token, newPassword: password }).expect(200);
    expect(response.body.message).toMatch(/password has been reset/);

    // Old access tokens and refresh tokens no longer work.
    for (const session of [phone, laptop]) {
      await request(app.getHttpServer())
        .get('/auth/sessions')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .expect(401);
      expect((await refresh(app, session.refreshToken)).status).toBe(401);
    }

    // Old password fails, new password works.
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: account.email, password: account.password })
      .expect(401);
    await login(app, { email: account.email, password });

    // Reuse of the same link fails with the generic message.
    const reuse = await confirm({ token, newPassword: newPassword() }).expect(400);
    expect(reuse.body.message).toBe('Invalid or expired password reset link.');

    const audit = await prisma.auditEvent.findFirst({
      where: { actorId: account.userId, resourceType: 'ACCOUNT_CREDENTIALS' },
    });
    expect(audit?.action).toBe(AuditAction.UPDATE);
    expect(audit?.metadata).toMatchObject({ operation: 'password_reset_completed', secondFactor: 'none' });
    expect(JSON.stringify(audit?.metadata)).not.toContain(password);
  });

  it('rejects expired, unknown and superseded links with one generic answer', async () => {
    const account = await createVerifiedAccount(app, prisma);

    const first = await requestResetToken(app, account.email);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    const second = await requestResetToken(app, account.email);
    expect(second).not.toBe(first);

    const superseded = await confirm({ token: first, newPassword: newPassword() }).expect(400);
    const unknown = await confirm({ token: 'x'.repeat(43), newPassword: newPassword() }).expect(400);

    await prisma.passwordResetToken.updateMany({
      where: { userId: account.userId, usedAt: null },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    const expired = await confirm({ token: second, newPassword: newPassword() }).expect(400);

    for (const body of [superseded.body, unknown.body, expired.body]) {
      expect(body.message).toBe('Invalid or expired password reset link.');
    }

    // The password is unchanged.
    await login(app, account);
  });

  it('enforces the registration password policy', async () => {
    const account = await createVerifiedAccount(app, prisma);
    const token = await requestResetToken(app, account.email);

    await confirm({ token, newPassword: 'short' }).expect(400);
    await confirm({ token, newPassword: 'x'.repeat(129) }).expect(400);
    await confirm({ token, newPassword: newPassword(), unexpected: true }).expect(400);

    // The link was not consumed by the rejected attempts.
    await confirm({ token, newPassword: newPassword() }).expect(200);
  });

  it('lets exactly one of two concurrent confirmations win', async () => {
    const account = await createVerifiedAccount(app, prisma);
    const token = await requestResetToken(app, account.email);

    const results = await Promise.all([
      confirm({ token, newPassword: newPassword() }),
      confirm({ token, newPassword: newPassword() }),
    ]);

    expect(results.map((result) => result.status).sort((a, b) => a - b)).toEqual([200, 400]);
  });

  it('starts a recovery hold: no access to records shared with her until it ends (IDN-077)', async () => {
    const recipient = await createVerifiedAccount(app, prisma);
    const owner = await createVerifiedAccount(app, prisma);

    await prisma.sharePermission.create({
      data: {
        ownerId: owner.userId,
        recipientId: recipient.userId,
        scopes: ['LAB_RESULTS'],
        purposeKey: 'CLINICAL_CARE',
        status: 'ACTIVE',
        grantedAt: new Date(),
        acceptedAt: new Date(),
      },
    });

    const { AccessControlService } = await import('../src/modules/access-control/access-control.service.js');
    const accessControl = app.get(AccessControlService);
    const readShared = () =>
      prisma.$transaction((tx) =>
        accessControl.authorize(tx, {
          actorId: recipient.userId,
          ownerId: owner.userId,
          resourceType: 'LAB_RESULT',
          resourceId: `lab-${recipient.userId}`,
          action: 'READ',
          requiredScope: 'LAB_RESULTS',
          purpose: 'CLINICAL_CARE',
        }),
      );

    expect(await readShared()).toMatchObject({ authorized: true });

    const token = await requestResetToken(app, recipient.email);
    await confirm({ token, newPassword: newPassword() }).expect(200);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: recipient.userId } });
    const holdMs = (user.recoveryHoldUntil?.getTime() ?? 0) - Date.now();
    expect(holdMs).toBeGreaterThan(23 * 3_600_000);
    expect(holdMs).toBeLessThanOrEqual(24 * 3_600_000);

    expect(await readShared()).toEqual({ authorized: false, reason: 'RECOVERY_HOLD' });

    // Her own records stay accessible: the hold affects only others' data.
    const own = await prisma.$transaction((tx) =>
      accessControl.authorize(tx, {
        actorId: recipient.userId,
        ownerId: recipient.userId,
        resourceType: 'LAB_RESULT',
        resourceId: `lab-own-${recipient.userId}`,
        action: 'READ',
        requiredScope: 'LAB_RESULTS',
        purpose: 'CLINICAL_CARE',
      }),
    );
    expect(own).toMatchObject({ authorized: true, reason: 'RESOURCE_OWNER' });

    await prisma.user.update({
      where: { id: recipient.userId },
      data: { recoveryHoldUntil: new Date(Date.now() - 1_000) },
    });
    expect(await readShared()).toMatchObject({ authorized: true });
  });
});
