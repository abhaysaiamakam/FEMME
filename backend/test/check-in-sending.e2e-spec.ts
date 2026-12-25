import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { EXPIRY_MS, CheckInSenderService } from '../src/modules/check-ins/check-in-sender.service.js';
import { NotificationDispatchService } from '../src/modules/notifications/notification-dispatch.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough } from './helpers/scratch-database.js';
import { emailsTo, waitForEmail } from './helpers/mailpit.js';

const HOUR = 3_600_000;
const CONDITION_NAME = 'Synthix-Zq condition';
const SUBJECT = 'Your FEMME check-in is ready';

/**
 * M8.3 stage B: what reaches her, and what does not. Time is simulated by telling the sender and the dispatcher when
 * "now" is; email goes only to the local test mail server. Synthetic data.
 */
describe('check-ins: sending (e2e, M8.3 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sender: CheckInSenderService;
  let dispatcher: NotificationDispatchService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const her = { userId: created.userId, email: created.email, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
    // quiet hours off unless a case turns them on
    await prisma.notificationSettings.upsert({ where: { userId: her.userId }, create: { userId: her.userId, quietEnabled: false }, update: { quietEnabled: false } });
    return her;
  };
  type Her = Awaited<ReturnType<typeof account>>;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    sender = app.get(CheckInSenderService);
    dispatcher = app.get(NotificationDispatchService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  const clock = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString().slice(11, 16);
  const schedule = async (her: Her, over: Record<string, unknown> = {}) => {
    const made = (await http().post('/check-in-schedules').set(her.auth).send({ kind: 'WELLBEING', frequency: 'DAILY', timeOfDay: clock(2), timezone: 'UTC', ...over }).expect(201)).body;
    const occurrence = await prisma.checkInOccurrence.findFirstOrThrow({ where: { scheduleId: made.id, status: 'PLANNED' }, orderBy: { scheduledFor: 'asc' } });
    return { id: made.id as string, occurrence, due: occurrence.scheduledFor };
  };
  const after = (due: Date, hours = 0) => new Date(due.getTime() + hours * HOUR);
  const row = (id: string) => prisma.checkInOccurrence.findUniqueOrThrow({ where: { id } });
  const notices = (occurrenceId: string) => prisma.notification.findMany({ where: { subjectRef: occurrenceId }, include: { deliveries: { orderBy: { channel: 'asc' } } }, orderBy: { createdAt: 'asc' } });
  const emailOn = (her: Her) => http().put('/health/profile/me/preferences/notifications').set(her.auth).send({ settings: [{ category: 'REMINDERS', channel: 'EMAIL', enabled: true }] }).expect(200);
  const quietAround = async (her: Her, when: Date) => {
    const local = (offset: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(when.getTime() + offset * HOUR));
    await prisma.userPreferences.upsert({ where: { userId: her.userId }, create: { userId: her.userId, timeZone: 'UTC', language: 'en' }, update: { timeZone: 'UTC' } });
    await prisma.notificationSettings.update({ where: { userId: her.userId }, data: { quietEnabled: true, quietStart: local(-3), quietEnd: local(3) } });
  };
  const run = async (now: Date) => {
    await sender.sendDue(now);
    await dispatcher.dispatch(now);
  };

  describe('what arrives', () => {
    it('nothing before its time; then a generic notice in the app, and no email unless she chose it', async () => {
      const her = await account();
      const { occurrence, due } = await schedule(her);
      const since = new Date();
      await run(after(due, -0.01));
      expect(await notices(occurrence.id)).toEqual([]);
      expect((await row(occurrence.id)).status).toBe('PLANNED');
      await run(due);
      expect(await row(occurrence.id)).toMatchObject({ status: 'SENT', reason: null });
      const [notice] = await notices(occurrence.id);
      expect(notice).toMatchObject({ userId: her.userId, type: 'checkin.due', category: 'REMINDERS' });
      expect(notice.deliveries.map((delivery) => `${delivery.channel}:${delivery.status}`)).toEqual(['IN_APP:SENT']);
      const shown = (await http().get('/notifications').set(her.auth).expect(200)).body.data[0];
      expect(shown.message.title).toBe(SUBJECT);
      expect(shown.subjectRef).toBe(occurrence.id);
      expect(await emailsTo(her.email, since)).not.toContain(SUBJECT);
    });

    it('says nothing about what the check-in is about, in what is stored, shown or sent', async () => {
      const her = await account();
      await emailOn(her);
      const conditionId = (await http().post('/health/conditions').set(her.auth).send({ name: CONDITION_NAME }).expect(201)).body.id as string;
      const { occurrence, due } = await schedule(her, { kind: 'CONDITION', conditionId });
      const since = new Date();
      await run(due);
      const [notice] = await notices(occurrence.id);
      expect(JSON.stringify(notice)).not.toMatch(new RegExp(`${CONDITION_NAME}|${conditionId}|CONDITION`, 'i'));
      const shown = (await http().get('/notifications').set(her.auth).expect(200)).body.data[0];
      expect(JSON.stringify(shown)).not.toMatch(new RegExp(`${CONDITION_NAME}|condition`, 'i'));
      const email = await waitForEmail(her.email, SUBJECT, since);
      expect(`${email.Text} ${email.HTML}`).not.toMatch(new RegExp(`${CONDITION_NAME}|condition|wellbeing|cycle`, 'i'));
    });

    it('a tracking reminder has its own generic wording and does not name what it tracks', async () => {
      const her = await account();
      const { occurrence, due } = await schedule(her, { kind: 'TRACKING', trackingKind: 'BASAL_TEMPERATURE' });
      await run(due);
      const [notice] = await notices(occurrence.id);
      expect(notice.type).toBe('checkin.tracking');
      const shown = (await http().get('/notifications').set(her.auth).expect(200)).body.data[0];
      expect(shown.message.title).toBe('You have a FEMME reminder');
      expect(JSON.stringify([notice, shown])).not.toMatch(/temperature|basal|BASAL/i);
    });

    it('is made once however often and however many at once it runs', async () => {
      const her = await account();
      const { occurrence, due } = await schedule(her);
      const results = await Promise.all([sender.sendDue(due), sender.sendDue(due), sender.sendDue(due)]);
      await sender.sendDue(due);
      expect(await notices(occurrence.id)).toHaveLength(1);
      expect((await row(occurrence.id)).status).toBe('SENT');
      expect(results.reduce((sum, result) => sum + (result.SENT ?? 0), 0)).toBeGreaterThanOrEqual(1);
    });

    it('is only ever for the schedule’s own owner', async () => {
      const her = await account();
      const other = await account();
      const { occurrence, due } = await schedule(her);
      await run(due);
      expect((await notices(occurrence.id)).map((notice) => notice.userId)).toEqual([her.userId]);
      expect((await http().get('/notifications').set(other.auth).expect(200)).body.data).toEqual([]);
    });

    it('never changes the schedule', async () => {
      const her = await account();
      const { id, due } = await schedule(her);
      const before = await prisma.checkInSchedule.findUniqueOrThrow({ where: { id } });
      await run(due);
      expect(await prisma.checkInSchedule.findUniqueOrThrow({ where: { id } })).toEqual(before);
    });
  });

  describe('her notification rules apply', () => {
    it('quiet hours move it to when they end, and never drop it', async () => {
      const her = await account();
      const { occurrence, due } = await schedule(her, { frequency: 'WEEKLY', daysOfWeek: [1, 2, 3, 4, 5, 6, 7] });
      await quietAround(her, due);
      await run(due);
      expect((await row(occurrence.id)).status).toBe('SENT');
      const [notice] = await notices(occurrence.id);
      expect(notice.dueAt.getTime() - due.getTime()).toBeGreaterThan(2 * HOUR);
      expect(notice.dueAt.getTime() - due.getTime()).toBeLessThanOrEqual(3 * HOUR + 60_000);
      // and it has not been delivered while it is held
      await dispatcher.dispatch(due);
      expect((await notices(occurrence.id))[0].deliveries.map((delivery) => delivery.status)).not.toContain('SENT');
      await dispatcher.dispatch(after(due, 3.1));
      expect((await notices(occurrence.id))[0].deliveries.map((delivery) => delivery.status)).toContain('SENT');
    });

    it('expires, recorded as such, when holding it back would make it later than it may be', async () => {
      const her = await account();
      const { occurrence, due } = await schedule(her);
      // a daily check-in 22 hours late has 2 hours left, and quiet hours last 3 more
      const late = after(due, 22);
      await quietAround(her, late);
      await run(late);
      expect(await row(occurrence.id)).toMatchObject({ status: 'EXPIRED', reason: 'TOO_LATE' });
      expect(await notices(occurrence.id)).toEqual([]);
    });

    it('is not sent after it has expired: 24 hours for daily, 72 for weekly', async () => {
      const her = await account();
      const daily = await schedule(her);
      const weekly = await schedule(her, { frequency: 'WEEKLY', daysOfWeek: [1, 2, 3, 4, 5, 6, 7] });
      expect([EXPIRY_MS.DAILY, EXPIRY_MS.WEEKLY]).toEqual([24 * HOUR, 72 * HOUR]);
      const late = after(daily.due, 25);
      await run(late);
      expect(await row(daily.occurrence.id)).toMatchObject({ status: 'EXPIRED', reason: 'TOO_LATE' });
      expect(await notices(daily.occurrence.id)).toEqual([]);
      expect((await row(weekly.occurrence.id)).status).toBe('SENT');
    });

    it('the daily limit holds back the rest to later, and an expired one is not made', async () => {
      const her = await account();
      await prisma.notificationSettings.update({ where: { userId: her.userId }, data: { dailyLimit: 1 } });
      const first = await schedule(her, { frequency: 'WEEKLY', daysOfWeek: [1, 2, 3, 4, 5, 6, 7] });
      const second = await schedule(her, { frequency: 'WEEKLY', daysOfWeek: [1, 2, 3, 4, 5, 6, 7] });
      const now = after(first.due, 0.5);
      await run(now);
      const [a] = await notices(first.occurrence.id);
      const [b] = await notices(second.occurrence.id);
      expect([a, b].filter(Boolean)).toHaveLength(2);
      // one is for now and the other is moved to a later day: both sent, none dropped
      expect(Math.max(a.dueAt.getTime(), b.dueAt.getTime()) - now.getTime()).toBeGreaterThan(HOUR);
      expect((await row(first.occurrence.id)).status).toBe('SENT');
      expect((await row(second.occurrence.id)).status).toBe('SENT');
    });

    it('a late one expires whatever she has paused: lateness is checked first', async () => {
      const her = await account();
      const { occurrence, due } = await schedule(her);
      await prisma.notificationCategoryControl.create({ data: { userId: her.userId, category: 'REMINDERS', paused: true } });
      await run(after(due, 25));
      expect(await row(occurrence.id)).toMatchObject({ status: 'EXPIRED', reason: 'TOO_LATE' });
    });

    it('records one as sent when its notice was already made, and makes no second', async () => {
      const her = await account();
      const { occurrence, due } = await schedule(her);
      await prisma.notification.create({ data: { userId: her.userId, category: 'REMINDERS', type: 'checkin.due', subjectRef: occurrence.id, dedupeKey: `checkin.due:${occurrence.id}:`, templateVersion: 1, dueAt: due } });
      await run(due);
      expect((await row(occurrence.id)).status).toBe('SENT');
      expect(await notices(occurrence.id)).toHaveLength(1);
    });

    it('a paused category records it as held, with the reason, and makes no notification', async () => {
      const her = await account();
      const { occurrence, due } = await schedule(her);
      await prisma.notificationCategoryControl.create({ data: { userId: her.userId, category: 'REMINDERS', paused: true } });
      await run(due);
      expect(await row(occurrence.id)).toMatchObject({ status: 'SUPPRESSED', reason: 'PAUSED' });
      expect(await notices(occurrence.id)).toEqual([]);
    });

    it('a short snooze moves it to when the snooze ends; one that outlasts it expires it', async () => {
      const her = await account();
      const weekly = { frequency: 'WEEKLY', daysOfWeek: [1, 2, 3, 4, 5, 6, 7] };
      const short = await schedule(her, weekly);
      await prisma.notificationCategoryControl.create({ data: { userId: her.userId, category: 'REMINDERS', snoozedUntil: after(short.due, 2) } });
      await run(short.due);
      const [notice] = await notices(short.occurrence.id);
      expect(Math.abs(notice.dueAt.getTime() - after(short.due, 2).getTime())).toBeLessThan(60_000);
      const daily = await schedule(her);
      await prisma.notificationCategoryControl.update({ where: { userId_category: { userId: her.userId, category: 'REMINDERS' } }, data: { snoozedUntil: after(daily.due, 30) } });
      await run(daily.due);
      expect(await row(daily.occurrence.id)).toMatchObject({ status: 'EXPIRED', reason: 'TOO_LATE' });
    });

    it('with no channel chosen it is held, with the reason', async () => {
      const her = await account();
      const { occurrence, due } = await schedule(her);
      await http().put('/health/profile/me/preferences/notifications').set(her.auth).send({ settings: [{ category: 'REMINDERS', channel: 'IN_APP', enabled: false }] }).expect(200);
      await run(due);
      expect(await row(occurrence.id)).toMatchObject({ status: 'SUPPRESSED', reason: 'NO_CHANNEL' });
    });
  });

  describe('it is checked again when it is sent', () => {
    it('nothing is sent for an account that has been deactivated since', async () => {
      const her = await account();
      const { occurrence, due } = await schedule(her);
      await prisma.user.update({ where: { id: her.userId }, data: { status: 'DEACTIVATED' } });
      await run(due);
      expect(await row(occurrence.id)).toMatchObject({ status: 'CANCELLED', reason: 'NO_LONGER_WANTED' });
      expect(await notices(occurrence.id)).toEqual([]);
    });

    it('nothing is sent for a time the schedule no longer has', async () => {
      const her = await account();
      // Relative, not a fixed hour: a fixed 09:00 left an occurrence that later tests sent when run before it (TD-120).
      const { id } = await schedule(her, { timeOfDay: clock(12) });
      const stray = await prisma.checkInOccurrence.create({ data: { scheduleId: id, userId: her.userId, scheduledFor: new Date(Date.now() - 2 * HOUR + 7 * 60_000) } });
      await run(new Date());
      expect(await row(stray.id)).toMatchObject({ status: 'CANCELLED', reason: 'NO_LONGER_WANTED' });
      expect(await notices(stray.id)).toEqual([]);
    });

    it('a switched-off schedule sends nothing, because its occurrences were cancelled at once', async () => {
      const her = await account();
      const { id, occurrence, due } = await schedule(her);
      await http().patch(`/check-in-schedules/${id}`).set(her.auth).send({ expectedVersion: 1, enabled: false }).expect(200);
      await run(due);
      expect((await row(occurrence.id)).status).toBe('CANCELLED');
      expect(await notices(occurrence.id)).toEqual([]);
    });

    it('a condition check-in sends nothing once its condition is deleted', async () => {
      const her = await account();
      const conditionId = (await http().post('/health/conditions').set(her.auth).send({ name: CONDITION_NAME }).expect(201)).body.id as string;
      const { occurrence, due } = await schedule(her, { kind: 'CONDITION', conditionId });
      await http().delete(`/health/conditions/${conditionId}`).set(her.auth).expect(200);
      await run(due);
      expect(await notices(occurrence.id)).toEqual([]);
      expect(['CANCELLED']).toContain((await row(occurrence.id)).status);
    });

    it('does not run for an occurrence that has already been dealt with', async () => {
      const her = await account();
      const { occurrence, due } = await schedule(her);
      await run(due);
      const before = await notices(occurrence.id);
      expect(await sender.sendDue(after(due, 1))).toEqual({});
      expect(await notices(occurrence.id)).toEqual(before);
    });
  });

  it('the migration holds, and rolls back by turning sent, expired and held into cancelled', async () => {
    const db = await createScratchDatabase('femme_m83b_migration');
    try {
      expect(migrateDeploy(db.url).ok).toBe(true);
      await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@synthetic.test','x','ACTIVE',NOW())`);
      await db.exec(`INSERT INTO "CheckInSchedule" ("id","userId","kind","frequency","daysOfWeek","timeOfDay","timezone","startsOn","updatedAt") VALUES ('c1','u1','WELLBEING','DAILY','{}','08:00','UTC','2026-01-01',NOW())`);
      for (const [id, status] of [['o1', 'SENT'], ['o2', 'EXPIRED'], ['o3', 'SUPPRESSED'], ['o4', 'PLANNED']]) {
        await db.exec(`INSERT INTO "CheckInOccurrence" ("id","userId","scheduleId","scheduledFor","status","reason","updatedAt") VALUES ('${id}','u1','c1','2026-03-0${id.slice(1)}T08:00:00Z','${status}','${status === 'PLANNED' ? '' : 'X'}',NOW())`.replace("'',NOW()", "NULL,NOW()"));
      }
      await rollbackThrough(db, '20261209080000_check_in_sending');
      expect((await db.query<{ id: string; status: string }>(`SELECT "id","status"::text FROM "CheckInOccurrence" ORDER BY "id"`)).map((r) => `${r.id}:${r.status}`)).toEqual(['o1:CANCELLED', 'o2:CANCELLED', 'o3:CANCELLED', 'o4:PLANNED']);
      expect(await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name='CheckInOccurrence' AND column_name='reason'`)).toHaveLength(0);
      const again = migrateDeploy(db.url);
      expect(again.ok, again.output).toBe(true);
    } finally {
      await db.drop();
    }
  }, 240_000);
});
