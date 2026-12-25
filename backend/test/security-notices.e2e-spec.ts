import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { RetentionService } from '../src/modules/data-rights/retention/retention.service.js';
import { EmailService } from '../src/modules/email/email.service.js';
import { NotificationDispatchService } from '../src/modules/notifications/notification-dispatch.service.js';
import { OutboxRelayService } from '../src/modules/outbox/outbox-relay.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { waitForEmail } from './helpers/mailpit.js';
import { beginMfaLogin, enrolMfa, freshCode } from './helpers/mfa-flow.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M8.1 stage C (IDN-041, NOT-014, D6, D9): a notice when she signs in from somewhere new and when staff open her records,
 * and her own security history. Synthetic accounts; mail only to the local test server.
 */
const DAY = 86_400_000;

describe('security notices and history (e2e, M8.1 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let requester: TestStaff;
  let approver: TestStaff;
  let support: TestStaff;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return created;
  };
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  /** What the outbox relay and the sending pass do over time, until this account has nothing waiting. */
  const settle = async (userId: string) => {
    for (let i = 0; i < 100; i += 1) {
      await app.get(OutboxRelayService).runOnce();
      await app.get(NotificationDispatchService).dispatch(new Date(Date.now() + 1_000));
      const waiting = await prisma.outboxEvent.count({ where: { type: { startsWith: 'notification.' }, status: { in: ['PENDING', 'PROCESSING'] }, payload: { path: ['userId'], equals: userId } } });
      const unsent = await prisma.notificationDelivery.count({ where: { userId, status: 'SCHEDULED' } });
      if (!waiting && !unsent) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('notices did not settle');
  };
  const notices = (userId: string, type: string) => prisma.notification.findMany({ where: { userId, type }, include: { deliveries: true } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    requester = await createStaff(app, prisma, [StaffRole.SECURITY], 'm81-requester');
    approver = await createStaff(app, prisma, [StaffRole.SECURITY], 'm81-approver');
    support = await createStaff(app, prisma, [StaffRole.SUPPORT], 'm81-support');
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await removeTestStaff(prisma);
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('says nothing on her first sign-in or from a known device, and tells her about a new one', async () => {
    const her = await account();
    await login(app, her, 'Phone/1.0');
    await login(app, her, 'Phone/1.0');
    await settle(her.userId);
    expect(await notices(her.userId, 'security.new-device')).toEqual([]);
    const since = new Date(Date.now() - 1_000);
    await login(app, her, 'Laptop/2.0');
    await settle(her.userId);
    const [notice] = await notices(her.userId, 'security.new-device');
    expect(notice.category).toBe('SECURITY');
    expect(notice.deliveries.map((d) => `${d.channel}:${d.status}`).sort((a, b) => a.localeCompare(b))).toEqual(['EMAIL:SENT', 'IN_APP:SENT']);
    const mail = await waitForEmail(her.email, 'New sign-in to your FEMME account', since);
    expect(mail.Text).not.toMatch(/Laptop|Phone/);
    await login(app, her, 'Laptop/2.0');
    await settle(her.userId);
    expect(await notices(her.userId, 'security.new-device')).toHaveLength(1);
    const devices = await prisma.knownDevice.findMany({ where: { userId: her.userId } });
    expect(devices).toHaveLength(2);
    expect(JSON.stringify(devices)).not.toMatch(/Phone|Laptop/);
  }, 60_000);

  it('treats a device unseen for 90 days as new again, and removes it after that long', async () => {
    const her = await account();
    await login(app, her, 'Phone/1.0');
    const age = (days: number) => prisma.knownDevice.updateMany({ where: { userId: her.userId }, data: { lastSeenAt: new Date(Date.now() - days * DAY) } });
    await age(89);
    await login(app, her, 'Phone/1.0');
    await settle(her.userId);
    expect(await notices(her.userId, 'security.new-device')).toEqual([]);
    // using a device keeps it known
    expect((await prisma.knownDevice.findFirstOrThrow({ where: { userId: her.userId } })).lastSeenAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
    // the same signature on another account is a different hash
    const other = await account();
    await login(app, other, 'Phone/1.0');
    const hashes = (await prisma.knownDevice.findMany({ where: { userId: { in: [her.userId, other.userId] } } })).map((d) => d.signatureHash);
    expect(new Set(hashes).size).toBe(2);
    await age(91);
    await login(app, her, 'Phone/1.0');
    await settle(her.userId);
    expect(await notices(her.userId, 'security.new-device')).toHaveLength(1);
    await age(91);
    await app.get(RetentionService).run();
    expect(await prisma.knownDevice.count({ where: { userId: her.userId } })).toBe(0);
  }, 60_000);

  it('notices a new device when the sign-in is finished with a second factor, and sign-ins at once do not fail', async () => {
    const her = await account();
    const first = await login(app, her, 'Phone/1.0');
    const together = await Promise.all([1, 2, 3, 4].map(() => login(app, her, 'Tablet/3.0')));
    expect(together).toHaveLength(4);
    await settle(her.userId);
    expect(await notices(her.userId, 'security.new-device')).toHaveLength(1);
    const { secret } = await enrolMfa(app, prisma, her, first.accessToken);
    const mfaToken = await beginMfaLogin(app, her, 'Desktop/4.0');
    await settle(her.userId);
    expect(await notices(her.userId, 'security.new-device')).toHaveLength(1);
    await http().post('/auth/login/mfa').set('User-Agent', 'Desktop/4.0').send({ mfaToken, code: await freshCode(prisma, her.userId, secret) }).expect(200);
    await settle(her.userId);
    expect(await notices(her.userId, 'security.new-device')).toHaveLength(2);
  }, 60_000);

  it('tells her once when staff access starts, whether emergency or approved, with no names or reasons', async () => {
    const her = await account();
    await login(app, her);
    const body = { subjectUserId: her.userId, scopes: ['LAB_RESULTS'], justification: `Synthetic justification SENTINEL ${randomUUID()}`, durationMinutes: 20 };
    const requested = (await http().post('/staff/access-grants').set(staffBearer(requester.token)).send(body).expect(201)).body;
    await settle(her.userId);
    expect(await notices(her.userId, 'security.staff-access')).toEqual([]);
    const since = new Date(Date.now() - 1_000);
    await http().post(`/staff/access-grants/${requested.id}/approve`).set(staffBearer(approver.token)).expect(200);
    await http().post('/staff/access-grants/emergency').set(staffBearer(requester.token)).send({ ...body, durationMinutes: 10 }).expect(201);
    await settle(her.userId);
    const sent = await notices(her.userId, 'security.staff-access');
    expect(sent).toHaveLength(2);
    expect(sent.every((n) => n.deliveries.every((d) => d.status === 'SENT'))).toBe(true);
    const mail = await waitForEmail(her.email, 'FEMME staff accessed your records', since);
    expect(mail.Text).not.toMatch(/SENTINEL|support|m81-|LAB_RESULTS/i);
    // the message says when access started, not when it was processed
    for (const notice of sent) {
      const grant = await prisma.staffAccessGrant.findUniqueOrThrow({ where: { id: notice.subjectRef } });
      expect(notice.createdAt).toEqual(grant.activatedAt);
    }
    const rejected = (await http().post('/staff/access-grants').set(staffBearer(requester.token)).send(body).expect(201)).body;
    await http().post(`/staff/access-grants/${rejected.id}/reject`).set(staffBearer(approver.token)).send({ reason: 'Not justified by the incident' }).expect(200);
    await settle(her.userId);
    expect(await notices(her.userId, 'security.staff-access')).toHaveLength(2);
  }, 60_000);

  it('keeps the grant and its audit trail when the mail cannot be delivered, and tries again', async () => {
    const her = await account();
    const down = vi.spyOn(app.get(EmailService), 'sendNotificationEmail').mockImplementation(async (to) => {
      if (to === her.email) throw new Error('mail server down');
    });
    const grant = (await http().post('/staff/access-grants/emergency').set(staffBearer(requester.token)).send({ subjectUserId: her.userId, scopes: ['LAB_RESULTS'], justification: 'Synthetic justification long enough', durationMinutes: 10 }).expect(201)).body;
    // runOnce may join a pass already under way that began before the grant: wait for the notice itself
    for (let i = 0; i < 100 && !(await notices(her.userId, 'security.staff-access')).length; i += 1) {
      await app.get(OutboxRelayService).runOnce();
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await app.get(NotificationDispatchService).dispatch(new Date(Date.now() + 1_000));
    // the application's own pass may have made the attempt first
    for (let i = 0; i < 100 && !(await prisma.notificationDelivery.count({ where: { userId: her.userId, channel: 'EMAIL', attempts: { gt: 0 } } })); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const [notice] = await notices(her.userId, 'security.staff-access');
    expect(notice.deliveries.find((d) => d.channel === 'EMAIL')).toMatchObject({ status: 'SCHEDULED', attempts: 1, failureCode: 'DELIVERY_FAILED' });
    expect((await prisma.staffAccessGrant.findUniqueOrThrow({ where: { id: grant.id } })).status).toBe('ACTIVE');
    expect(await prisma.auditEvent.count({ where: { resourceId: grant.id } })).toBeGreaterThan(0);
    down.mockRestore();
  });

  it('shows her own security history, without tokens, other people or their addresses', async () => {
    const her = await account();
    const other = await account();
    await login(app, other, 'Others/1.0');
    const phone = await login(app, her, 'Phone/1.0');
    const laptop = await login(app, her, 'Laptop/2.0');
    await http().post('/auth/logout').set(bearer(laptop.accessToken)).expect(204);
    await http().post(`/staff/support/accounts/${her.userId}/revoke-sessions`).set(staffBearer(support.token)).send({ reason: 'Synthetic support reason for the test' }).expect(200);
    // not a security event, and one by somebody else that carries an address of theirs
    await http().put('/notifications/settings').set(bearer((await login(app, her, 'Phone/1.0')).accessToken)).send({ dailyLimit: 4 }).expect(200);
    await prisma.auditEvent.create({ data: { subjectId: her.userId, actorId: other.userId, action: 'UPDATE', resourceType: 'ACCOUNT', ipAddress: '203.0.113.9', userAgent: 'Staff-Browser', metadata: { operation: 'support_account_suspended' } } });
    const again = await login(app, her, 'Phone/1.0');
    const body = (await http().get('/auth/security-events?limit=50').set(bearer(again.accessToken)).expect(200)).body;
    expect(body.data.map((e: { event: string }) => e.event)).toEqual(['signed_in', 'support_account_suspended', 'signed_in', 'support_sessions_revoked', 'logout', 'signed_in', 'signed_in']);
    expect(body.data[0]).toMatchObject({ byYou: true, device: 'Phone/1.0' });
    for (const theirsEvent of [body.data[1], body.data[3]]) expect(theirsEvent).toMatchObject({ byYou: false, device: null, ipAddress: null });
    expect(Object.keys(body.data[0]).sort((a, b) => a.localeCompare(b))).toEqual(['byYou', 'device', 'event', 'id', 'ipAddress', 'occurredAt']);
    const text = JSON.stringify(body);
    for (const secret of [phone.accessToken, phone.refreshToken, support.staffId, 'Others/1.0', other.userId, 'Synthetic support reason', 'Staff-Browser', '203.0.113.9']) expect(text).not.toContain(secret);

    const pageOne = (await http().get('/auth/security-events?limit=2').set(bearer(again.accessToken)).expect(200)).body;
    const pageTwo = (await http().get(`/auth/security-events?limit=50&cursor=${pageOne.nextCursor}`).set(bearer(again.accessToken)).expect(200)).body;
    expect([...pageOne.data, ...pageTwo.data].map((e: { id: string }) => e.id)).toEqual(body.data.map((e: { id: string }) => e.id));
    expect(pageTwo.nextCursor).toBeNull();
    const theirs = (await login(app, other, 'Others/1.0')).accessToken;
    await http().get(`/auth/security-events?cursor=${body.data[0].id}`).set(bearer(theirs)).expect(400);
    expect((await http().get('/auth/security-events').set(bearer(theirs)).expect(200)).body.data.every((e: { device: string }) => e.device === 'Others/1.0')).toBe(true);
    for (const bad of ['limit=0', 'limit=51', 'cursor=not%20an%20id']) await http().get(`/auth/security-events?${bad}`).set(bearer(again.accessToken)).expect(400);
    await http().get('/auth/security-events').expect(401);
  }, 60_000);
});
