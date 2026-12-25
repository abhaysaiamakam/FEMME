import { randomUUID } from 'node:crypto';

import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { REMINDER_PLANNER_QUEUE } from '../src/modules/medication-reminders/reminder-planner.processor.js';
import { HORIZON_MS, ReminderPlannerService } from '../src/modules/medication-reminders/reminder-planner.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough } from './helpers/scratch-database.js';

const HOUR = 3_600_000;

/** M8.2 stage A: reminders planned and cancelled. Nothing is sent. Synthetic data. */
describe('medication reminders: planning (e2e, M8.2 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let planner: ReminderPlannerService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  type Her = Awaited<ReturnType<typeof account>>;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    planner = app.get(ReminderPlannerService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  const medication = async (her: Her) => (await http().post('/health/medications').set(her.auth).send({ name: 'Synthetic medicine' }).expect(201)).body.id as string;
  /** A daily schedule whose times fall two and eight hours from now, in UTC. */
  const clock = (offsetHours: number) => new Date(Date.now() + offsetHours * HOUR).toISOString().slice(11, 16);
  const schedule = async (her: Her, medicationId: string, over: Record<string, unknown> = {}) =>
    (
      await http()
        .post(`/health/medications/${medicationId}/schedules`)
        .set(her.auth)
        .send({ frequencyType: 'DAILY', timesOfDay: [clock(2), clock(8)].sort(), startsAt: new Date(Date.now() - 48 * HOUR).toISOString(), timezone: 'UTC', ...over })
        .expect(201)
    ).body as { id: string; revision: number };
  const view = (her: Her, medicationId: string) => http().get(`/health/medications/${medicationId}/reminders`).set(her.auth);
  const set = (her: Her, medicationId: string, body: Record<string, unknown>) => http().put(`/health/medications/${medicationId}/reminders`).set(her.auth).send(body);
  const on = async (her: Her, medicationId: string, leadMinutes = 0) => (await set(her, medicationId, { enabled: true, leadMinutes }).expect(200)).body as { upcoming: Array<{ scheduledFor: string; remindAt: string; scheduleId: string }> };
  const rows = (medicationId: string) => prisma.medicationReminder.findMany({ where: { medicationId }, orderBy: [{ scheduledFor: 'asc' }, { id: 'asc' }] });
  const planned = async (medicationId: string) => (await rows(medicationId)).filter((row) => row.status === 'PLANNED');
  const ready = async (lead = 0) => {
    const her = await account();
    const id = await medication(her);
    const made = await schedule(her, id);
    await on(her, id, lead);
    return { her, id, schedule: made };
  };

  it('is off until she turns it on, and says it is not a dependable alarm', async () => {
    const her = await account();
    const id = await medication(her);
    await schedule(her, id);
    await planner.planAll();
    expect((await view(her, id).expect(200)).body).toEqual({ medicationId: id, enabled: false, leadMinutes: 0, paused: false, recordMissed: false, missedAfterHours: 4, dependableAlarm: false, upcoming: [] });
    expect(await rows(id)).toEqual([]);
  });

  it('plans the next day from the schedule, with her lead time, once however often it runs', async () => {
    const { her, id } = await ready(30);
    const shown = (await view(her, id).expect(200)).body;
    expect(shown.upcoming).toHaveLength(2);
    for (const item of shown.upcoming) {
      expect(new Date(item.scheduledFor).getTime() - new Date(item.remindAt).getTime()).toBe(30 * 60_000);
      expect(new Date(item.scheduledFor).getTime()).toBeLessThan(Date.now() + HORIZON_MS + 30 * 60_000);
    }
    await Promise.all([planner.planAll(), planner.planAll(), planner.planMedication(id), planner.planMedication(id)]);
    expect(await rows(id)).toHaveLength(2);
    // later, the next day's times join them
    await planner.planMedication(id, new Date(Date.now() + 20 * HOUR));
    expect((await planned(id)).length).toBeGreaterThan(2);
  });

  it('changing the lead time moves what is planned; turning off cancels it; on again brings it back', async () => {
    const { her, id } = await ready(0);
    const before = await planned(id);
    await on(her, id, 60);
    const moved = await planned(id);
    expect(moved.map((row) => row.id)).toEqual(before.map((row) => row.id));
    expect(moved.every((row) => row.scheduledFor.getTime() - row.remindAt.getTime() === 60 * 60_000)).toBe(true);
    await set(her, id, { enabled: false, leadMinutes: 60 }).expect(200);
    expect((await rows(id)).map((row) => row.status)).toEqual(['CANCELLED', 'CANCELLED']);
    await on(her, id, 60);
    expect((await rows(id)).map((row) => row.status)).toEqual(['PLANNED', 'PLANNED']);
  });

  it('a changed schedule cancels at once, and the next planning follows the new times', async () => {
    const { her, id, schedule: made } = await ready();
    const patch = (body: Record<string, unknown>) => http().patch(`/health/medications/${id}/schedules/${made.id}`).set(her.auth).send(body);
    const later = clock(5);
    const changed = (await patch({ timesOfDay: [later], expectedRevision: made.revision }).expect(200)).body;
    expect(await planned(id)).toEqual([]);
    await planner.planMedication(id);
    expect((await planned(id)).map((row) => row.scheduledFor.toISOString().slice(11, 16))).toEqual([later]);
    await patch({ isActive: false, expectedRevision: changed.revision }).expect(200);
    expect(await planned(id)).toEqual([]);
    await planner.planMedication(id);
    expect(await planned(id)).toEqual([]);
  });

  it('a change that does not touch when she takes it leaves the reminders as they are', async () => {
    const { her, id, schedule: made } = await ready();
    const before = await rows(id);
    await http().patch(`/health/medications/${id}/schedules/${made.id}`).set(her.auth).send({ instructions: 'With water', expectedRevision: made.revision }).expect(200);
    expect(await rows(id)).toEqual(before);
  });

  it('pausing or ending the medication cancels at once; resuming plans again', async () => {
    const { her, id } = await ready();
    const status = async (value: string) => {
      const current = (await http().get(`/health/medications/${id}`).set(her.auth).expect(200)).body;
      await http().patch(`/health/medications/${id}`).set(her.auth).send({ status: value, expectedRevision: current.revision }).expect(200);
    };
    await status('PAUSED');
    expect(await planned(id)).toEqual([]);
    await planner.planMedication(id);
    expect(await planned(id)).toEqual([]);
    await status('ACTIVE');
    await planner.planMedication(id);
    expect(await planned(id)).toHaveLength(2);
  });

  it('removing the schedule or the medication removes its reminders, and the choice goes with the medication', async () => {
    const { her, id, schedule: made } = await ready();
    await http().delete(`/health/medications/${id}/schedules/${made.id}`).set(her.auth).expect(200);
    expect(await rows(id)).toEqual([]);
    await http().delete(`/health/medications/${id}`).set(her.auth).expect(200);
    expect(await prisma.medicationReminderSetting.count({ where: { medicationId: id } })).toBe(0);
  });

  it('a schedule edited while it is being planned leaves no reminder at the old time', async () => {
    for (let i = 0; i < 10; i += 1) {
      const { her, id, schedule: made } = await ready();
      const later = clock(5);
      const [edit] = await Promise.all([
        http().patch(`/health/medications/${id}/schedules/${made.id}`).set(her.auth).send({ timesOfDay: [later], expectedRevision: made.revision }),
        planner.planMedication(id),
        planner.planMedication(id),
      ]);
      expect(edit.status).toBe(200);
      const left = (await planned(id)).map((row) => row.scheduledFor.toISOString().slice(11, 16));
      expect(left.filter((time) => time !== later)).toEqual([]);
    }
  }, 120_000);

  it('a medication paused while it is being planned keeps no reminder', async () => {
    for (let i = 0; i < 10; i += 1) {
      const { her, id } = await ready();
      await prisma.medicationReminder.deleteMany({ where: { medicationId: id } });
      const current = (await http().get(`/health/medications/${id}`).set(her.auth).expect(200)).body;
      const [paused] = await Promise.all([
        http().patch(`/health/medications/${id}`).set(her.auth).send({ status: 'PAUSED', expectedRevision: current.revision }),
        planner.planMedication(id),
        planner.planMedication(id),
      ]);
      expect(paused.status).toBe(200);
      expect(await planned(id)).toEqual([]);
    }
  }, 120_000);

  /** Runs the planner while a change is made but not yet committed, so the two certainly overlap. */
  const planDuring = async (her: Her, medicationId: string, change: (tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0]) => Promise<unknown>) => {
    await prisma.medicationReminder.deleteMany({ where: { medicationId } });
    let planning: Promise<void> | undefined;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT set_config('femme.revision_context', ${JSON.stringify({ actorKind: 'PATIENT', actorId: her.userId, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT' })}, true)`;
        await change(tx);
        planning = planner.planMedication(medicationId);
        await new Promise((resolve) => setTimeout(resolve, 700));
      },
      { timeout: 20_000 },
    );
    await planning;
  };

  it('planning waits for a schedule change in progress, and plans from the new form', async () => {
    const { her, id, schedule: made } = await ready();
    const later = clock(5);
    await planDuring(her, id, (tx) => tx.medicationSchedule.update({ where: { id: made.id }, data: { timesOfDay: [later] } }));
    expect((await planned(id)).map((row) => row.scheduledFor.toISOString().slice(11, 16))).toEqual([later]);
  });

  it('planning waits for a pause in progress, and plans nothing', async () => {
    const { her, id } = await ready();
    await planDuring(her, id, (tx) => tx.medication.update({ where: { id }, data: { status: 'PAUSED' } }));
    expect(await planned(id)).toEqual([]);
  });

  it('plans nothing for a dose she already recorded', async () => {
    const { her, id, schedule: made } = await ready();
    const [first] = await planned(id);
    // written directly: the dose API rightly refuses a time that has not come yet
    await prisma.medicationDoseLog.create({ data: { userId: her.userId, medicationId: id, scheduleId: made.id, status: 'SKIPPED', scheduledFor: first.scheduledFor, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
    await planner.planMedication(id);
    expect((await planned(id)).map((row) => row.scheduledFor)).not.toContainEqual(first.scheduledFor);
    expect(await planned(id)).toHaveLength(1);
  });

  it('plans nothing for a paused account', async () => {
    const { id, her } = await ready();
    await prisma.user.update({ where: { id: her.userId }, data: { status: 'DEACTIVATED' } });
    await planner.planAll();
    expect(await planned(id)).toEqual([]);
  });

  it('one schedule that cannot be read does not stop the others', async () => {
    const { her, id } = await ready();
    const other = await schedule(her, id, { timesOfDay: [clock(3)] });
    await prisma.$executeRaw`UPDATE "MedicationSchedule" SET "timezone" = 'Nowhere/Here' WHERE "id" = ${other.id}`.catch(() => undefined);
    await planner.planMedication(id);
    expect((await planned(id)).length).toBeGreaterThanOrEqual(2);
  });

  it('changes neither the schedule nor the medication', async () => {
    const { her, id, schedule: made } = await ready();
    const snapshot = async () => JSON.stringify([await prisma.medication.findUniqueOrThrow({ where: { id } }), await prisma.medicationSchedule.findUniqueOrThrow({ where: { id: made.id } })]);
    const before = await snapshot();
    await on(her, id, 45);
    await set(her, id, { enabled: false, leadMinutes: 45 }).expect(200);
    await on(her, id, 45);
    await planner.planAll();
    expect(await snapshot()).toBe(before);
  });

  it('records her choice, once per change, with no name in it', async () => {
    const { her, id } = await ready(15);
    await on(her, id, 15);
    const events = await prisma.auditEvent.findMany({ where: { resourceId: id, resourceType: 'MEDICATION_REMINDER' } });
    expect(events.map((event) => event.metadata)).toEqual([{ operation: 'medication_reminder_set', enabled: true, leadMinutes: 15, paused: false, recordMissed: false, missedAfterHours: 4 }]);
    expect(JSON.stringify(events)).not.toContain('Synthetic medicine');
    expect(her.userId).toBeTruthy();
  });

  it('is hers alone', async () => {
    const { her, id } = await ready();
    const other = await account();
    await prisma.sharePermission.create({ data: { ownerId: her.userId, recipientId: other.userId, scopes: ['MEDICATIONS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date() } });
    const theirs = await view(other, id).expect(404);
    const missing = await view(other, `missing${randomUUID().slice(0, 8)}`).expect(404);
    expect(theirs.body.message).toBe(missing.body.message);
    await set(other, id, { enabled: false, leadMinutes: 0 }).expect(404);
    await http().get(`/health/medications/${id}/reminders`).expect(401);
    await http().put(`/health/medications/${id}/reminders`).send({ enabled: false, leadMinutes: 0 }).expect(401);
    expect(await planned(id)).toHaveLength(2);
  });

  it.each([
    ['no choice', { leadMinutes: 0 }],
    ['no lead time', { enabled: true }],
    ['a negative lead', { enabled: true, leadMinutes: -1 }],
    ['too long a lead', { enabled: true, leadMinutes: 121 }],
    ['part of a minute', { enabled: true, leadMinutes: 1.5 }],
    ['words for a yes', { enabled: 'yes', leadMinutes: 0 }],
    ['an owner of its own choosing', { enabled: true, leadMinutes: 0, userId: 'someone' }],
  ])('rejects %s', async (_case, body) => {
    const her = await account();
    const id = await medication(her);
    await set(her, id, body).expect(400);
    expect(await prisma.medicationReminderSetting.count({ where: { medicationId: id } })).toBe(0);
  });

  it('runs on its own schedule, once a minute', async () => {
    const schedulers = await app.get<Queue>(getQueueToken(REMINDER_PLANNER_QUEUE)).getJobSchedulers();
    expect(schedulers).toEqual([expect.objectContaining({ key: 'plan', every: 60_000 })]);
  });

  it('the migration holds its rules, and rolls back only while there are no choices', async () => {
    const db = await createScratchDatabase('femme_m82a_migration');
    try {
      expect(migrateDeploy(db.url).ok).toBe(true);
      await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@synthetic.test','x','ACTIVE',NOW())`);
      await db.exec(`INSERT INTO "Medication" ("id","userId","name","updatedAt","source","verification","inputChannel") VALUES ('m1','u1','Synthetic',NOW(),'USER_ENTERED','UNVERIFIED','FORM')`);
      const setting = (lead: number) => db.exec(`INSERT INTO "MedicationReminderSetting" ("id","userId","medicationId","enabled","leadMinutes","updatedAt") VALUES ('s1','u1','m1',true,${lead},NOW())`);
      await expect(setting(121)).rejects.toThrow(/MedicationReminderSetting_lead/);
      await setting(5);
      await expect(rollbackThrough(db, '20261209040000_medication_reminders')).rejects.toThrow(/choices exist/);
      await db.exec('ROLLBACK');
      await db.exec(`DELETE FROM "MedicationReminderSetting"`);
      await rollbackThrough(db, '20261209040000_medication_reminders');
      expect(await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name LIKE 'MedicationReminder%'`)).toHaveLength(0);
      const again = migrateDeploy(db.url);
      expect(again.ok, again.output).toBe(true);
    } finally {
      await db.drop();
    }
  }, 240_000);
});
