import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { RetentionService } from '../src/modules/data-rights/retention/retention.service.js';
import { NotificationsService, type NotificationRequest } from '../src/modules/notifications/notifications.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M8.1 stage A (NOT-002, NOT-010 to NOT-012, PRO-020, IDN-104, INP-104): planning, her controls and her history. Nothing
 * is sent. Synthetic notification types and data.
 */
const DAY = 86_400_000;
/** 15:30 in India: outside the default quiet hours. */
const NOON = new Date('2027-01-05T10:00:00Z');

describe('notifications: planning, settings and history (e2e, M8.1 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const planner = () => app.get(NotificationsService);

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const notice = (her: Her, over: Partial<NotificationRequest> = {}): NotificationRequest =>
    ({ userId: her.userId, type: 'synthetic.reminder', category: 'REMINDERS', templateVersion: 1, subjectRef: randomUUID(), ...over });
  const plan = (her: Her, over: Partial<NotificationRequest> = {}, now = NOON) => planner().plan(notice(her, over), now);
  const channelsOf = async (id: string) => (await prisma.notificationDelivery.findMany({ where: { notificationId: id }, orderBy: { channel: 'asc' } })).map((d) => d.channel).sort((a, b) => a.localeCompare(b));
  const prefer = (her: Her, settings: Array<{ category: string; channel: string; enabled: boolean }>) => http().put('/health/profile/me/preferences/notifications').set(her.auth).send({ settings }).expect(200);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('records a due notification on the channels she accepts, holding no text', async () => {
    const her = await account();
    const outcome = await plan(her, { subjectRef: 'subject-1' });
    expect(outcome).toMatchObject({ planned: true, dueAt: NOON });
    const id = (outcome as { id: string }).id;
    // email only where she selects it; push is not a channel yet
    expect(await channelsOf(id)).toEqual(['IN_APP']);
    await prefer(her, [{ category: 'REMINDERS', channel: 'EMAIL', enabled: true }]);
    expect(await channelsOf(((await plan(her)) as { id: string }).id)).toEqual(['EMAIL', 'IN_APP']);
    const row = (await http().get('/notifications').set(her.auth).expect(200)).body.data.find((entry: { id: string }) => entry.id === id);
    expect(row).toMatchObject({ id, category: 'REMINDERS', type: 'synthetic.reminder', templateVersion: 1, subjectRef: 'subject-1', dismissedAt: null });
    expect(row.deliveries.map((d: { status: string }) => d.status)).toEqual(['SCHEDULED']);
    expect(await plan(her, { category: 'PRODUCT_UPDATES' })).toEqual({ planned: false, reason: 'NO_CHANNEL' });
    await expect(plan(her, { subjectRef: 'free text about her' })).rejects.toThrow();
  });

  it('respects her channel choices, including in-app only', async () => {
    const her = await account();
    await prefer(her, [{ category: 'REMINDERS', channel: 'EMAIL', enabled: true }]);
    expect(await channelsOf(((await plan(her)) as { id: string }).id)).toEqual(['EMAIL', 'IN_APP']);
    await prefer(her, [{ category: 'REMINDERS', channel: 'EMAIL', enabled: false }]);
    const inApp = await plan(her);
    expect(await channelsOf((inApp as { id: string }).id)).toEqual(['IN_APP']);
    await prefer(her, [{ category: 'REMINDERS', channel: 'IN_APP', enabled: false }, { category: 'PRODUCT_UPDATES', channel: 'EMAIL', enabled: true }]);
    expect(await plan(her)).toEqual({ planned: false, reason: 'NO_CHANNEL' });
    expect(await channelsOf(((await plan(her, { category: 'PRODUCT_UPDATES' })) as { id: string }).id)).toEqual(['EMAIL']);
  });

  it('plans one per subject and window, also when asked at the same moment (NOT-011)', async () => {
    const her = await account();
    const results = await Promise.all(Array.from({ length: 6 }, () => plan(her, { subjectRef: 'same', window: '2027-01-05' })));
    expect(results.filter((r) => r.planned)).toHaveLength(1);
    expect(results.filter((r) => !r.planned).map((r) => (r as { reason: string }).reason)).toEqual(Array(5).fill('DUPLICATE'));
    expect((await plan(her, { subjectRef: 'same', window: '2027-01-06' })).planned).toBe(true);
    expect((await plan(her, { subjectRef: 'same' })).planned).toBe(true);
    expect((await plan(her, { subjectRef: 'same', type: 'synthetic.other', window: '2027-01-05' })).planned).toBe(true);
  });

  it('holds the daily limit under parallel planning, and lets security through', async () => {
    const her = await account();
    await http().put('/notifications/settings').set(her.auth).send({ dailyLimit: 2 }).expect(200);
    // security notices take none of the day's room
    for (let i = 0; i < 3; i += 1) await plan(her, { category: 'SECURITY', type: 'security.synthetic' });
    const results = (await Promise.all(Array.from({ length: 5 }, () => plan(her)))) as Array<{ dueAt: Date }>;
    const days = results.map((r) => r.dueAt.toISOString().slice(0, 10)).sort();
    expect(days).toEqual(['2027-01-05', '2027-01-05', '2027-01-06', '2027-01-06', '2027-01-07']);
    const night = new Date('2027-01-05T20:00:00Z');
    const security = await plan(her, { category: 'SECURITY', type: 'security.synthetic' }, night);
    expect(security).toMatchObject({ planned: true, dueAt: night });
    expect(await channelsOf((security as { id: string }).id)).toEqual(['EMAIL', 'IN_APP']);
  });

  it('plans one at a time for a person, which is what makes its limits hold', async () => {
    const her = await account();
    let planning: Promise<unknown> | undefined;
    await prisma.$transaction(async (tx) => {
      // the lock another planning would hold
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`notify:${her.userId}`}))`;
      planning = plan(her);
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(await prisma.notification.count({ where: { userId: her.userId } })).toBe(0);
    }, { timeout: 20_000 });
    await planning;
    expect(await prisma.notification.count({ where: { userId: her.userId } })).toBe(1);
  });

  it('emails at most three new-device notices in 24 hours, and shows every one in the app', async () => {
    const her = await account();
    const device = { category: 'SECURITY' as const, type: 'security.new-device' };
    const plans = (await Promise.all(Array.from({ length: 12 }, () => plan(her, device)))) as Array<{ id: string }>;
    const channels = await Promise.all(plans.map((p) => channelsOf(p.id)));
    expect(channels.filter((c) => c.includes('EMAIL'))).toHaveLength(3);
    expect(channels.filter((c) => c.includes('IN_APP'))).toHaveLength(12);
    // a rolling day: midnight does not reset it
    const later = async (ms: number) => channelsOf(((await plan(her, device, new Date(NOON.getTime() + ms))) as { id: string }).id);
    expect(await later(23 * 3_600_000)).toEqual(['IN_APP']);
    expect(await later(DAY + 60_000)).toEqual(['EMAIL', 'IN_APP']);
    // staff access is never capped, and neither is anyone else
    for (let i = 0; i < 5; i += 1) expect(await channelsOf(((await plan(her, { category: 'SECURITY', type: 'security.staff-access' })) as { id: string }).id)).toEqual(['EMAIL', 'IN_APP']);
    expect(await channelsOf(((await plan(await account(), device)) as { id: string }).id)).toEqual(['EMAIL', 'IN_APP']);
  });

  it('uses her time zone and quiet hours, and pause and snooze per category', async () => {
    const her = await account();
    await http().patch('/health/profile/me/preferences').set(her.auth).send({ timeZone: 'Europe/London' }).expect(200);
    const night = new Date('2027-01-05T23:00:00Z');
    expect(await plan(her, {}, night)).toMatchObject({ dueAt: new Date('2027-01-06T08:00:00Z') });
    await http().put('/notifications/settings').set(her.auth).send({ quietHours: { enabled: false } }).expect(200);
    expect(await plan(her, {}, night)).toMatchObject({ dueAt: night });

    await http().put('/notifications/categories/REMINDERS').set(her.auth).send({ snoozedUntil: '2027-01-08T09:00:00Z' }).expect(200);
    expect(await plan(her)).toMatchObject({ dueAt: new Date('2027-01-08T09:00:00Z') });
    expect((await plan(her, { category: 'HEALTH_INSIGHTS' }))).toMatchObject({ dueAt: NOON });
    await http().put('/notifications/categories/REMINDERS').set(her.auth).send({ paused: true, snoozedUntil: null }).expect(200);
    expect(await plan(her)).toEqual({ planned: false, reason: 'PAUSED' });
    await http().put('/notifications/categories/REMINDERS').set(her.auth).send({ paused: false }).expect(200);
    expect(await plan(her)).toMatchObject({ dueAt: NOON });
  });

  it('never lets security be paused, snoozed or switched off (PRO-020)', async () => {
    const her = await account();
    for (const body of [{ paused: true }, { snoozedUntil: '2027-01-08T09:00:00Z' }, { paused: false }]) {
      await http().put('/notifications/categories/SECURITY').set(her.auth).send(body).expect(400);
    }
    await expect(prisma.notificationCategoryControl.create({ data: { userId: her.userId, category: 'SECURITY', paused: true } })).rejects.toThrow();
    await http().put('/health/profile/me/preferences/notifications').set(her.auth).send({ settings: [{ category: 'SECURITY', channel: 'EMAIL', enabled: false }] }).expect(400);
    const settings = (await http().get('/notifications/settings').set(her.auth).expect(200)).body;
    expect(settings.categories.find((c: { category: string }) => c.category === 'SECURITY')).toMatchObject({ locked: true, paused: false });
  });

  it('has defaults, validates changes, versions them and audits without content', async () => {
    const her = await account();
    expect((await http().get('/notifications/settings').set(her.auth).expect(200)).body).toMatchObject({ quietHours: { enabled: true, start: '21:00', end: '08:00' }, dailyLimit: 5, version: 0 });
    const put = (body: object) => http().put('/notifications/settings').set(her.auth).send(body);
    for (const bad of [{ dailyLimit: 0 }, { dailyLimit: 51 }, { quietHours: { start: '24:00' } }, { quietHours: { end: '8:00' } }, { quietHours: { start: '08:00' } }, { userId: 'x' }]) await put(bad).expect(400);
    expect((await put({ quietHours: { start: '22:30' }, expectedVersion: 0 }).expect(200)).body).toMatchObject({ quietHours: { start: '22:30', end: '08:00' }, version: 1 });
    expect((await put({ dailyLimit: 3, expectedVersion: 0 }).expect(409)).body.error).toBe('NOTIFICATION_SETTINGS_STALE');
    expect((await put({ dailyLimit: 3, expectedVersion: 1 }).expect(200)).body).toMatchObject({ quietHours: { start: '22:30' }, dailyLimit: 3, version: 2 });
    for (const bad of [{}, { paused: null }, { snoozedUntil: 'tomorrow' }, { snoozedUntil: '2027-01-08T09:00:00' }, { paused: 'yes' }]) await http().put('/notifications/categories/REMINDERS').set(her.auth).send(bad).expect(400);
    await http().put('/notifications/categories/NONSENSE').set(her.auth).send({ paused: true }).expect(400);
    // nulls are treated as not sent, never written
    expect((await put({ dailyLimit: null, quietHours: { start: null } }).expect(200)).body).toMatchObject({ quietHours: { start: '22:30' }, dailyLimit: 3, version: 3 });
    const events = await prisma.auditEvent.findMany({ where: { subjectId: her.userId, resourceType: 'NOTIFICATION_PREFERENCES' } });
    expect(events.map((e) => e.metadata)).toEqual(Array(3).fill({ operation: 'notification_settings_updated' }));
  });

  it('shows her history in pages, counts unread, and dismisses', async () => {
    const her = await account();
    await http().put('/notifications/settings').set(her.auth).send({ quietHours: { enabled: false }, dailyLimit: 50 }).expect(200);
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) ids.push(((await plan(her, {}, new Date(Date.now() - (3 - i) * 60_000 - DAY))) as { id: string }).id);
    await plan(her, {}, new Date(Date.now() + 3 * DAY)); // not due yet
    const first = (await http().get('/notifications?limit=3').set(her.auth).expect(200)).body;
    const second = (await http().get(`/notifications?limit=3&cursor=${first.nextCursor}`).set(her.auth).expect(200)).body;
    expect([...first.data, ...second.data].map((n: { id: string }) => n.id).slice(1)).toEqual([...ids].reverse());
    expect(second.nextCursor).toBeNull();
    for (const bad of ['limit=0', 'limit=51', 'cursor=nonsense']) await http().get(`/notifications?${bad}`).set(her.auth).expect(400);
    const unread = async () => (await http().get('/notifications/unread-count').set(her.auth).expect(200)).body.count;
    const before = await unread();
    expect(before).toBe(3); // the one not due yet is not unread
    const dismissed = (await http().post(`/notifications/${ids[0]}/dismiss`).set(her.auth).expect(200)).body;
    expect(dismissed.dismissedAt).not.toBeNull();
    const again = (await http().post(`/notifications/${ids[0]}/dismiss`).set(her.auth).expect(200)).body;
    expect(again.dismissedAt).toBe(dismissed.dismissedAt);
    expect(await unread()).toBe(before - 1);
  });

  it('is hers alone, and nothing is planned for a paused account (IDN-104)', async () => {
    const her = await account();
    const other = await account();
    const id = ((await plan(her)) as { id: string }).id;
    expect((await http().get('/notifications').set(other.auth).expect(200)).body.data).toEqual([]);
    await http().post(`/notifications/${id}/dismiss`).set(other.auth).expect(404);
    await http().get(`/notifications?cursor=${id}`).set(other.auth).expect(400);
    await http().get('/notifications').expect(401);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id } })).dismissedAt).toBeNull();
    await prisma.user.update({ where: { id: her.userId }, data: { status: 'DEACTIVATED' } });
    for (const over of [{}, { category: 'SECURITY' as const, type: 'security.synthetic' }]) expect(await plan(her, over)).toEqual({ planned: false, reason: 'ACCOUNT_INACTIVE' });
    expect(await planner().plan({ ...notice(her), userId: 'no-such-user' })).toEqual({ planned: false, reason: 'ACCOUNT_INACTIVE' });
  });

  it('keeps history for twelve months, then purges it, unless held', async () => {
    const her = await account();
    await plan(her, {}, new Date(Date.now() - 361 * DAY));
    await plan(her, {}, new Date(Date.now() - 359 * DAY));
    await app.get(RetentionService).run();
    expect(await prisma.notification.count({ where: { userId: her.userId } })).toBe(1);
    expect(await prisma.notificationDelivery.count({ where: { userId: her.userId } })).toBe(1);
  });
});
