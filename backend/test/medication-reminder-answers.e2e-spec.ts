import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ReminderMissedService } from '../src/modules/medication-reminders/reminder-missed.service.js';
import { ReminderSenderService } from '../src/modules/medication-reminders/reminder-sender.service.js';
import { NotificationDispatchService } from '../src/modules/notifications/notification-dispatch.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough } from './helpers/scratch-database.js';

const HOUR = 3_600_000;

/** M8.2 stage C: her answer, optional "missed" records, and history. Synthetic data. */
describe('medication reminders: answers and history (e2e, M8.2 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sender: ReminderSenderService;
  let missed: ReminderMissedService;
  let dispatcher: NotificationDispatchService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const her = { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
    await prisma.notificationSettings.upsert({ where: { userId: her.userId }, create: { userId: her.userId, quietEnabled: false }, update: { quietEnabled: false } });
    return her;
  };
  type Her = Awaited<ReturnType<typeof account>>;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    sender = app.get(ReminderSenderService);
    missed = app.get(ReminderMissedService);
    dispatcher = app.get(NotificationDispatchService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  const set = (her: Her, medicationId: string, over: Record<string, unknown> = {}) =>
    http().put(`/health/medications/${medicationId}/reminders`).set(her.auth).send({ enabled: true, leadMinutes: 0, ...over });
  /**
   * A sent reminder whose scheduled time has just passed: the schedule's time of day is a few minutes ago, and the
   * reminder row is written for exactly that time, as the planner would have a day earlier.
   */
  const sent = async (options: { recordMissed?: boolean; minutesAgo?: number } = {}) => {
    const her = await account();
    const medicationId = (await http().post('/health/medications').set(her.auth).send({ name: 'Synthetic medicine' }).expect(201)).body.id as string;
    const scheduledFor = new Date(Math.floor((Date.now() - (options.minutesAgo ?? 10) * 60_000) / 60_000) * 60_000);
    const schedule = (
      await http()
        .post(`/health/medications/${medicationId}/schedules`)
        .set(her.auth)
        .send({ frequencyType: 'DAILY', timesOfDay: [scheduledFor.toISOString().slice(11, 16)], startsAt: new Date(Date.now() - 96 * HOUR).toISOString(), timezone: 'UTC' })
        .expect(201)
    ).body;
    await set(her, medicationId, options.recordMissed ? { recordMissed: true, missedAfterHours: 1 } : {}).expect(200);
    // as if she had switched it on before this dose time
    if (options.recordMissed) await prisma.medicationReminderSetting.update({ where: { medicationId }, data: { recordMissedSince: new Date(scheduledFor.getTime() - HOUR) } });
    const reminder = await prisma.medicationReminder.create({ data: { userId: her.userId, medicationId, scheduleId: schedule.id, scheduledFor, remindAt: scheduledFor } });
    await sender.sendDue(scheduledFor);
    await dispatcher.dispatch(scheduledFor);
    expect((await row(reminder.id)).status).toBe('SENT');
    return { her, medicationId, scheduleId: schedule.id as string, reminder, scheduledFor };
  };
  const row = (id: string) => prisma.medicationReminder.findUniqueOrThrow({ where: { id } });
  const answer = (her: Her, id: string, body: Record<string, unknown>) => http().post(`/health/medication-reminders/${id}/answer`).set(her.auth).send(body);
  const logs = (scheduleId: string) => prisma.medicationDoseLog.findMany({ where: { scheduleId } });
  const history = async (her: Her, medicationId: string, query = '') => (await http().get(`/health/medications/${medicationId}/reminders/history${query}`).set(her.auth).expect(200)).body;
  const later = (from: Date, hours: number) => new Date(from.getTime() + hours * HOUR);

  describe('her answer', () => {
    it('"taken" records the dose for that time as hers, once however often it is sent', async () => {
      const { her, scheduleId, reminder, scheduledFor } = await sent();
      const first = (await answer(her, reminder.id, { status: 'TAKEN' }).expect(200)).body;
      expect(first.answer).toEqual({ status: 'TAKEN', by: 'YOU', confirmed: true });
      await answer(her, reminder.id, { status: 'TAKEN' }).expect(200);
      const [log, ...more] = await logs(scheduleId);
      expect(more).toEqual([]);
      expect(log).toMatchObject({ status: 'TAKEN', source: 'USER_ENTERED', scheduledFor });
      expect(log.takenAt).not.toBeNull();
    });

    it('"skipped" records no time of taking; a different second answer is refused and changes nothing', async () => {
      const { her, scheduleId, reminder } = await sent();
      await answer(her, reminder.id, { status: 'SKIPPED' }).expect(200);
      await answer(her, reminder.id, { status: 'TAKEN' }).expect(409);
      expect(await logs(scheduleId)).toEqual([expect.objectContaining({ status: 'SKIPPED', takenAt: null })]);
    });

    it('never overwrites a dose she recorded herself', async () => {
      const { her, medicationId, scheduleId, reminder, scheduledFor } = await sent();
      await http().post(`/health/medications/${medicationId}/doses`).set(her.auth).send({ status: 'TAKEN', scheduleId, scheduledFor: scheduledFor.toISOString(), takenAt: scheduledFor.toISOString(), notes: 'hers' }).expect(201);
      await answer(her, reminder.id, { status: 'SKIPPED' }).expect(409);
      expect(await logs(scheduleId)).toEqual([expect.objectContaining({ status: 'TAKEN', notes: 'hers' })]);
    });

    it('cancels a snoozed repeat, so nothing more is sent', async () => {
      const { her, reminder } = await sent();
      await http().post(`/health/medication-reminders/${reminder.id}/snooze`).set(her.auth).send({ minutes: 10 }).expect(200);
      await answer(her, reminder.id, { status: 'TAKEN' }).expect(200);
      expect(await row(reminder.id)).toMatchObject({ status: 'CANCELLED', reason: 'ANSWERED' });
      await sender.sendDue(later(new Date(), 1));
      expect(await prisma.notification.count({ where: { subjectRef: reminder.id } })).toBe(1);
    });

    it('keeps the dose rules: no time that has not come, no future time of taking, no odd body', async () => {
      const early = await sent({ minutesAgo: 10 });
      const ahead = new Date(Date.now() + 2 * HOUR);
      await prisma.medicationReminder.update({ where: { id: early.reminder.id }, data: { scheduledFor: ahead, remindAt: ahead } });
      await answer(early.her, early.reminder.id, { status: 'TAKEN' }).expect(400);
      const { her, scheduleId, reminder } = await sent();
      await answer(her, reminder.id, { status: 'TAKEN', takenAt: new Date(Date.now() + HOUR).toISOString() }).expect(400);
      await answer(her, reminder.id, { status: 'SKIPPED', takenAt: new Date().toISOString() }).expect(400);
      for (const body of [{}, { status: 'MISSED' }, { status: 'TAKEN', takenAt: 'yesterday' }, { status: 'TAKEN', notes: 'x' }]) await answer(her, reminder.id, body).expect(400);
      expect(await logs(scheduleId)).toEqual([]);
    });

    it('is refused for a cancelled reminder', async () => {
      const { her, reminder } = await sent();
      await prisma.medicationReminder.update({ where: { id: reminder.id }, data: { status: 'CANCELLED' } });
      await answer(her, reminder.id, { status: 'TAKEN' }).expect(409);
    });
  });

  describe('answers at the same moment (found in stage D)', () => {
    it('her answer stands when FEMME is writing "missed" at that moment', async () => {
      for (let i = 0; i < 8; i += 1) {
        const { her, scheduleId, reminder, scheduledFor } = await sent({ recordMissed: true, minutesAgo: 90 });
        const [response] = await Promise.all([answer(her, reminder.id, { status: 'TAKEN' }), missed.recordDue(later(scheduledFor, 2))]);
        expect(response.status).toBe(200);
        expect(await logs(scheduleId)).toEqual([expect.objectContaining({ status: 'TAKEN', source: 'USER_ENTERED' })]);
      }
    }, 120_000);

    it('the same answer twice at once succeeds both times and records once', async () => {
      for (let i = 0; i < 8; i += 1) {
        const { her, scheduleId, reminder } = await sent();
        const [first, second] = await Promise.all([answer(her, reminder.id, { status: 'TAKEN' }), answer(her, reminder.id, { status: 'TAKEN' })]);
        expect([first.status, second.status]).toEqual([200, 200]);
        expect(await logs(scheduleId)).toHaveLength(1);
      }
    }, 120_000);

    it('a refused time of taking leaves FEMME’s record where it was', async () => {
      const { her, scheduleId, reminder, scheduledFor } = await sent({ recordMissed: true });
      await missed.recordDue(later(scheduledFor, 2));
      await answer(her, reminder.id, { status: 'TAKEN', takenAt: new Date(Date.now() + HOUR).toISOString() }).expect(400);
      expect(await logs(scheduleId)).toEqual([expect.objectContaining({ status: 'MISSED', source: 'SYSTEM_GENERATED' })]);
    });
  });

  describe('"missed", only if she asks', () => {
    it('writes nothing by default, however long goes by', async () => {
      const { scheduleId, scheduledFor } = await sent();
      await missed.recordDue(later(scheduledFor, 24));
      expect(await logs(scheduleId)).toEqual([]);
    });

    it('goes by her switch alone: off means off, whatever else is stored', async () => {
      const { medicationId, scheduleId, scheduledFor } = await sent({ recordMissed: true });
      await prisma.medicationReminderSetting.update({ where: { medicationId }, data: { recordMissed: false } });
      await missed.recordDue(later(scheduledFor, 2));
      expect(await logs(scheduleId)).toEqual([]);
    });

    it('after her window, writes it as FEMME’s and not confirmed, once', async () => {
      const { her, medicationId, scheduleId, scheduledFor } = await sent({ recordMissed: true });
      await missed.recordDue(new Date(later(scheduledFor, 1).getTime() - 60_000));
      expect(await logs(scheduleId)).toEqual([]);
      await Promise.all([missed.recordDue(later(scheduledFor, 1)), missed.recordDue(later(scheduledFor, 1))]);
      expect(await logs(scheduleId)).toEqual([expect.objectContaining({ status: 'MISSED', source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', inputChannel: 'SYSTEM', takenAt: null, scheduledFor })]);
      const [shown] = (await history(her, medicationId)).data;
      expect(shown.answer).toEqual({ status: 'MISSED', by: 'FEMME', confirmed: false });
      const [log] = await logs(scheduleId);
      const events = await prisma.auditEvent.findMany({ where: { resourceId: log.id } });
      expect(events.map((event) => [event.actorId, (event.metadata as { operation: string }).operation])).toEqual([[null, 'medication_dose_missed_not_confirmed']]);
    });

    it('her answer afterwards replaces it with her own', async () => {
      const { her, scheduleId, reminder, scheduledFor } = await sent({ recordMissed: true });
      await missed.recordDue(later(scheduledFor, 2));
      await answer(her, reminder.id, { status: 'TAKEN', takenAt: scheduledFor.toISOString() }).expect(200);
      expect(await logs(scheduleId)).toEqual([expect.objectContaining({ status: 'TAKEN', source: 'USER_ENTERED', takenAt: scheduledFor })]);
    });

    it('never for a reminder that did not reach her, nor a paused or stopped medicine', async () => {
      const expired = await sent({ recordMissed: true });
      await prisma.medicationReminder.update({ where: { id: expired.reminder.id }, data: { status: 'EXPIRED' } });
      const held = await sent({ recordMissed: true });
      await prisma.medicationReminder.update({ where: { id: held.reminder.id }, data: { status: 'SUPPRESSED' } });
      const paused = await sent({ recordMissed: true });
      await prisma.medicationReminderSetting.update({ where: { medicationId: paused.medicationId }, data: { paused: true } });
      const stopped = await sent({ recordMissed: true });
      const current = (await http().get(`/health/medications/${stopped.medicationId}`).set(stopped.her.auth).expect(200)).body;
      await http().patch(`/health/medications/${stopped.medicationId}`).set(stopped.her.auth).send({ status: 'PAUSED', expectedRevision: current.revision }).expect(200);
      const waiting = await sent({ recordMissed: true });
      await prisma.medicationReminder.update({ where: { id: waiting.reminder.id }, data: { status: 'PLANNED', snoozedUntil: later(new Date(), 5), snoozeCount: 1 } });
      await missed.recordDue(later(new Date(), 12));
      // TD-122: name the case and its reminder's state if a record appears (statuses and counts only)
      for (const [name, item] of Object.entries({ expired, held, paused, stopped, waiting })) {
        const { status, reason, snoozeCount, snoozedUntil } = await row(item.reminder.id);
        expect(await logs(item.scheduleId), `TD-122 ${name}: ${JSON.stringify({ status, reason, snoozeCount, snoozed: snoozedUntil !== null })}`).toEqual([]);
      }
    });

    it('only once a delivery of that reminder succeeded (TD-123)', async () => {
      const states = [
        { status: 'SCHEDULED', failureCode: null, nextAttemptAt: later(new Date(), 5) },
        { status: 'SUPPRESSED', failureCode: 'EXPIRED', nextAttemptAt: null },
        { status: 'FAILED', failureCode: 'DELIVERY_FAILED', nextAttemptAt: null },
      ] as const;
      const undelivered = [];
      for (const state of states) {
        const item = await sent({ recordMissed: true });
        const { count } = await prisma.notificationDelivery.updateMany({ where: { notification: { subjectRef: item.reminder.id } }, data: { ...state, sentAt: null } });
        expect(count).toBeGreaterThan(0);
        // another reminder of hers that did reach her says nothing about this one
        const userId = item.her.userId;
        await prisma.notification.create({
          data: { userId, category: 'REMINDERS', type: 'reminder.medication', subjectRef: 'another', dedupeKey: `another:${item.reminder.id}`, templateVersion: 1, dueAt: item.scheduledFor, deliveries: { create: { user: { connect: { id: userId } }, channel: 'IN_APP', status: 'SENT', sentAt: item.scheduledFor, nextAttemptAt: null } } },
        });
        undelivered.push(item);
      }
      // one channel failing does not undo another that reached her
      const partly = await sent({ recordMissed: true });
      const notification = await prisma.notification.findFirstOrThrow({ where: { subjectRef: partly.reminder.id } });
      await prisma.notificationDelivery.create({ data: { notificationId: notification.id, userId: partly.her.userId, channel: 'EMAIL', status: 'FAILED', failureCode: 'DELIVERY_FAILED', nextAttemptAt: null } });
      await missed.recordDue(later(new Date(), 2));
      for (const item of undelivered) expect(await logs(item.scheduleId)).toEqual([]);
      expect(await logs(partly.scheduleId)).toEqual([expect.objectContaining({ status: 'MISSED' })]);
    });

    it('never reaches back before she switched it on, nor beyond two days', async () => {
      const before = await sent();
      await set(before.her, before.medicationId, { recordMissed: true, missedAfterHours: 1 }).expect(200);
      await missed.recordDue(later(before.scheduledFor, 3));
      expect(await logs(before.scheduleId)).toEqual([]);
      const old = await sent({ recordMissed: true });
      await missed.recordDue(later(old.scheduledFor, 49));
      expect(await logs(old.scheduleId)).toEqual([]);
    });

    it('keeps the moment she switched it on, and clears it when she switches it off', async () => {
      const { her, medicationId } = await sent();
      const since = async () => (await prisma.medicationReminderSetting.findUniqueOrThrow({ where: { medicationId } })).recordMissedSince;
      expect(await since()).toBeNull();
      const on = (await set(her, medicationId, { recordMissed: true }).expect(200)).body;
      expect([on.recordMissed, on.missedAfterHours]).toEqual([true, 4]);
      const first = await since();
      await set(her, medicationId, { recordMissed: true, missedAfterHours: 6 }).expect(200);
      expect(await since()).toEqual(first);
      expect((await set(her, medicationId).expect(200)).body).toMatchObject({ recordMissed: true, missedAfterHours: 6 });
      await set(her, medicationId, { recordMissed: false }).expect(200);
      expect(await since()).toBeNull();
      for (const hours of [0, 13, 1.5]) await set(her, medicationId, { missedAfterHours: hours }).expect(400);
    });
  });

  describe('history (MED-034)', () => {
    it('shows what became of each reminder, newest first, with its deliveries and answer', async () => {
      const { her, medicationId, scheduleId, reminder, scheduledFor } = await sent();
      await prisma.medicationReminder.create({ data: { userId: her.userId, medicationId, scheduleId, scheduledFor: later(scheduledFor, -24), remindAt: later(scheduledFor, -24), status: 'EXPIRED', reason: 'TOO_LATE' } });
      await answer(her, reminder.id, { status: 'SKIPPED' }).expect(200);
      const all = await history(her, medicationId);
      expect(all.data.map((item: { status: string; reason: string | null; answer: unknown }) => [item.status, item.reason, item.answer])).toEqual([
        ['SENT', null, { status: 'SKIPPED', by: 'YOU', confirmed: true }],
        ['EXPIRED', 'TOO_LATE', null],
      ]);
      expect(all.data[0].deliveries).toEqual([expect.objectContaining({ channel: 'IN_APP', status: 'SENT' })]);
      expect(JSON.stringify(all)).not.toContain('Synthetic medicine');
      // the one still to come is not history
      expect(all.data.every((item: { scheduledFor: string }) => new Date(item.scheduledFor) <= new Date())).toBe(true);
      const page = await history(her, medicationId, '?limit=1');
      expect(page.data).toHaveLength(1);
      expect((await history(her, medicationId, `?limit=1&cursor=${page.nextCursor}`)).data[0].status).toBe('EXPIRED');
      await http().get(`/health/medications/${medicationId}/reminders/history?cursor=invented`).set(her.auth).expect(400);
      await http().get(`/health/medications/${medicationId}/reminders/history?limit=101`).set(her.auth).expect(400);
    });
  });

  it('is hers alone', async () => {
    const { her, medicationId, scheduleId, reminder } = await sent();
    const other = await account();
    await prisma.sharePermission.create({ data: { ownerId: her.userId, recipientId: other.userId, scopes: ['MEDICATIONS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date() } });
    const theirs = await answer(other, reminder.id, { status: 'TAKEN' }).expect(404);
    const unknown = await answer(other, 'missing', { status: 'TAKEN' }).expect(404);
    expect(theirs.body.message).toBe(unknown.body.message);
    await http().get(`/health/medications/${medicationId}/reminders/history`).set(other.auth).expect(404);
    await http().post(`/health/medication-reminders/${reminder.id}/answer`).send({ status: 'TAKEN' }).expect(401);
    await http().get(`/health/medications/${medicationId}/reminders/history`).expect(401);
    expect(await logs(scheduleId)).toEqual([]);
  });

  it('the migration holds its rule, and rolls back only while nothing asks for missed records', async () => {
    const db = await createScratchDatabase('femme_m82c_migration');
    try {
      expect(migrateDeploy(db.url).ok).toBe(true);
      await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@synthetic.test','x','ACTIVE',NOW())`);
      await db.exec(`INSERT INTO "Medication" ("id","userId","name","updatedAt","source","verification","inputChannel") VALUES ('m1','u1','Synthetic',NOW(),'USER_ENTERED','UNVERIFIED','FORM')`);
      await db.exec(`INSERT INTO "MedicationReminderSetting" ("id","userId","medicationId","updatedAt") VALUES ('s1','u1','m1',NOW())`);
      for (const change of [`"missedAfterHours"=0`, `"missedAfterHours"=13`, `"recordMissed"=true`]) {
        await expect(db.exec(`UPDATE "MedicationReminderSetting" SET ${change}`)).rejects.toThrow(/MedicationReminderSetting_missed/);
      }
      await db.exec(`UPDATE "MedicationReminderSetting" SET "recordMissed"=true, "recordMissedSince"=NOW()`);
      await expect(rollbackThrough(db, '20261209060000_reminder_answers')).rejects.toThrow(/switched on/);
      await db.exec('ROLLBACK');
      await db.exec(`UPDATE "MedicationReminderSetting" SET "recordMissed"=false`);
      await rollbackThrough(db, '20261209060000_reminder_answers');
      const again = migrateDeploy(db.url);
      expect(again.ok, again.output).toBe(true);
    } finally {
      await db.drop();
    }
  }, 240_000);
});
