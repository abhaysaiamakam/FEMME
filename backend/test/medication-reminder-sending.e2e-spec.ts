import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { EXPIRY_MS, ReminderSenderService } from '../src/modules/medication-reminders/reminder-sender.service.js';
import { ReminderPlannerService } from '../src/modules/medication-reminders/reminder-planner.service.js';
import { NotificationDispatchService } from '../src/modules/notifications/notification-dispatch.service.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { emailsTo, waitForEmail } from './helpers/mailpit.js';

const HOUR = 3_600_000;
const MINUTE = 60_000;
const NAME = 'Synthetix-Zq 5';
const SUBJECT = 'You have a FEMME reminder';

/**
 * M8.2 stage B: what reaches her, and what does not. Time is simulated by telling the sender and the dispatcher when
 * "now" is; email goes only to the local test mail server. Synthetic data.
 */
describe('medication reminders: sending (e2e, M8.2 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sender: ReminderSenderService;
  let planner: ReminderPlannerService;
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
    sender = app.get(ReminderSenderService);
    planner = app.get(ReminderPlannerService);
    dispatcher = app.get(NotificationDispatchService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  const clock = (offsetHours: number) => new Date(Date.now() + offsetHours * HOUR).toISOString().slice(11, 16);
  const ready = async (name = NAME, her?: Her) => {
    const owner = her ?? (await account());
    const id = (await http().post('/health/medications').set(owner.auth).send({ name }).expect(201)).body.id as string;
    const schedule = (
      await http().post(`/health/medications/${id}/schedules`).set(owner.auth).send({ frequencyType: 'DAILY', timesOfDay: [clock(2)], startsAt: new Date(Date.now() - 48 * HOUR).toISOString(), timezone: 'UTC' }).expect(201)
    ).body as { id: string; revision: number };
    await http().put(`/health/medications/${id}/reminders`).set(owner.auth).send({ enabled: true, leadMinutes: 0 }).expect(200);
    const reminder = await prisma.medicationReminder.findFirstOrThrow({ where: { medicationId: id, status: 'PLANNED' }, orderBy: { scheduledFor: 'asc' } });
    return { her: owner, id, schedule, reminder, due: reminder.remindAt };
  };
  const after = (due: Date, minutes = 0) => new Date(due.getTime() + minutes * MINUTE);
  const reminderRow = (id: string) => prisma.medicationReminder.findUniqueOrThrow({ where: { id } });
  const notices = (reminderId: string) => prisma.notification.findMany({ where: { subjectRef: reminderId }, include: { deliveries: { orderBy: { channel: 'asc' } } }, orderBy: { createdAt: 'asc' } });
  const states = async (reminderId: string) => (await notices(reminderId)).flatMap((notice) => notice.deliveries.map((delivery) => `${delivery.channel}:${delivery.status}${delivery.failureCode ? `:${delivery.failureCode}` : ''}`)).sort();
  const emailOn = (her: Her) => http().put('/health/profile/me/preferences/notifications').set(her.auth).send({ settings: [{ category: 'REMINDERS', channel: 'EMAIL', enabled: true }] }).expect(200);
  const preferences = (her: Her, over: Partial<Record<'pausedAll' | 'detailedEmail' | 'emailInQuietHours', boolean>> = {}) =>
    http().put('/health/medication-reminders/preferences').set(her.auth).send({ pausedAll: false, detailedEmail: false, emailInQuietHours: false, ...over }).expect(200);
  const quietAround = (her: Her, when: Date) => {
    const local = (offset: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(when.getTime() + offset * HOUR));
    return prisma.userPreferences
      .upsert({ where: { userId: her.userId }, create: { userId: her.userId, timeZone: 'UTC', language: 'en' }, update: { timeZone: 'UTC' } })
      .then(() => prisma.notificationSettings.update({ where: { userId: her.userId }, data: { quietEnabled: true, quietStart: local(-3), quietEnd: local(3) } }));
  };
  const run = async (now: Date) => {
    await sender.sendDue(now);
    await dispatcher.dispatch(now);
  };

  describe('what arrives', () => {
    it('nothing before its time; then a notice in the app that names the medicine, and no email unless she chose it', async () => {
      const { her, reminder, due } = await ready();
      const since = new Date();
      await run(after(due, -1));
      expect(await notices(reminder.id)).toEqual([]);
      await run(due);
      expect((await reminderRow(reminder.id)).status).toBe('SENT');
      expect(await states(reminder.id)).toEqual(['IN_APP:SENT']);
      const shown = (await http().get('/notifications').set(her.auth).expect(200)).body.data[0];
      expect(shown.message.title).toBe(SUBJECT);
      expect(shown.message.lines[0]).toContain(`${NAME} is scheduled for`);
      expect(shown.subjectRef).toBe(reminder.id);
      expect(await emailsTo(her.email, since)).not.toContain(SUBJECT);
      const [stored] = await notices(reminder.id);
      expect(JSON.stringify(stored)).not.toContain(NAME);
    });

    it('with reminder email on, says nothing about the medicine unless she opted in to detail', async () => {
      const plain = await ready();
      await emailOn(plain.her);
      let since = new Date();
      await run(plain.due);
      const generic = await waitForEmail(plain.her.email, SUBJECT, since);
      expect(generic.Text).toContain('A reminder you set is for');
      expect(generic.Text).toContain('Do not rely on them alone');
      expect(generic.Text).not.toContain(NAME);
      expect(generic.Text).not.toMatch(/medic|dose|taken/i);

      const detailed = await ready(`${NAME}\nInjected: line`);
      await emailOn(detailed.her);
      await preferences(detailed.her, { detailedEmail: true });
      since = new Date();
      await run(detailed.due);
      const message = await waitForEmail(detailed.her.email, SUBJECT, since);
      expect(message.Text).toContain(`${NAME} Injected: line is scheduled for`);
      expect(message.Text).toContain('(UTC)');
    }, 60_000);

    it('once, however many workers and however often it is planned again', async () => {
      const { id, reminder, due } = await ready();
      await Promise.all([sender.sendDue(due), sender.sendDue(due), sender.sendDue(after(due, 1))]);
      await planner.planMedication(id);
      // planning again must not put a sent reminder back in the queue
      expect((await reminderRow(reminder.id)).status).toBe('SENT');
      await run(after(due, 2));
      expect(await notices(reminder.id)).toHaveLength(1);
      expect((await reminderRow(reminder.id)).status).toBe('SENT');
    });

    it('is not sent more than an hour late', async () => {
      const onTime = await ready();
      await run(after(onTime.due, 60));
      expect((await reminderRow(onTime.reminder.id)).status).toBe('SENT');
      const late = await ready();
      await run(after(late.due, 61));
      expect(await reminderRow(late.reminder.id)).toMatchObject({ status: 'EXPIRED', reason: 'TOO_LATE' });
      expect(await notices(late.reminder.id)).toEqual([]);
    });

    it('drops an email that could not go for over an hour', async () => {
      const { her, reminder, due } = await ready();
      await emailOn(her);
      await sender.sendDue(due);
      await dispatcher.dispatch(new Date(due.getTime() + EXPIRY_MS + MINUTE));
      expect(await states(reminder.id)).toEqual(['EMAIL:SUPPRESSED:EXPIRED', 'IN_APP:SUPPRESSED:EXPIRED']);
    });
  });

  describe('found in stage D', () => {
    const withLead = async (leadMinutes: number, her?: Her) => {
      const made = await ready(NAME, her);
      await http().put(`/health/medications/${made.id}/reminders`).set(made.her.auth).send({ enabled: true, leadMinutes }).expect(200);
      return { ...made, reminder: await reminderRow(made.reminder.id) };
    };

    it('a long lead with the dose only minutes away is sent, not called late', async () => {
      const her = await account();
      const id = (await http().post('/health/medications').set(her.auth).send({ name: NAME }).expect(201)).body.id as string;
      await http().post(`/health/medications/${id}/schedules`).set(her.auth).send({ frequencyType: 'DAILY', timesOfDay: [clock(10 / 60)], startsAt: new Date(Date.now() - 48 * HOUR).toISOString(), timezone: 'UTC' }).expect(201);
      await http().put(`/health/medications/${id}/reminders`).set(her.auth).send({ enabled: true, leadMinutes: 120 }).expect(200);
      const first = await prisma.medicationReminder.findFirstOrThrow({ where: { medicationId: id }, orderBy: { scheduledFor: 'asc' } });
      await run(new Date());
      expect((await reminderRow(first.id)).status).toBe('SENT');
    });

    it('a lead reminder held up for over an hour past when it could first go is still dropped', async () => {
      const { reminder } = await withLead(90);
      // planned well before the lead time began, so lateness counts from the lead time
      await run(after(reminder.remindAt, 61));
      expect((await reminderRow(reminder.id)).status).toBe('EXPIRED');
    });

    it.each([
      ['has ended', { startedAt: new Date(Date.now() - 200 * HOUR).toISOString(), endedAt: new Date(Date.now() - 48 * HOUR).toISOString(), status: 'ACTIVE' }],
      ['has not started', { startedAt: new Date(Date.now() + 200 * HOUR).toISOString() }],
    ])('nothing is planned for a medicine that %s by its own dates', async (_case, dates) => {
      const her = await account();
      const id = (await http().post('/health/medications').set(her.auth).send({ name: NAME, ...dates }).expect(201)).body.id as string;
      await http().post(`/health/medications/${id}/schedules`).set(her.auth).send({ frequencyType: 'DAILY', timesOfDay: [clock(2)], startsAt: new Date(Date.now() - 48 * HOUR).toISOString(), timezone: 'UTC' }).expect(201);
      await http().put(`/health/medications/${id}/reminders`).set(her.auth).send({ enabled: true, leadMinutes: 0 }).expect(200);
      expect(await prisma.medicationReminder.count({ where: { medicationId: id } })).toBe(0);
    });

    it('nothing is sent once an end date is set that the reminder falls after', async () => {
      const { her, id, reminder, due } = await ready();
      const current = (await http().get(`/health/medications/${id}`).set(her.auth).expect(200)).body;
      await http().patch(`/health/medications/${id}`).set(her.auth).send({ endedAt: new Date(Date.now() - HOUR).toISOString(), expectedRevision: current.revision }).expect(200);
      await run(due);
      expect((await reminderRow(reminder.id)).status).toBe('CANCELLED');
    });
  });

  describe('quiet hours and the daily limit', () => {
    it('shows in the app on time and holds the email for good', async () => {
      const { her, reminder, due } = await ready();
      await emailOn(her);
      await quietAround(her, due);
      const since = new Date();
      await run(due);
      expect(await states(reminder.id)).toEqual(['EMAIL:SUPPRESSED:QUIET_HOURS', 'IN_APP:SENT']);
      await run(after(due, 5 * 60));
      expect(await emailsTo(her.email, since)).not.toContain(SUBJECT);
    });

    it('sends the email in quiet hours when she allows it', async () => {
      const { her, reminder, due } = await ready();
      await emailOn(her);
      await preferences(her, { emailInQuietHours: true });
      await quietAround(her, due);
      await run(due);
      expect(await states(reminder.id)).toEqual(['EMAIL:SENT', 'IN_APP:SENT']);
    });

    it('holds an email whose quiet hours began after it was queued', async () => {
      const { her, reminder, due } = await ready();
      await emailOn(her);
      await sender.sendDue(due);
      await quietAround(her, due);
      await dispatcher.dispatch(due);
      expect(await states(reminder.id)).toEqual(['EMAIL:SUPPRESSED:QUIET_HOURS', 'IN_APP:SENT']);
    });

    it('is neither held back by the daily limit nor uses it up', async () => {
      const her = await account();
      await prisma.notificationSettings.update({ where: { userId: her.userId }, data: { dailyLimit: 1 } });
      const all = [await ready('One', her), await ready('Two', her), await ready('Three', her)];
      await run(after(all[2].due, 1));
      for (const item of all) expect(await states(item.reminder.id)).toEqual(['IN_APP:SENT']);
      const other = await app.get(NotificationsService).plan({ userId: her.userId, category: 'REMINDERS', type: 'synthetic.other', subjectRef: randomUUID(), templateVersion: 1 }, all[2].due);
      expect(other).toMatchObject({ planned: true, dueAt: all[2].due });
    });
  });

  describe('her controls', () => {
    it.each([
      ['pausing all medicine reminders', async (her: Her) => void (await preferences(her, { pausedAll: true }))],
      ['pausing the reminders category', async (her: Her) => void (await prisma.notificationCategoryControl.create({ data: { userId: her.userId, category: 'REMINDERS', paused: true } }))],
    ])('holds them when %s, and changes no medicine', async (_case, act) => {
      const { her, id, reminder, due } = await ready();
      const before = await prisma.medication.findUniqueOrThrow({ where: { id } });
      await act(her);
      await run(due);
      expect(await reminderRow(reminder.id)).toMatchObject({ status: 'SUPPRESSED', reason: 'PAUSED' });
      expect(await notices(reminder.id)).toEqual([]);
      expect(await prisma.medication.findUniqueOrThrow({ where: { id } })).toEqual(before);
    });

    it('holds one medicine’s when she pauses it, and only that one', async () => {
      const her = await account();
      const [quiet, loud] = [await ready('Quiet', her), await ready('Loud', her)];
      await http().put(`/health/medications/${quiet.id}/reminders`).set(her.auth).send({ enabled: true, leadMinutes: 0, paused: true }).expect(200);
      await run(after(loud.due, 1));
      expect(await reminderRow(quiet.reminder.id)).toMatchObject({ status: 'SUPPRESSED', reason: 'PAUSED' });
      expect((await reminderRow(loud.reminder.id)).status).toBe('SENT');
      // a later change that does not mention the pause leaves it
      const kept = (await http().put(`/health/medications/${quiet.id}/reminders`).set(her.auth).send({ enabled: true, leadMinutes: 5 }).expect(200)).body;
      expect(kept.paused).toBe(true);
    });

    it('waits through a snooze of all reminders, and drops one that waited too long', async () => {
      const { her, reminder, due } = await ready();
      await prisma.notificationCategoryControl.create({ data: { userId: her.userId, category: 'REMINDERS', snoozedUntil: after(due, 30) } });
      await run(due);
      expect((await reminderRow(reminder.id)).status).toBe('PLANNED');
      await run(after(due, 31));
      expect((await reminderRow(reminder.id)).status).toBe('SENT');
      const long = await ready();
      await prisma.notificationCategoryControl.create({ data: { userId: long.her.userId, category: 'REMINDERS', snoozedUntil: after(long.due, 600) } });
      await run(after(long.due, 61));
      expect((await reminderRow(long.reminder.id)).status).toBe('EXPIRED');
    });

    it('with every channel off, records that nothing was sent', async () => {
      const { her, reminder, due } = await ready();
      await http().put('/health/profile/me/preferences/notifications').set(her.auth).send({ settings: [{ category: 'REMINDERS', channel: 'IN_APP', enabled: false }] }).expect(200);
      await run(due);
      expect(await reminderRow(reminder.id)).toMatchObject({ status: 'SUPPRESSED', reason: 'NO_CHANNEL' });
    });
  });

  describe('checked again at the moment of sending', () => {
    it('not for a dose already recorded, a reminder turned off, or a paused account', async () => {
      const recorded = await ready();
      await prisma.medicationDoseLog.create({ data: { userId: recorded.her.userId, medicationId: recorded.id, scheduleId: recorded.schedule.id, status: 'TAKEN', scheduledFor: recorded.reminder.scheduledFor, takenAt: new Date(), source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
      const off = await ready();
      await prisma.medicationReminderSetting.update({ where: { medicationId: off.id }, data: { enabled: false } });
      const gone = await ready();
      await prisma.user.update({ where: { id: gone.her.userId }, data: { status: 'DEACTIVATED' } });
      await run(after(gone.due, 1));
      for (const item of [recorded, off, gone]) {
        // decided by the reminder's own check, not left to the notification layer behind it
        expect(await reminderRow(item.reminder.id)).toMatchObject({ status: 'CANCELLED', reason: 'NO_LONGER_WANTED' });
        expect(await notices(item.reminder.id)).toEqual([]);
      }
    });

    it('not for a time the schedule no longer has, even one already due', async () => {
      const { her, id, schedule, reminder, due } = await ready();
      // a change made by a path that cancels nothing: the time is simply no longer in the schedule
      await prisma.$executeRawUnsafe(`ALTER TABLE "MedicationSchedule" DISABLE TRIGGER "MedicationSchedule_cancel_reminders"`);
      try {
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('femme.revision_context', ${JSON.stringify({ actorKind: 'PATIENT', actorId: her.userId, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT' })}, true)`;
          await tx.medicationSchedule.update({ where: { id: schedule.id }, data: { timesOfDay: [clock(7)] } });
        });
      } finally {
        await prisma.$executeRawUnsafe(`ALTER TABLE "MedicationSchedule" ENABLE TRIGGER "MedicationSchedule_cancel_reminders"`);
      }
      await run(due);
      expect((await reminderRow(reminder.id)).status).toBe('CANCELLED');
      expect(await notices(reminder.id)).toEqual([]);
      expect(id).toBeTruthy();
    });

    it('sends no email once the medicine is paused after the reminder was queued', async () => {
      const { her, id, reminder, due } = await ready();
      await emailOn(her);
      await sender.sendDue(due);
      const current = (await http().get(`/health/medications/${id}`).set(her.auth).expect(200)).body;
      await http().patch(`/health/medications/${id}`).set(her.auth).send({ status: 'PAUSED', expectedRevision: current.revision }).expect(200);
      await dispatcher.dispatch(due);
      expect(await states(reminder.id)).toEqual(['EMAIL:SUPPRESSED:NOT_NEEDED', 'IN_APP:SENT']);
    });
  });

  describe('snoozing one reminder', () => {
    const snooze = (her: Her, id: string, minutes: unknown) => http().post(`/health/medication-reminders/${id}/snooze`).set(her.auth).send({ minutes });
    /** Sent "now" by the real clock's reckoning, so that the snooze limit applies to it. */
    const sent = async () => {
      const made = await ready();
      await run(made.due);
      return made;
    };

    it('brings it again after the time she chose, as a second notice', async () => {
      const { her, reminder } = await sent();
      const answer = (await snooze(her, reminder.id, 10).expect(200)).body;
      const until = new Date(answer.snoozedUntil);
      expect(Math.abs(until.getTime() - Date.now() - 10 * MINUTE)).toBeLessThan(MINUTE);
      await sender.sendDue(new Date(until.getTime() - MINUTE));
      expect((await reminderRow(reminder.id)).status).toBe('PLANNED');
      await run(until);
      expect((await reminderRow(reminder.id)).status).toBe('SENT');
      expect(await notices(reminder.id)).toHaveLength(2);
    });

    it('is cancelled by a change made while it waits', async () => {
      const { her, id, reminder } = await sent();
      await snooze(her, reminder.id, 60).expect(200);
      // its dose time has passed by the clock that the rule reads
      const past = new Date(Date.now() - HOUR);
      await prisma.medicationReminder.update({ where: { id: reminder.id }, data: { scheduledFor: past, remindAt: past } });
      const current = (await http().get(`/health/medications/${id}`).set(her.auth).expect(200)).body;
      await http().patch(`/health/medications/${id}`).set(her.auth).send({ status: 'PAUSED', expectedRevision: current.revision }).expect(200);
      expect((await reminderRow(reminder.id)).status).toBe('CANCELLED');
    });

    it('only one that was sent, not long after its time, not once recorded, and only 10, 30 or 60 minutes', async () => {
      const waiting = await ready();
      expect((await snooze(waiting.her, waiting.reminder.id, 10).expect(409)).body.message).toBe('Only a reminder that has been sent can be snoozed');
      const { her, id, schedule, reminder } = await sent();
      for (const minutes of [0, 5, 61, '10', undefined]) await snooze(her, reminder.id, minutes).expect(400);
      const longPast = new Date(Date.now() - 13 * HOUR);
      await prisma.medicationReminder.update({ where: { id: reminder.id }, data: { scheduledFor: longPast, remindAt: longPast } });
      await snooze(her, reminder.id, 10).expect(409);
      await prisma.medicationReminder.update({ where: { id: reminder.id }, data: { scheduledFor: new Date(Date.now() - HOUR) } });
      await prisma.medicationDoseLog.create({ data: { userId: her.userId, medicationId: id, scheduleId: schedule.id, status: 'TAKEN', scheduledFor: (await reminderRow(reminder.id)).scheduledFor, takenAt: new Date(), source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
      await snooze(her, reminder.id, 10).expect(409);
      expect((await reminderRow(reminder.id)).status).toBe('SENT');
    });
  });

  describe('hers alone', () => {
    it('no one else snoozes, reads her choices or sees her medicine', async () => {
      const { her, reminder, due } = await ready();
      await run(due);
      const other = await account();
      await preferences(her, { detailedEmail: true });
      const theirs = await http().post(`/health/medication-reminders/${reminder.id}/snooze`).set(other.auth).send({ minutes: 10 }).expect(404);
      const missing = await http().post('/health/medication-reminders/missing/snooze').set(other.auth).send({ minutes: 10 }).expect(404);
      expect(theirs.body.message).toBe(missing.body.message);
      expect((await http().get('/health/medication-reminders/preferences').set(other.auth).expect(200)).body).toEqual({ pausedAll: false, detailedEmail: false, emailInQuietHours: false });
      expect(JSON.stringify((await http().get('/notifications').set(other.auth).expect(200)).body)).not.toContain(NAME);
      await http().get('/health/medication-reminders/preferences').expect(401);
      await http().put('/health/medication-reminders/preferences').send({}).expect(401);
      await http().post(`/health/medication-reminders/${reminder.id}/snooze`).send({ minutes: 10 }).expect(401);
    });

    it('records a change of choices once, and refuses part of them', async () => {
      const her = await account();
      await preferences(her, { detailedEmail: true });
      await preferences(her, { detailedEmail: true });
      await http().put('/health/medication-reminders/preferences').set(her.auth).send({ pausedAll: true }).expect(400);
      const events = await prisma.auditEvent.findMany({ where: { subjectId: her.userId, resourceType: 'MEDICATION_REMINDER_PREFERENCES' } });
      expect(events.map((event) => event.metadata)).toEqual([{ operation: 'medication_reminder_preferences_set', pausedAll: false, detailedEmail: true, emailInQuietHours: false }]);
    });
  });
});
