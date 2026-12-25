import { randomUUID } from 'node:crypto';

import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { EmailService } from '../src/modules/email/email.service.js';
import { DISPATCH_BATCH, LEASE_MS, NotificationDispatchService, RETRY_DELAYS_MS } from '../src/modules/notifications/notification-dispatch.service.js';
import { NOTIFICATION_QUEUE } from '../src/modules/notifications/notification-dispatch.processor.js';
import { NotificationsService, type NotificationRequest } from '../src/modules/notifications/notifications.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { emailsTo, waitForEmail } from './helpers/mailpit.js';

/**
 * M8.1 stage B (NOT-001/015, NOT-010, NOT-011, PRO-020, IDN-104): what is actually sent, and every rule checked again at
 * the moment of sending. Mail goes to the local test mail server only. Notices are planned years ahead so that the
 * application's own scheduled pass never takes them.
 */
const NOON = new Date('2031-01-07T10:00:00Z');
const later = (ms: number, from = NOON) => new Date(from.getTime() + ms);
const SECURITY = { category: 'SECURITY' as const, type: 'security.new-device' };

describe('notification sending (e2e, M8.1 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const planner = () => app.get(NotificationsService);
  const dispatcher = () => app.get(NotificationDispatchService);

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, email: created.email, password: created.password, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const emailOn = (her: Her) => http().put('/health/profile/me/preferences/notifications').set(her.auth).send({ settings: [{ category: 'REMINDERS', channel: 'EMAIL', enabled: true }] }).expect(200);
  const plan = async (her: Her, over: Partial<NotificationRequest> = {}, now = NOON) =>
    ((await planner().plan({ userId: her.userId, type: 'security.new-device', category: 'REMINDERS', templateVersion: 1, subjectRef: randomUUID(), ...over }, now)) as { id: string }).id;
  const states = async (id: string) =>
    Object.fromEntries((await prisma.notificationDelivery.findMany({ where: { notificationId: id } })).map((d) => [d.channel, `${d.status}${d.failureCode ? `:${d.failureCode}` : ''}`]));
  const delivery = (id: string, channel: 'EMAIL' | 'IN_APP' = 'EMAIL') => prisma.notificationDelivery.findUniqueOrThrow({ where: { notificationId_channel: { notificationId: id, channel } } });
  /** Runs passes until nothing is due, as the scheduled job would over time. */
  const run = async (now: Date) => {
    for (let pass = 0; pass < 20; pass += 1) if (!Object.keys(await dispatcher().dispatch(now)).length) return;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('sends a security notice by email and in-app, with the template wording only', async () => {
    const her = await account();
    const since = new Date(Date.now() - 1_000);
    const id = await plan(her, SECURITY);
    await run(NOON);
    expect(await states(id)).toEqual({ EMAIL: 'SENT', IN_APP: 'SENT' });
    const mail = await waitForEmail(her.email, 'New sign-in to your FEMME account', since);
    expect(mail.Text).toContain('7 January 2031 at 15:30 (Asia/Kolkata)');
    expect(mail.Text).toContain('reset your password');
    expect(mail.Text).not.toContain(id);
    const [row] = (await http().get('/notifications').set(her.auth).expect(200)).body.data;
    expect(row.message.title).toBe('New sign-in to your FEMME account');
    expect(row.deliveries.every((d: { sentAt: string }) => d.sentAt === NOON.toISOString())).toBe(true);
    await run(later(86_400_000));
    expect((await emailsTo(her.email, since)).filter((subject) => subject === 'New sign-in to your FEMME account')).toHaveLength(1);
  });

  it('sends nothing before it is due, and once with many workers at the same moment', async () => {
    const her = await account();
    const send = vi.spyOn(app.get(EmailService), 'sendNotificationEmail').mockResolvedValue();
    await emailOn(her);
    const id = await plan(her);
    await run(later(-60_000));
    expect(await states(id)).toEqual({ EMAIL: 'SCHEDULED', IN_APP: 'SCHEDULED' });
    await Promise.all(Array.from({ length: 5 }, () => dispatcher().dispatch(NOON)));
    expect(send.mock.calls.filter(([to]) => to === her.email)).toHaveLength(1);
    expect(await states(id)).toEqual({ EMAIL: 'SENT', IN_APP: 'SENT' });
    send.mockRestore();
  });

  it('checks every rule again at sending: opted out, paused, dismissed', async () => {
    const her = await account();
    await emailOn(her);
    const optedOut = await plan(her);
    await http().put('/health/profile/me/preferences/notifications').set(her.auth).send({ settings: [{ category: 'REMINDERS', channel: 'EMAIL', enabled: false }] }).expect(200);
    await run(NOON);
    expect(await states(optedOut)).toEqual({ EMAIL: 'SUPPRESSED:OPTED_OUT', IN_APP: 'SENT' });
    await emailOn(her);
    const paused = await plan(her);
    await http().put('/notifications/categories/REMINDERS').set(her.auth).send({ paused: true }).expect(200);
    const security = await plan(her, SECURITY);
    await run(NOON);
    expect(await states(paused)).toEqual({ EMAIL: 'SUPPRESSED:PAUSED', IN_APP: 'SUPPRESSED:PAUSED' });
    expect(await states(security)).toEqual({ EMAIL: 'SENT', IN_APP: 'SENT' });
    await http().put('/notifications/categories/REMINDERS').set(her.auth).send({ paused: false }).expect(200);
    const dismissed = await plan(her);
    await http().post(`/notifications/${dismissed}/dismiss`).set(her.auth).expect(200);
    await run(NOON);
    expect(await states(dismissed)).toEqual({ EMAIL: 'SUPPRESSED:DISMISSED', IN_APP: 'SUPPRESSED:DISMISSED' });
  });

  it('waits when she snoozed or changed her quiet hours after it was planned', async () => {
    const her = await account();
    const snoozed = await plan(her);
    await http().put('/notifications/categories/REMINDERS').set(her.auth).send({ snoozedUntil: later(3 * 3_600_000).toISOString() }).expect(200);
    await run(NOON);
    expect((await delivery(snoozed, 'IN_APP')).nextAttemptAt).toEqual(later(3 * 3_600_000));
    await run(later(3 * 3_600_000));
    expect(await states(snoozed)).toEqual({ IN_APP: 'SENT' });

    await http().put('/notifications/categories/REMINDERS').set(her.auth).send({ snoozedUntil: null }).expect(200);
    const quieted = await plan(her);
    await http().put('/notifications/settings').set(her.auth).send({ quietHours: { start: '15:00', end: '17:00' } }).expect(200);
    await run(NOON); // 15:30 hers
    expect((await delivery(quieted, 'IN_APP')).nextAttemptAt).toEqual(new Date('2031-01-07T11:30:00Z'));
    expect((await states(quieted)).IN_APP).toBe('SCHEDULED');
  });

  it('retries a failed email with growing waits, then gives up and says so', async () => {
    const her = await account();
    const send = vi.spyOn(app.get(EmailService), 'sendNotificationEmail').mockImplementation(async (to) => {
      if (to === her.email) throw new Error('mail server down');
    });
    const id = await plan(her, SECURITY);
    let now = NOON;
    for (const [attempt, wait] of RETRY_DELAYS_MS.entries()) {
      await run(now);
      const row = await delivery(id);
      expect([row.status, row.attempts, row.nextAttemptAt]).toEqual(['SCHEDULED', attempt + 1, later(wait, now)]);
      await run(later(wait - 1_000, now));
      expect((await delivery(id)).attempts).toBe(attempt + 1);
      now = later(wait, now);
    }
    await run(now);
    expect(await states(id)).toEqual({ EMAIL: 'FAILED:DELIVERY_FAILED', IN_APP: 'SENT' });
    expect((await delivery(id)).attempts).toBe(RETRY_DELAYS_MS.length + 1);
    expect(send.mock.calls.filter(([to]) => to === her.email)).toHaveLength(RETRY_DELAYS_MS.length + 1);
    send.mockRestore();
  });

  it('takes up again what a worker claimed and never finished, only after its lease', async () => {
    const her = await account();
    const id = await plan(her, SECURITY);
    const claim = (dispatcher() as unknown as { claim(now: Date): Promise<Array<{ userId: string }>> }).claim.bind(dispatcher());
    expect((await claim(NOON)).filter((row) => row.userId === her.userId)).toHaveLength(2);
    await run(later(LEASE_MS - 1_000));
    expect(await states(id)).toEqual({ EMAIL: 'SCHEDULED', IN_APP: 'SCHEDULED' });
    await run(later(LEASE_MS));
    expect(await states(id)).toEqual({ EMAIL: 'SENT', IN_APP: 'SENT' });
  });

  it('fails a notification that has no template, without sending anything', async () => {
    const her = await account();
    const id = await plan(her, { ...SECURITY, type: 'synthetic.unknown' });
    await run(NOON);
    expect(await states(id)).toEqual({ EMAIL: 'FAILED:NO_TEMPLATE', IN_APP: 'SENT' });
    const [row] = (await http().get('/notifications').set(her.auth).expect(200)).body.data;
    expect(row.message).toBeNull();
  });

  it('sends nothing to a paused or suspended account, and nothing later when she returns (IDN-104)', async () => {
    const her = await account();
    const suspended = await account();
    const send = vi.spyOn(app.get(EmailService), 'sendNotificationEmail').mockResolvedValue();
    const queued = await plan(her, SECURITY);
    const other = await plan(suspended, SECURITY);
    await http().post('/account/deactivate').set(her.auth).send({ password: her.password }).expect(200);
    // suppressed at the moment she paused, not only when the pass comes
    expect(await states(queued)).toEqual({ EMAIL: 'SUPPRESSED:ACCOUNT_INACTIVE', IN_APP: 'SUPPRESSED:ACCOUNT_INACTIVE' });
    await prisma.user.update({ where: { id: her.userId }, data: { status: 'ACTIVE' } });
    await prisma.user.update({ where: { id: suspended.userId }, data: { status: 'SUSPENDED' } });
    await run(NOON);
    expect(send.mock.calls.filter(([to]) => to === her.email || to === suspended.email)).toEqual([]);
    expect(await states(other)).toEqual({ EMAIL: 'SUPPRESSED:ACCOUNT_INACTIVE', IN_APP: 'SUPPRESSED:ACCOUNT_INACTIVE' });
    send.mockRestore();
  });

  it('sends security notices first, and clears a backlog larger than one batch in one pass', async () => {
    const crowd = await account();
    const her = await account();
    const when = new Date('2031-01-07T08:00:00Z');
    const backlog = DISPATCH_BATCH * 2 + 20;
    const id = (n: number) => `bl-${crowd.userId}-${n}`;
    await prisma.notification.createMany({ data: Array.from({ length: backlog }, (_, n) => ({ id: id(n), userId: crowd.userId, category: 'REMINDERS' as const, type: 'synthetic.reminder', subjectRef: 's', dedupeKey: `k${n}`, templateVersion: 1, dueAt: when, createdAt: when })) });
    await prisma.notificationDelivery.createMany({ data: Array.from({ length: backlog }, (_, n) => ({ notificationId: id(n), userId: crowd.userId, channel: 'IN_APP' as const, nextAttemptAt: when })) });
    // due two hours after all of those
    const security = await plan(her, SECURITY);
    const waiting = () => prisma.notificationDelivery.count({ where: { userId: crowd.userId, status: 'SCHEDULED' } });
    const claim = (dispatcher() as unknown as { claim(now: Date): Promise<Array<{ category: string; userId: string }>> }).claim.bind(dispatcher());
    const first = await claim(NOON);
    expect(first).toHaveLength(DISPATCH_BATCH);
    expect(first.filter((row) => row.userId === her.userId)).toHaveLength(2);
    // what was claimed above waits out its lease; one pass then takes everything else and, later, those
    await dispatcher().dispatch(NOON);
    expect(await waiting()).toBeLessThan(DISPATCH_BATCH);
    await dispatcher().dispatch(later(LEASE_MS));
    expect(await waiting()).toBe(0);
    expect(await states(security)).toEqual({ EMAIL: 'SENT', IN_APP: 'SENT' });
  }, 60_000);

  it('runs every minute', async () => {
    const schedulers = await app.get<Queue>(getQueueToken(NOTIFICATION_QUEUE)).getJobSchedulers();
    expect(schedulers.map((s) => [s.key, Number(s.every)])).toEqual([['dispatch', 60_000]]);
  });
});
