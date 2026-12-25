import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AuditAction, SharePermissionStatus } from '../src/generated/prisma/client.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { createVerifiedAccount, login, refresh } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { extractVerificationToken, PASSWORD_RESET_SUBJECT, waitForEmail } from './helpers/mailpit.js';

/** IDN-072 compromised-account lockdown; CON-012 suspension on lockdown. */
describe('Account lockdown (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessControl: AccessControlService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    accessControl = app.get(AccessControlService);
  });

  afterAll(async () => {
    await app?.close();
  });

  const http = () => request(app.getHttpServer());

  function share(ownerId: string, recipientId: string, status: SharePermissionStatus) {
    return prisma.sharePermission.create({
      data: {
        ownerId,
        recipientId,
        scopes: ['LAB_RESULTS'],
        purposeKey: 'CLINICAL_CARE',
        status,
        grantedAt: new Date(),
        acceptedAt: status === SharePermissionStatus.ACTIVE ? new Date() : null,
      },
    });
  }

  function readAs(actorId: string, ownerId: string) {
    return prisma.$transaction((tx) =>
      accessControl.authorize(tx, {
        actorId,
        ownerId,
        resourceType: 'LAB_RESULT',
        resourceId: `lab-${ownerId}`,
        action: 'READ',
        requiredScope: 'LAB_RESULTS',
        purpose: 'CLINICAL_CARE',
      }),
    );
  }

  it('revokes every session, suspends active shares, revokes pending ones and audits it', async () => {
    const owner = await createVerifiedAccount(app, prisma);
    const clinician = await createVerifiedAccount(app, prisma);
    const other = await createVerifiedAccount(app, prisma);

    const active = await share(owner.userId, clinician.userId, SharePermissionStatus.ACTIVE);
    const pending = await share(owner.userId, other.userId, SharePermissionStatus.PENDING);
    // A share she received is not hers to suspend.
    const incoming = await share(clinician.userId, owner.userId, SharePermissionStatus.ACTIVE);

    expect(await readAs(clinician.userId, owner.userId)).toMatchObject({ authorized: true });

    const phone = await login(app, owner, 'phone');
    const laptop = await login(app, owner, 'laptop');
    const sentAfter = new Date(Date.now() - 1_000);

    const response = await http()
      .post('/auth/lockdown')
      .set('Authorization', `Bearer ${phone.accessToken}`)
      .expect(200);

    expect(response.body).toMatchObject({ sessionsRevoked: 2, sharesSuspended: 1, pendingSharesRevoked: 1 });
    expect(response.headers['set-cookie']?.[0]).toMatch(/^femme_refresh=;/);

    // Every session is dead, including the one that triggered the lockdown.
    for (const session of [phone, laptop]) {
      await http().get('/auth/sessions').set('Authorization', `Bearer ${session.accessToken}`).expect(401);
      expect((await refresh(app, session.refreshToken)).status).toBe(401);
    }

    const shares = await prisma.sharePermission.findMany({
      where: { id: { in: [active.id, pending.id, incoming.id] } },
    });
    const byId = new Map(shares.map((row) => [row.id, row]));

    expect(byId.get(active.id)).toMatchObject({
      status: SharePermissionStatus.SUSPENDED,
      suspensionReason: 'ACCOUNT_LOCKDOWN',
    });
    expect(byId.get(active.id)?.suspendedAt).toBeInstanceOf(Date);
    expect(byId.get(pending.id)?.status).toBe(SharePermissionStatus.REVOKED);
    expect(byId.get(incoming.id)?.status).toBe(SharePermissionStatus.ACTIVE);

    // Suspension is kept as a row, and denies the recipient.
    expect(await readAs(clinician.userId, owner.userId)).toEqual({
      authorized: false,
      reason: 'PERMISSION_SUSPENDED',
    });

    const audit = await prisma.auditEvent.findFirst({
      where: { actorId: owner.userId, resourceType: 'ACCOUNT', action: AuditAction.REVOKE_ACCESS },
    });
    expect(audit?.metadata).toMatchObject({
      operation: 'account_lockdown',
      sessionsRevoked: 2,
      sharesSuspended: 1,
      pendingSharesRevoked: 1,
    });

    // A reset link is emailed automatically.
    const email = await waitForEmail(owner.email, PASSWORD_RESET_SUBJECT, sentAfter);
    expect(extractVerificationToken(email)).toEqual(expect.any(String));
  });

  it('blocks sign-in until a password reset, which lifts the lock', async () => {
    const owner = await createVerifiedAccount(app, prisma);
    const { accessToken } = await login(app, owner);
    const sentAfter = new Date(Date.now() - 1_000);

    await http().post('/auth/lockdown').set('Authorization', `Bearer ${accessToken}`).expect(200);

    const blocked = await http()
      .post('/auth/login')
      .send({ email: owner.email, password: owner.password })
      .expect(401);
    expect(blocked.body.error).toBe('PASSWORD_RESET_REQUIRED');

    // A wrong password still gets the generic answer (no lock disclosure).
    const wrong = await http()
      .post('/auth/login')
      .send({ email: owner.email, password: 'Wrong-Password-123' })
      .expect(401);
    expect(wrong.body.message).toBe('Invalid email or password');

    const token = extractVerificationToken(await waitForEmail(owner.email, PASSWORD_RESET_SUBJECT, sentAfter));
    const newPassword = 'Femme-After-Lockdown-Pw!';

    await http().post('/auth/password-reset/confirm').send({ token, newPassword }).expect(200);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: owner.userId } });
    expect(user.lockedDownAt).toBeNull();

    await login(app, { email: owner.email, password: newPassword });
  });

  it('invalidates reset links issued before the lockdown', async () => {
    const owner = await createVerifiedAccount(app, prisma);
    const { accessToken } = await login(app, owner);
    const before = new Date(Date.now() - 1_000);

    await http().post('/auth/password-reset/request').send({ email: owner.email }).expect(202);
    const earlyToken = extractVerificationToken(await waitForEmail(owner.email, PASSWORD_RESET_SUBJECT, before));

    await new Promise((resolve) => setTimeout(resolve, 1_100));
    await http().post('/auth/lockdown').set('Authorization', `Bearer ${accessToken}`).expect(200);

    await http()
      .post('/auth/password-reset/confirm')
      .send({ token: earlyToken, newPassword: 'Femme-Attacker-Link-Pw!' })
      .expect(400);
  });

  it('requires an authenticated session', async () => {
    await http().post('/auth/lockdown').expect(401);
  });

  it('waits for an in-flight shared read before suspending (row lock)', async () => {
    const owner = await createVerifiedAccount(app, prisma);
    const clinician = await createVerifiedAccount(app, prisma);
    await share(owner.userId, clinician.userId, SharePermissionStatus.ACTIVE);
    const { accessToken } = await login(app, owner);

    let releaseRead!: () => void;
    const readHeld = new Promise<void>((resolve) => (releaseRead = resolve));
    let lockdownFinishedAt = 0;
    let readCommittedAt = 0;

    const read = prisma.$transaction(
      async (tx) => {
        const decision = await accessControl.authorize(tx, {
          actorId: clinician.userId,
          ownerId: owner.userId,
          resourceType: 'LAB_RESULT',
          resourceId: `lab-${owner.userId}`,
          action: 'READ',
          requiredScope: 'LAB_RESULTS',
          purpose: 'CLINICAL_CARE',
        });
        await readHeld;
        readCommittedAt = Date.now();
        return decision;
      },
      { timeout: 15_000 },
    );

    // Let the read take its row lock first.
    await new Promise((resolve) => setTimeout(resolve, 300));

    const lockdown = http()
      .post('/auth/lockdown')
      .set('Authorization', `Bearer ${accessToken}`)
      .then((response) => {
        lockdownFinishedAt = Date.now();
        return response;
      });

    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(lockdownFinishedAt).toBe(0);
    releaseRead();

    expect(await read).toMatchObject({ authorized: true });
    expect((await lockdown).status).toBe(200);
    expect(lockdownFinishedAt).toBeGreaterThanOrEqual(readCommittedAt);

    expect(await readAs(clinician.userId, owner.userId)).toEqual({
      authorized: false,
      reason: 'PERMISSION_SUSPENDED',
    });
  });
});
