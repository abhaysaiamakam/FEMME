import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { HORIZON_MS, CheckInPlannerService } from '../src/modules/check-ins/check-in-planner.service.js';
import { MAX_ACTIVE_CHECK_INS } from '../src/modules/check-ins/check-in-schedules.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough } from './helpers/scratch-database.js';

const HOUR = 3_600_000;

/** M8.3 stage A: her check-in schedules, her choices, and the occurrences planned from them. Nothing is sent. Synthetic data. */
describe('check-in schedules and planning (e2e, M8.3 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let planner: CheckInPlannerService;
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
    planner = app.get(CheckInPlannerService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  /** A time of day, in UTC, this many hours from now. */
  const clock = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString().slice(11, 16);
  const body = (over: Record<string, unknown> = {}) => ({ kind: 'WELLBEING', frequency: 'DAILY', timeOfDay: clock(3), timezone: 'UTC', ...over });
  const make = (her: Her, over: Record<string, unknown> = {}) => http().post('/check-in-schedules').set(her.auth).send(body(over));
  const created = async (her: Her, over: Record<string, unknown> = {}) => (await make(her, over).expect(201)).body;
  const occurrences = (scheduleId: string, status?: 'PLANNED' | 'CANCELLED') => prisma.checkInOccurrence.findMany({ where: { scheduleId, ...(status ? { status } : {}) }, orderBy: { scheduledFor: 'asc' } });
  const condition = async (her: Her) => (await http().post('/health/conditions').set(her.auth).send({ name: 'Synthetic condition' }).expect(201)).body.id as string;

  describe('making a schedule', () => {
    it('is hers to make, of any kind, and plans the next day at once', async () => {
      const her = await account();
      const wellbeing = await created(her);
      expect(wellbeing).toMatchObject({ kind: 'WELLBEING', frequency: 'DAILY', daysOfWeek: [], enabled: true, version: 1, dependableAlarm: false });
      expect(wellbeing.upcoming).toHaveLength(1);
      expect((await occurrences(wellbeing.id, 'PLANNED')).map((row) => row.userId)).toEqual([her.userId]);

      const cycle = await created(her, { kind: 'CYCLE', frequency: 'WEEKLY', daysOfWeek: [1, 3, 5] });
      expect(cycle.daysOfWeek).toEqual([1, 3, 5]);
      const tracking = await created(her, { kind: 'TRACKING', trackingKind: 'BASAL_TEMPERATURE' });
      expect(tracking.trackingKind).toBe('BASAL_TEMPERATURE');
      const forCondition = await created(her, { kind: 'CONDITION', conditionId: await condition(her) });
      expect(forCondition.kind).toBe('CONDITION');
      expect((await http().get('/check-in-schedules').set(her.auth).expect(200)).body.schedules).toHaveLength(4);
    });

    it('starts today in her own zone unless she says, and keeps her start and end days', async () => {
      const her = await account();
      const open = await created(her, { timezone: 'Asia/Kolkata' });
      expect(open.startsOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(open.endsOn).toBeNull();
      const bounded = await created(her, { startsOn: '2030-01-10', endsOn: '2030-01-20' });
      expect([bounded.startsOn, bounded.endsOn]).toEqual(['2030-01-10', '2030-01-20']);
      // a schedule that starts in the future has nothing planned yet
      expect(await occurrences(bounded.id)).toHaveLength(0);
    });

    it.each([
      ['an unknown kind', { kind: 'DIET' }],
      ['a tracking reminder with no purpose', { kind: 'TRACKING' }],
      ['a purpose on another kind', { kind: 'CYCLE', trackingKind: 'MOOD' }],
      ['a condition check-in with no condition', { kind: 'CONDITION' }],
      ['a condition on another kind', { kind: 'CYCLE', conditionId: 'x' }],
      ['days on a daily schedule', { frequency: 'DAILY', daysOfWeek: [1] }],
      ['a weekly schedule with no days', { frequency: 'WEEKLY' }],
      ['a weekday outside 1 to 7', { frequency: 'WEEKLY', daysOfWeek: [0] }],
      ['an eighth weekday', { frequency: 'WEEKLY', daysOfWeek: [1, 2, 3, 4, 5, 6, 7, 7] }],
      ['a time that is not a time', { timeOfDay: '25:00' }],
      ['a time with seconds', { timeOfDay: '08:00:30' }],
      ['an offset in place of a zone', { timezone: '+05:30' }],
      ['an unknown zone', { timezone: 'Mars/Olympus' }],
      ['an impossible day', { startsOn: '2026-02-30' }],
      ['an end before the start', { startsOn: '2026-05-02', endsOn: '2026-05-01' }],
      ['a monthly schedule', { frequency: 'MONTHLY' }],
      ['an unknown field', { kindly: 'please' }],
    ])('refuses %s', async (_name, over) => {
      const her = await account();
      const response = await make(her, over);
      expect(response.status).toBe(400);
      expect(await prisma.checkInSchedule.count({ where: { userId: her.userId } })).toBe(0);
    });

    it('refuses another account’s condition exactly as it refuses one that does not exist', async () => {
      const her = await account();
      const other = await account();
      const theirs = await make(her, { kind: 'CONDITION', conditionId: await condition(other) }).expect(404);
      const missing = await make(her, { kind: 'CONDITION', conditionId: randomUUID() }).expect(404);
      expect({ ...theirs.body, requestId: undefined }).toEqual({ ...missing.body, requestId: undefined });
    });

    it('is limited to ten on at once, even when asked at the same moment, and a new one needs one turned off', async () => {
      const her = await account();
      const results = await Promise.all(Array.from({ length: MAX_ACTIVE_CHECK_INS + 4 }, () => make(her)));
      expect(results.filter((r) => r.status === 201)).toHaveLength(MAX_ACTIVE_CHECK_INS);
      expect(results.filter((r) => r.status === 409).every((r) => r.body.error === 'TOO_MANY_CHECK_INS')).toBe(true);
      const first = results.find((r) => r.status === 201)!.body;
      await http().patch(`/check-in-schedules/${first.id}`).set(her.auth).send({ expectedVersion: 1, enabled: false }).expect(200);
      const next = await created(her);
      await http().patch(`/check-in-schedules/${first.id}`).set(her.auth).send({ expectedVersion: 2, enabled: true }).expect(409);
      expect(next.enabled).toBe(true);
    });

    it('needs sign-in', async () => {
      await http().post('/check-in-schedules').send(body()).expect(401);
      await http().get('/check-in-schedules').expect(401);
    });
  });

  describe('changing and ending one', () => {
    it('changes what she says, bumps the version, and refuses an old version', async () => {
      const her = await account();
      const schedule = await created(her);
      const changed = (await http().patch(`/check-in-schedules/${schedule.id}`).set(her.auth).send({ expectedVersion: 1, frequency: 'WEEKLY', daysOfWeek: [2, 4] }).expect(200)).body;
      expect(changed).toMatchObject({ frequency: 'WEEKLY', daysOfWeek: [2, 4], version: 2 });
      await http().patch(`/check-in-schedules/${schedule.id}`).set(her.auth).send({ expectedVersion: 1, timeOfDay: '07:00' }).expect(409);
      // the daily switch drops the days
      const daily = (await http().patch(`/check-in-schedules/${schedule.id}`).set(her.auth).send({ expectedVersion: 2, frequency: 'DAILY' }).expect(200)).body;
      expect(daily).toMatchObject({ frequency: 'DAILY', daysOfWeek: [], version: 3 });
      // nothing changed: no new version
      expect((await http().patch(`/check-in-schedules/${schedule.id}`).set(her.auth).send({ expectedVersion: 3, frequency: 'DAILY' }).expect(200)).body.version).toBe(3);
    });

    it('cannot change its kind or what it is about, nor a field that is not hers to set', async () => {
      const her = await account();
      const schedule = await created(her);
      await http().patch(`/check-in-schedules/${schedule.id}`).set(her.auth).send({ expectedVersion: 1, kind: 'CYCLE' }).expect(400);
      await http().patch(`/check-in-schedules/${schedule.id}`).set(her.auth).send({ expectedVersion: 1, userId: randomUUID() }).expect(400);
      await http().patch(`/check-in-schedules/${schedule.id}`).set(her.auth).send({ expectedVersion: 1, version: 9 }).expect(400);
      expect((await prisma.checkInSchedule.findUniqueOrThrow({ where: { id: schedule.id } })).kind).toBe('WELLBEING');
    });

    it('cancels what is planned and plans again from the new form at once', async () => {
      const her = await account();
      const schedule = await created(her, { timeOfDay: clock(3) });
      const before = (await occurrences(schedule.id, 'PLANNED')).map((row) => row.scheduledFor.toISOString());
      expect(before).toHaveLength(1);
      await http().patch(`/check-in-schedules/${schedule.id}`).set(her.auth).send({ expectedVersion: 1, timeOfDay: clock(6) }).expect(200);
      const planned = (await occurrences(schedule.id, 'PLANNED')).map((row) => row.scheduledFor.toISOString());
      expect(planned).toHaveLength(1);
      expect(planned[0]).not.toBe(before[0]);
      expect((await occurrences(schedule.id, 'CANCELLED')).map((row) => row.scheduledFor.toISOString())).toEqual(before);
    });

    it('turning it off cancels everything still to come, and turning it on plans them again', async () => {
      const her = await account();
      const schedule = await created(her);
      await http().patch(`/check-in-schedules/${schedule.id}`).set(her.auth).send({ expectedVersion: 1, enabled: false }).expect(200);
      expect(await occurrences(schedule.id, 'PLANNED')).toHaveLength(0);
      await planner.planAll();
      expect(await occurrences(schedule.id, 'PLANNED')).toHaveLength(0);
      await http().patch(`/check-in-schedules/${schedule.id}`).set(her.auth).send({ expectedVersion: 2, enabled: true }).expect(200);
      expect(await occurrences(schedule.id, 'PLANNED')).toHaveLength(1);
    });

    it('ends with her request: the schedule and its occurrences go, and nothing she recorded elsewhere does', async () => {
      const her = await account();
      const schedule = await created(her);
      await http().delete(`/check-in-schedules/${schedule.id}`).set(her.auth).expect(200);
      expect(await prisma.checkInSchedule.count({ where: { id: schedule.id } })).toBe(0);
      expect(await occurrences(schedule.id)).toHaveLength(0);
      await http().delete(`/check-in-schedules/${schedule.id}`).set(her.auth).expect(404);
    });

    it('is invisible and unchangeable to another account, which gets the answer a missing one gets', async () => {
      const her = await account();
      const other = await account();
      const schedule = await created(her);
      const get = await http().get(`/check-in-schedules/${schedule.id}`).set(other.auth).expect(404);
      const missing = await http().get(`/check-in-schedules/${randomUUID()}`).set(other.auth).expect(404);
      expect({ ...get.body, requestId: undefined }).toEqual({ ...missing.body, requestId: undefined });
      await http().patch(`/check-in-schedules/${schedule.id}`).set(other.auth).send({ expectedVersion: 1, enabled: false }).expect(404);
      await http().delete(`/check-in-schedules/${schedule.id}`).set(other.auth).expect(404);
      expect((await http().get('/check-in-schedules').set(other.auth).expect(200)).body.schedules).toEqual([]);
      expect((await prisma.checkInSchedule.findUniqueOrThrow({ where: { id: schedule.id } })).enabled).toBe(true);
    });

    it('records each change without any free text', async () => {
      const her = await account();
      const schedule = await created(her, { kind: 'TRACKING', trackingKind: 'OVULATION_TEST' });
      await http().patch(`/check-in-schedules/${schedule.id}`).set(her.auth).send({ expectedVersion: 1, timeOfDay: '07:15' }).expect(200);
      await http().delete(`/check-in-schedules/${schedule.id}`).set(her.auth).expect(200);
      const events = await prisma.auditEvent.findMany({ where: { resourceId: schedule.id, resourceType: 'CHECK_IN_SCHEDULE' }, orderBy: { occurredAt: 'asc' } });
      expect(events.map((event) => (event.metadata as { operation: string }).operation)).toEqual(['check_in_created', 'check_in_changed', 'check_in_deleted']);
      expect(JSON.stringify(events.map((event) => event.metadata))).not.toMatch(/07:15|synthetic/i);
    });
  });

  describe('planning', () => {
    it('plans the next day once, however often and however many at once it runs', async () => {
      const her = await account();
      const schedule = await created(her, { timeOfDay: clock(2) });
      await Promise.all([planner.planSchedule(schedule.id), planner.planSchedule(schedule.id), planner.planAll(), planner.planAll()]);
      await planner.planSchedule(schedule.id);
      const rows = await occurrences(schedule.id);
      expect(rows).toHaveLength(1);
      expect(rows[0].scheduledFor.getTime() - Date.now()).toBeLessThan(HORIZON_MS);
    });

    it('plans more days as time passes, never the same time twice', async () => {
      const her = await account();
      const schedule = await created(her, { timeOfDay: clock(2) });
      await planner.planSchedule(schedule.id, new Date(Date.now() + 20 * HOUR));
      await planner.planSchedule(schedule.id, new Date(Date.now() + 44 * HOUR));
      const times = (await occurrences(schedule.id)).map((row) => row.scheduledFor.getTime());
      expect(new Set(times).size).toBe(times.length);
      expect(times.length).toBe(3);
    });

    it('keeps weekly schedules to their days', async () => {
      const her = await account();
      const today = new Date().getUTCDay() || 7;
      const other = today === 7 ? 1 : today + 1;
      const schedule = await created(her, { frequency: 'WEEKLY', daysOfWeek: [other], timeOfDay: '12:00' });
      const rows = await occurrences(schedule.id);
      for (const row of rows) expect(row.scheduledFor.getUTCDay() || 7).toBe(other);
    });

    it('never plans for a deactivated or deleted account, and cancels what was planned', async () => {
      const her = await account();
      const schedule = await created(her);
      expect(await occurrences(schedule.id, 'PLANNED')).toHaveLength(1);
      await prisma.user.update({ where: { id: her.userId }, data: { status: 'DEACTIVATED' } });
      await planner.planSchedule(schedule.id);
      expect(await occurrences(schedule.id, 'PLANNED')).toHaveLength(0);
      await prisma.user.update({ where: { id: her.userId }, data: { status: 'ACTIVE' } });
      await planner.planSchedule(schedule.id);
      expect(await occurrences(schedule.id, 'PLANNED')).toHaveLength(1);
    });

    it('holds nothing for a condition check-in once its condition is deleted, and writes nothing to the schedule', async () => {
      const her = await account();
      const conditionId = await condition(her);
      const schedule = await created(her, { kind: 'CONDITION', conditionId });
      expect(await occurrences(schedule.id, 'PLANNED')).toHaveLength(1);
      const before = await prisma.checkInSchedule.findUniqueOrThrow({ where: { id: schedule.id } });
      await http().delete(`/health/conditions/${conditionId}`).set(her.auth).expect(200);
      await planner.planSchedule(schedule.id);
      const after = await prisma.checkInSchedule.findUniqueOrThrow({ where: { id: schedule.id } });
      expect(after.conditionId).toBeNull();
      expect(after.enabled).toBe(before.enabled);
      expect(after.version).toBe(before.version);
      expect(await occurrences(schedule.id, 'PLANNED')).toHaveLength(0);
      // it is still hers to see, and to end
      expect((await http().get(`/check-in-schedules/${schedule.id}`).set(her.auth).expect(200)).body.conditionId).toBeNull();
    });
  });

  describe('her choices', () => {
    it('start at the defaults, change only on her request, and record the change', async () => {
      const her = await account();
      expect((await http().get('/check-in-schedules/preferences').set(her.auth).expect(200)).body).toEqual({ inactivityPrompts: true, labFollowUpEnabled: false, labFollowUpDays: 3 });
      const set = await http().put('/check-in-schedules/preferences').set(her.auth).send({ inactivityPrompts: false, labFollowUpEnabled: true, labFollowUpDays: 5 }).expect(200);
      expect(set.body).toEqual({ inactivityPrompts: false, labFollowUpEnabled: true, labFollowUpDays: 5 });
      await http().put('/check-in-schedules/preferences').set(her.auth).send({ inactivityPrompts: false, labFollowUpEnabled: true, labFollowUpDays: 5 }).expect(200);
      expect(await prisma.auditEvent.count({ where: { subjectId: her.userId, resourceType: 'CHECK_IN_PREFERENCES' } })).toBe(1);
      for (const days of [0, 15, 1.5, '3']) {
        await http().put('/check-in-schedules/preferences').set(her.auth).send({ inactivityPrompts: true, labFollowUpEnabled: false, labFollowUpDays: days }).expect(400);
      }
      const other = await account();
      expect((await http().get('/check-in-schedules/preferences').set(other.auth).expect(200)).body.labFollowUpEnabled).toBe(false);
    });
  });

  describe('the database holds the same rules', () => {
    it('refuses a schedule that breaks them, whoever writes it', async () => {
      const her = await account();
      const row = { userId: her.userId, kind: 'WELLBEING', frequency: 'DAILY', daysOfWeek: [] as number[], timeOfDay: '09:00', timezone: 'UTC', startsOn: new Date('2026-01-01') };
      await expect(prisma.checkInSchedule.create({ data: { ...row, timeOfDay: '9:00' } as never })).rejects.toThrow(/CheckInSchedule_time/);
      await expect(prisma.checkInSchedule.create({ data: { ...row, daysOfWeek: [1] } as never })).rejects.toThrow(/CheckInSchedule_days/);
      await expect(prisma.checkInSchedule.create({ data: { ...row, frequency: 'WEEKLY' } as never })).rejects.toThrow(/CheckInSchedule_days/);
      await expect(prisma.checkInSchedule.create({ data: { ...row, frequency: 'WEEKLY', daysOfWeek: [8] } as never })).rejects.toThrow(/CheckInSchedule_days/);
      await expect(prisma.checkInSchedule.create({ data: { ...row, kind: 'TRACKING' } as never })).rejects.toThrow(/CheckInSchedule_kind/);
      await expect(prisma.checkInSchedule.create({ data: { ...row, trackingKind: 'MOOD' } as never })).rejects.toThrow(/CheckInSchedule_kind/);
      await expect(prisma.checkInSchedule.create({ data: { ...row, startsOn: new Date('2026-05-02'), endsOn: new Date('2026-05-01') } as never })).rejects.toThrow(/CheckInSchedule_dates/);
      const other = await account();
      const theirs = await prisma.medicalCondition.create({ data: { userId: other.userId, name: 'Synthetic', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } as never });
      await expect(prisma.checkInSchedule.create({ data: { ...row, kind: 'CONDITION', conditionId: theirs.id } as never })).rejects.toThrow(/own conditions/);
      expect(await prisma.checkInSchedule.count({ where: { userId: her.userId } })).toBe(0);
    });

    it('cancels what is to come when a schedule is changed by anyone, and never touches what has passed', async () => {
      const her = await account();
      const schedule = await created(her);
      const past = await prisma.checkInOccurrence.create({ data: { scheduleId: schedule.id, userId: her.userId, scheduledFor: new Date(Date.now() - 5 * HOUR) } });
      await prisma.checkInSchedule.update({ where: { id: schedule.id }, data: { timeOfDay: '03:33' } });
      expect(await occurrences(schedule.id, 'PLANNED')).toHaveLength(1);
      expect((await prisma.checkInOccurrence.findUniqueOrThrow({ where: { id: past.id } })).status).toBe('PLANNED');
      expect(await occurrences(schedule.id, 'CANCELLED')).toHaveLength(1);
    });

    it('goes with the account', async () => {
      const her = await account();
      await created(her);
      await http().put('/check-in-schedules/preferences').set(her.auth).send({ inactivityPrompts: false, labFollowUpEnabled: false, labFollowUpDays: 3 }).expect(200);
      await prisma.user.delete({ where: { id: her.userId } });
      users.splice(users.indexOf(her.userId), 1);
      expect(await prisma.checkInSchedule.count({ where: { userId: her.userId } })).toBe(0);
      expect(await prisma.checkInOccurrence.count({ where: { userId: her.userId } })).toBe(0);
      expect(await prisma.checkInPreference.count({ where: { userId: her.userId } })).toBe(0);
    });

    it('the migration holds its rules, and rolls back only while there are no schedules or choices', async () => {
      const db = await createScratchDatabase('femme_m83a_migration');
      try {
        expect(migrateDeploy(db.url).ok).toBe(true);
        await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@synthetic.test','x','ACTIVE',NOW())`);
        const insert = (time: string) => db.exec(`INSERT INTO "CheckInSchedule" ("id","userId","kind","frequency","daysOfWeek","timeOfDay","timezone","startsOn","updatedAt") VALUES ('c1','u1','WELLBEING','DAILY','{}','${time}','UTC','2026-01-01',NOW())`);
        await expect(insert('24:00')).rejects.toThrow(/CheckInSchedule_time/);
        await insert('08:00');
        await expect(rollbackThrough(db, '20261209070000_check_ins')).rejects.toThrow(/schedules or choices exist/);
        await db.exec('ROLLBACK');
        await db.exec(`DELETE FROM "CheckInSchedule"`);
        await rollbackThrough(db, '20261209070000_check_ins');
        expect(await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name LIKE 'CheckIn%'`)).toHaveLength(0);
        const again = migrateDeploy(db.url);
        expect(again.ok, again.output).toBe(true);
      } finally {
        await db.drop();
      }
    }, 240_000);
  });
});
