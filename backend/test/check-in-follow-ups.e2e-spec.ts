import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, ConsentType } from '../src/generated/prisma/client.js';
import { CheckInFollowUpsService, FOLLOW_UP_EXPIRY_MS } from '../src/modules/check-ins/check-in-follow-ups.service.js';
import { AT_MOST_EVERY_MS, CheckInInactivityService, QUIET_FOR_MS } from '../src/modules/check-ins/check-in-inactivity.service.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createTextPdf } from './helpers/lab-report-pdf.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough } from './helpers/scratch-database.js';

const DAY = 24 * 3_600_000;
const REPORT = ['LABORATORY REPORT', 'Reference Range', 'Hemoglobin 13.5 g/dL 12.0 - 16.0', 'Ferritin 18 ng/mL 15 - 150'];

/** M8.3 stage D: the lab follow-up she may ask for, the gentle inactivity message, pause-all, and the gate. Synthetic data. */
describe('check-ins: follow-ups (e2e, M8.3 stage D)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let followUps: CheckInFollowUpsService;
  let inactivity: CheckInInactivityService;
  let policyId: string;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const her = { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
    await prisma.notificationSettings.upsert({ where: { userId: her.userId }, create: { userId: her.userId, quietEnabled: false }, update: { quietEnabled: false } });
    await http().post('/consent/grant').set(her.auth).send({ policyId, accepted: true }).expect(201);
    return her;
  };
  type Her = Awaited<ReturnType<typeof account>>;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    followUps = app.get(CheckInFollowUpsService);
    inactivity = app.get(CheckInInactivityService);
    policyId = (
      await prisma.consentPolicy.create({
        data: { type: ConsentType.DOCUMENT_PROCESSING, purposeKey: 'DOCUMENT_REVIEW', version: `e2e-${randomUUID()}`, title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1000) },
      })
    ).id;
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    await app.close();
  });

  const preferences = (her: Her, over: Record<string, unknown> = {}) =>
    http().put('/check-in-schedules/preferences').set(her.auth).send({ inactivityPrompts: true, labFollowUpEnabled: false, labFollowUpDays: 3, ...over }).expect(200);
  /** A document she uploaded, that was read, and that she reviewed to the end. */
  const reviewed = async (her: Her, action: 'CONFIRMED' | 'REJECTED' = 'CONFIRMED') => {
    const id = (await http().post('/health/documents').set(her.auth).field('type', 'LAB_REPORT').attach('file', createTextPdf([...REPORT, randomUUID()]), { filename: 'a.pdf', contentType: 'application/pdf' }).expect(201)).body.id as string;
    await http().post(`/health/documents/${id}/process`).set(her.auth).expect(202);
    for (let i = 0; i < 600; i += 1) {
      const { status } = await prisma.medicalDocument.findUniqueOrThrow({ where: { id } });
      if (status === 'AWAITING_REVIEW') break;
      if (status === 'FAILED') throw new Error('processing failed');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const { observations } = (await http().get(`/health/documents/${id}/observations`).set(her.auth).expect(200)).body as { observations: Array<{ id: string }> };
    for (const observation of observations) await http().post(`/health/documents/${id}/observations/${observation.id}/review`).set(her.auth).send({ action }).expect((r) => expect(r.status).toBeLessThan(300));
    expect((await prisma.medicalDocument.findUniqueOrThrow({ where: { id } })).status).toBe('CONFIRMED');
    return id;
  };
  const reminder = (documentId: string) => prisma.labFollowUpReminder.findUnique({ where: { documentId } });

  describe('the reminder after a reviewed document (PRO-004, D10)', () => {
    it('is off unless she turns it on', async () => {
      const her = await account();
      const documentId = await reviewed(her);
      await followUps.planAll();
      expect(await reminder(documentId)).toBeNull();
    });

    it('never reaches back to a review she finished before turning it on', async () => {
      const her = await account();
      const documentId = await reviewed(her);
      await preferences(her, { labFollowUpEnabled: true });
      await followUps.planAll();
      expect(await reminder(documentId)).toBeNull();
    });

    it('once on: one reminder per document, at the days she chose, sent then and saying nothing about the document', async () => {
      const her = await account();
      await preferences(her, { labFollowUpEnabled: true, labFollowUpDays: 5 });
      const documentId = await reviewed(her);
      await followUps.planAll();
      await followUps.planAll();
      const row = await reminder(documentId);
      const reviewedAt = (await prisma.documentExtraction.findFirstOrThrow({ where: { documentId } })).reviewedAt!;
      expect(row).toMatchObject({ userId: her.userId, status: 'PLANNED' });
      expect(row!.dueAt.getTime() - reviewedAt.getTime()).toBe(5 * DAY);
      expect(await prisma.labFollowUpReminder.count({ where: { userId: her.userId } })).toBe(1);
      await followUps.sendDue(new Date(row!.dueAt.getTime() - 60_000));
      expect((await reminder(documentId))!.status).toBe('PLANNED');
      await followUps.sendDue(row!.dueAt);
      expect((await reminder(documentId))!.status).toBe('SENT');
      const [notice] = await prisma.notification.findMany({ where: { subjectRef: row!.id } });
      expect(notice).toMatchObject({ userId: her.userId, type: 'checkin.document-follow-up', category: 'REMINDERS' });
      const shown = (await http().get('/notifications').set(her.auth).expect(200)).body.data.find((n: { subjectRef: string }) => n.subjectRef === row!.id);
      expect(shown.message.title).toBe('You have a FEMME reminder');
      expect(JSON.stringify([notice, shown])).not.toMatch(/hemoglobin|ferritin|laboratory|a\.pdf|13\.5/i);
    });

    it('is not made for a document she archived before it was planned', async () => {
      const her = await account();
      await preferences(her, { labFollowUpEnabled: true });
      const documentId = await reviewed(her);
      await http().patch(`/health/documents/${documentId}/archive`).set(her.auth).expect(200);
      await followUps.planAll();
      expect(await reminder(documentId)).toBeNull();
    });

    it('keeps the start time when she saves her choices again, so a review since then is still followed up', async () => {
      const her = await account();
      await preferences(her, { labFollowUpEnabled: true, labFollowUpDays: 3 });
      const documentId = await reviewed(her);
      await preferences(her, { labFollowUpEnabled: true, labFollowUpDays: 4 });
      await followUps.planAll();
      expect(await reminder(documentId)).not.toBeNull();
    });

    it('is checked again when it is due: turned off by any route, it is cancelled; late, it expires whatever she paused', async () => {
      const her = await account();
      await preferences(her, { labFollowUpEnabled: true });
      const first = await reviewed(her);
      const second = await reviewed(her);
      await followUps.planAll();
      // turned off without going through her settings route: the check at sending still holds
      await prisma.checkInPreference.update({ where: { userId: her.userId }, data: { labFollowUpEnabled: false, labFollowUpSince: null } });
      await followUps.sendDue((await reminder(first))!.dueAt);
      expect(await reminder(first)).toMatchObject({ status: 'CANCELLED', reason: 'NO_LONGER_WANTED' });
      const other = await account();
      await preferences(other, { labFollowUpEnabled: true });
      const late = await reviewed(other);
      await followUps.planAll();
      await prisma.notificationCategoryControl.create({ data: { userId: other.userId, category: 'REMINDERS', paused: true } });
      await followUps.sendDue(new Date((await reminder(late))!.dueAt.getTime() + FOLLOW_UP_EXPIRY_MS + 60_000));
      expect(await reminder(late)).toMatchObject({ status: 'EXPIRED', reason: 'TOO_LATE' });
      expect(second).toBeTruthy();
    });

    it('is not made for a document whose values she all rejected', async () => {
      const her = await account();
      await preferences(her, { labFollowUpEnabled: true });
      const documentId = await reviewed(her, 'REJECTED');
      await followUps.planAll();
      expect(await reminder(documentId)).toBeNull();
    });

    it('turning it off cancels what is to come; an archived document gets nothing; a late one expires', async () => {
      const her = await account();
      await preferences(her, { labFollowUpEnabled: true });
      const archived = await reviewed(her);
      await followUps.planAll();
      await http().patch(`/health/documents/${archived}/archive`).set(her.auth).expect(200);
      await followUps.sendDue((await reminder(archived))!.dueAt);
      expect(await reminder(archived)).toMatchObject({ status: 'CANCELLED', reason: 'NO_LONGER_WANTED' });
      const kept = await reviewed(her);
      await followUps.planAll();
      expect((await reminder(kept))!.status).toBe('PLANNED');
      await preferences(her, { labFollowUpEnabled: false });
      expect(await reminder(kept)).toMatchObject({ status: 'CANCELLED', reason: 'TURNED_OFF' });
      await followUps.sendDue(new Date(Date.now() + 30 * DAY));
      expect(await prisma.notification.count({ where: { userId: her.userId, type: 'checkin.document-follow-up' } })).toBe(0);

      const other = await account();
      await preferences(other, { labFollowUpEnabled: true });
      const late = await reviewed(other);
      await followUps.planAll();
      const row = (await reminder(late))!;
      await followUps.sendDue(new Date(row.dueAt.getTime() + FOLLOW_UP_EXPIRY_MS + 60_000));
      expect(await reminder(late)).toMatchObject({ status: 'EXPIRED', reason: 'TOO_LATE' });
    });
  });

  describe('the gentle message after a long time without records (PRO-005, D9)', () => {
    const schedule = (her: Her) => http().post('/check-in-schedules').set(her.auth).send({ kind: 'WELLBEING', frequency: 'DAILY', timeOfDay: '09:00', timezone: 'UTC' }).expect(201);
    const later = (days: number) => new Date(Date.now() + days * DAY);

    it('is never for someone without a check-in switched on', async () => {
      const her = await account();
      expect(await inactivity.nudge(her.userId, later(60))).toBe('NO_CHECK_IN');
    });

    it('comes after 14 quiet days, at most once in 30, says nothing about her health, and offers keep, change or pause', async () => {
      const her = await account();
      await schedule(her);
      expect(QUIET_FOR_MS).toBe(14 * DAY);
      expect(AT_MOST_EVERY_MS).toBe(30 * DAY);
      expect(await inactivity.nudge(her.userId, later(13))).toBe('ACTIVE');
      expect(await inactivity.nudge(her.userId, later(15))).toBe('SENT');
      const notices = await prisma.notification.findMany({ where: { userId: her.userId, type: 'checkin.inactivity' } });
      expect(notices).toHaveLength(1);
      expect(notices[0].category).toBe('REMINDERS');
      const shown = (await http().get('/notifications').set(her.auth).expect(200)).body.data.find((n: { type: string }) => n.type === 'checkin.inactivity');
      expect(shown.message.title).toBe('Your FEMME reminders');
      expect(shown.message.lines.join(' ')).toMatch(/keep, change or pause/);
      // the words she reads: nothing about her health, no worry, no blame
      expect(JSON.stringify(shown.message)).not.toMatch(/health|worr|missed|concern|okay|well-being|symptom|mood|inactiv|while/i);
      expect(await inactivity.nudge(her.userId, later(16))).toBe('RECENT');
      expect(await inactivity.nudge(her.userId, later(44))).toBe('RECENT');
      expect(await inactivity.nudge(her.userId, later(46))).toBe('SENT');
      // nothing but the date of the last message is kept about her use
      const kept = await prisma.checkInPreference.findUniqueOrThrow({ where: { userId: her.userId } });
      expect(Object.keys(kept).sort()).toEqual(['createdAt', 'id', 'inactivityPrompts', 'labFollowUpDays', 'labFollowUpEnabled', 'labFollowUpSince', 'lastInactivityPromptAt', 'updatedAt', 'userId']);
    });

    it('does not come while she is recording, or answering check-ins', async () => {
      const her = await account();
      await schedule(her);
      // her check-in was set up long ago: only the symptom she records now keeps the message away
      await prisma.checkInSchedule.updateMany({ where: { userId: her.userId }, data: { updatedAt: new Date(Date.now() - 20 * DAY) } });
      await http().post('/health/symptoms').set(her.auth).send({ name: 'Synthetic headache', startedAt: new Date().toISOString() }).expect((r) => expect(r.status).toBeLessThan(300));
      expect(await inactivity.nudge(her.userId, later(10))).toBe('ACTIVE');
      const other = await account();
      await schedule(other);
      const occurrence = await prisma.checkInOccurrence.findFirstOrThrow({ where: { userId: other.userId } });
      await prisma.checkInOccurrence.update({ where: { id: occurrence.id }, data: { status: 'ANSWERED', answeredAt: later(12) } });
      expect(await inactivity.nudge(other.userId, later(20))).toBe('ACTIVE');
    });

    it('is not sent when she switched these off or paused reminders, and nothing is recorded then', async () => {
      const her = await account();
      await schedule(her);
      await preferences(her, { inactivityPrompts: false });
      expect(await inactivity.nudge(her.userId, later(20))).toBe('OFF');
      const paused = await account();
      await schedule(paused);
      await prisma.notificationCategoryControl.create({ data: { userId: paused.userId, category: 'REMINDERS', paused: true } });
      expect(await inactivity.nudge(paused.userId, later(20))).toBe('PAUSED');
      expect((await prisma.checkInPreference.findUnique({ where: { userId: paused.userId } }))?.lastInactivityPromptAt ?? null).toBeNull();
      expect(await prisma.notification.count({ where: { userId: { in: [her.userId, paused.userId] }, type: 'checkin.inactivity' } })).toBe(0);
    });

    it('does not yet count sleep, food, drinks, activity, wellbeing or bleeding records: earlier decisions limit who reads them', async () => {
      const her = await account();
      await schedule(her);
      await prisma.checkInSchedule.updateMany({ where: { userId: her.userId }, data: { updatedAt: new Date(Date.now() - 20 * DAY) } });
      await http().post('/health/sleep').set(her.auth).send({ startedAt: new Date(Date.now() - 8 * 3_600_000).toISOString(), endedAt: new Date().toISOString() }).expect((r) => expect(r.status).toBeLessThan(300));
      // a known limit, put to the owner: her sleep record does not count as use
      expect(await inactivity.nudge(her.userId, later(1))).toBe('SENT');
    });
  });

  describe('pause all', () => {
    it('turns every check-in off as her own switch-off would, and she can turn each on again', async () => {
      const her = await account();
      const a = (await http().post('/check-in-schedules').set(her.auth).send({ kind: 'CYCLE', frequency: 'DAILY', timeOfDay: '09:00', timezone: 'UTC' }).expect(201)).body;
      await http().post('/check-in-schedules').set(her.auth).send({ kind: 'WELLBEING', frequency: 'DAILY', timeOfDay: '10:00', timezone: 'UTC' }).expect(201);
      const result = (await http().post('/check-in-schedules/pause-all').set(her.auth).send({}).expect(200)).body;
      expect(result.paused).toBe(2);
      expect(result.schedules.every((s: { enabled: boolean; version: number }) => !s.enabled && s.version === 2)).toBe(true);
      expect(await prisma.checkInOccurrence.count({ where: { userId: her.userId, status: 'PLANNED', scheduledFor: { gte: new Date() } } })).toBe(0);
      expect((await http().post('/check-in-schedules/pause-all').set(her.auth).send({}).expect(200)).body.paused).toBe(0);
      await http().patch(`/check-in-schedules/${a.id}`).set(her.auth).send({ expectedVersion: 2, enabled: true }).expect(200);
      const other = await account();
      await http().post('/check-in-schedules').set(other.auth).send({ kind: 'CYCLE', frequency: 'DAILY', timeOfDay: '09:00', timezone: 'UTC' }).expect(201);
      await http().post('/check-in-schedules/pause-all').set(her.auth).send({}).expect(200);
      expect(await prisma.checkInSchedule.count({ where: { userId: other.userId, enabled: true } })).toBe(1);
      await http().post('/check-in-schedules/pause-all').send({}).expect(401);
    });
  });

  describe('the gate (IDN-093)', () => {
    it('refuses a proactive message that would bypass her controls or pose as a security notice', async () => {
      const notifications = app.get(NotificationsService);
      const her = await account();
      await expect(notifications.deliverNow({ userId: her.userId, type: 'checkin.due', subjectRef: 'x', window: '', templateVersion: 1 })).rejects.toThrow(/planning/);
      await expect(notifications.plan({ userId: her.userId, type: 'checkin.inactivity', category: 'SECURITY', subjectRef: 'x', templateVersion: 1 })).rejects.toThrow(/security/);
      expect(await prisma.notification.count({ where: { userId: her.userId } })).toBe(0);
    });
  });

  it('the migration holds, and rolls back only while there is no follow-up', async () => {
    const db = await createScratchDatabase('femme_m83d_migration');
    try {
      expect(migrateDeploy(db.url).ok).toBe(true);
      await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@synthetic.test','x','ACTIVE',NOW())`);
      await expect(db.exec(`INSERT INTO "CheckInPreference" ("id","userId","labFollowUpEnabled","updatedAt") VALUES ('p1','u1',true,NOW())`)).rejects.toThrow(/follow_up_since/);
      await db.exec('ROLLBACK').catch(() => undefined);
      await db.exec(`INSERT INTO "CheckInPreference" ("id","userId","labFollowUpEnabled","labFollowUpSince","updatedAt") VALUES ('p1','u1',true,NOW(),NOW())`);
      await rollbackThrough(db, '20261211000000_check_in_follow_ups');
      expect(await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'LabFollowUpReminder'`)).toHaveLength(0);
      const again = migrateDeploy(db.url);
      expect(again.ok, again.output).toBe(true);
    } finally {
      await db.drop();
    }
  }, 240_000);
});
