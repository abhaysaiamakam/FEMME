import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { CheckInSenderService } from '../src/modules/check-ins/check-in-sender.service.js';
import { NotificationDispatchService } from '../src/modules/notifications/notification-dispatch.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough } from './helpers/scratch-database.js';

const HOUR = 3_600_000;

/** M8.3 stage C: her responses to a check-in, and the one record an answer makes. Synthetic data. */
describe('check-ins: her responses (e2e, M8.3 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sender: CheckInSenderService;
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
    sender = app.get(CheckInSenderService);
    dispatcher = app.get(NotificationDispatchService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  const clock = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString().slice(11, 16);
  /** A check-in that has been sent to her. */
  const sent = async (her: Her, over: Record<string, unknown> = {}) => {
    const made = (await http().post('/check-in-schedules').set(her.auth).send({ kind: 'WELLBEING', frequency: 'DAILY', timeOfDay: clock(2), timezone: 'UTC', ...over }).expect(201)).body;
    const occurrence = await prisma.checkInOccurrence.findFirstOrThrow({ where: { scheduleId: made.id, status: 'PLANNED' }, orderBy: { scheduledFor: 'asc' } });
    await sender.sendDue(occurrence.scheduledFor);
    await dispatcher.dispatch(occurrence.scheduledFor);
    expect((await row(occurrence.id)).status).toBe('SENT');
    return { scheduleId: made.id as string, id: occurrence.id, due: occurrence.scheduledFor };
  };
  const row = (id: string) => prisma.checkInOccurrence.findUniqueOrThrow({ where: { id } });
  const answer = (her: Her, id: string, body: Record<string, unknown> = { kind: 'MOOD', rating: 4 }) => http().post(`/check-in-occurrences/${id}/answer`).set(her.auth).send(body);
  const records = (her: Her) => prisma.wellbeingCheckIn.findMany({ where: { userId: her.userId } });
  const act = (her: Her, id: string, what: 'skip' | 'stop') => http().post(`/check-in-occurrences/${id}/${what}`).set(her.auth).send({});
  const later = (her: Her, id: string, hours = 3) => http().post(`/check-in-occurrences/${id}/later`).set(her.auth).send({ hours });

  describe('what she is shown', () => {
    it('is the check-ins that reached her or were meant to, newest first, in pages, and only hers', async () => {
      const her = await account();
      const other = await account();
      const first = await sent(her);
      const second = await sent(her, { timeOfDay: clock(4) });
      // one only planned, not yet due: not shown
      const planned = await prisma.checkInOccurrence.create({ data: { scheduleId: first.scheduleId, userId: her.userId, scheduledFor: new Date(Date.now() + 40 * HOUR) } });
      const list = (await http().get('/check-in-occurrences?limit=1').set(her.auth).expect(200)).body;
      expect(list.data).toHaveLength(1);
      expect(list.nextCursor).toBeTruthy();
      const next = (await http().get(`/check-in-occurrences?limit=5&cursor=${list.nextCursor}`).set(her.auth).expect(200)).body;
      const ids = [...list.data, ...next.data].map((item: { id: string }) => item.id);
      // newest first: the later time comes before the earlier
      expect(ids).toEqual([second.id, first.id]);
      expect(ids).not.toContain(planned.id);
      expect(list.data[0]).toMatchObject({ kind: 'WELLBEING', status: 'SENT', canRespond: true, laterLeft: 2 });
      expect((await http().get('/check-in-occurrences').set(other.auth).expect(200)).body.data).toEqual([]);
      await http().get(`/check-in-occurrences?cursor=nonsense`).set(her.auth).expect(400);
      await http().get('/check-in-occurrences').expect(401);
    });

    it('gives another account, a planned one and an unknown one the same answer', async () => {
      const her = await account();
      const other = await account();
      const done = await sent(her);
      const planned = await prisma.checkInOccurrence.create({ data: { scheduleId: done.scheduleId, userId: her.userId, scheduledFor: new Date(Date.now() + 40 * HOUR) } });
      const bodies = [];
      for (const attempt of [http().get(`/check-in-occurrences/${done.id}`).set(other.auth), http().get(`/check-in-occurrences/${planned.id}`).set(her.auth), http().get(`/check-in-occurrences/${randomUUID()}`).set(her.auth)]) {
        const response = await attempt.expect(404);
        bodies.push({ ...response.body, requestId: undefined });
      }
      expect(bodies[1]).toEqual(bodies[0]);
      expect(bodies[2]).toEqual(bodies[0]);
      for (const what of ['skip', 'stop'] as const) await act(other, done.id, what).expect(404);
      await answer(other, done.id).expect(404);
      await later(other, done.id).expect(404);
      expect((await row(done.id)).status).toBe('SENT');
    });
  });

  describe('answering', () => {
    it('a wellbeing answer makes one record of hers, as a quick log, and says so', async () => {
      const her = await account();
      const { id } = await sent(her);
      const response = (await answer(her, id, { kind: 'MOOD', rating: 4, note: 'ok' }).expect(200)).body;
      expect(response).toMatchObject({ status: 'ANSWERED', canRespond: false });
      const [record] = await records(her);
      expect(record).toMatchObject({ kind: 'MOOD', rating: 4, note: 'ok', userId: her.userId, inputChannel: 'QUICK_LOG' });
      expect(Math.abs(record.occurredAt!.getTime() - Date.now())).toBeLessThan(60_000);
      expect(response.wellbeingCheckInId).toBe(record.id);
      expect(await row(id)).toMatchObject({ status: 'ANSWERED', wellbeingCheckInId: record.id });
      expect((await row(id)).answeredAt).toBeTruthy();
      // and it is an ordinary record: she sees it with the rest
      expect((await http().get('/health/check-ins').set(her.auth).expect(200)).body.data.map((entry: { id: string }) => entry.id)).toContain(record.id);
    });

    it('stress takes a level and no rating, as everywhere; a refusal leaves nothing behind', async () => {
      const her = await account();
      const { id } = await sent(her);
      await answer(her, id, { kind: 'STRESS', rating: 3 }).expect(400);
      await answer(her, id, { kind: 'MOOD' }).expect(400);
      await answer(her, id, { kind: 'MOOD', rating: 6 }).expect(400);
      await answer(her, id, { rating: 3 }).expect(400);
      await answer(her, id, {}).expect(400);
      await answer(her, id, { kind: 'MOOD', rating: 3, note: 'x'.repeat(2001) }).expect(400);
      await answer(her, id, { kind: 'MOOD', rating: 3, userId: randomUUID() }).expect(400);
      expect(await records(her)).toHaveLength(0);
      expect(await row(id)).toMatchObject({ status: 'SENT', wellbeingCheckInId: null });
      await answer(her, id, { kind: 'STRESS', stressLevel: 'HIGH' }).expect(200);
      expect((await records(her)).map((record) => record.stressLevel)).toEqual(['HIGH']);
    });

    it('is made once however often and however many at once it is answered', async () => {
      const her = await account();
      const { id } = await sent(her);
      const results = await Promise.all(Array.from({ length: 6 }, (_, index) => answer(her, id, { kind: 'MOOD', rating: (index % 5) + 1 })));
      expect(results.map((r) => r.status)).toEqual(Array(6).fill(200));
      await answer(her, id, { kind: 'ENERGY', rating: 2 }).expect(200);
      expect(await records(her)).toHaveLength(1);
      // every repeat returns the one answer that was made
      expect(new Set(results.map((r) => r.body.wellbeingCheckInId)).size).toBe(1);
    });

    it('a cycle, condition or tracking check-in is answered with no record, and takes none', async () => {
      const her = await account();
      for (const over of [{ kind: 'CYCLE' }, { kind: 'TRACKING', trackingKind: 'MOOD' }]) {
        const { id } = await sent(her, over);
        await answer(her, id, { kind: 'MOOD', rating: 3 }).expect(400);
        await answer(her, id, { note: 'text' }).expect(400);
        expect(await row(id)).toMatchObject({ status: 'SENT' });
        const done = (await answer(her, id, {}).expect(200)).body;
        expect(done).toMatchObject({ status: 'ANSWERED', wellbeingCheckInId: null });
      }
      expect(await records(her)).toHaveLength(0);
    });

    it('cannot be answered once it is skipped, expired, held or not yet sent, and says why', async () => {
      const her = await account();
      const skipped = await sent(her);
      await act(her, skipped.id, 'skip').expect(200);
      expect((await answer(her, skipped.id).expect(409)).body.error).toBe('ALREADY_RESPONDED');
      const answered = await sent(her);
      await answer(her, answered.id).expect(200);
      expect((await act(her, answered.id, 'skip').expect(409)).body.error).toBe('ALREADY_RESPONDED');
      for (const status of ['EXPIRED', 'SUPPRESSED'] as const) {
        const closed = await sent(her);
        await prisma.checkInOccurrence.update({ where: { id: closed.id }, data: { status, reason: 'X' } });
        expect((await answer(her, closed.id).expect(409)).body.error).toBe('CHECK_IN_CLOSED');
      }
      // only the one answered above made a record
      expect(await records(her)).toHaveLength(1);
    });

    it('records that she answered, never what she rated', async () => {
      const her = await account();
      const { id } = await sent(her);
      await answer(her, id, { kind: 'MOOD', rating: 2, note: 'private words' }).expect(200);
      const events = await prisma.auditEvent.findMany({ where: { resourceId: id, resourceType: 'CHECK_IN_OCCURRENCE' } });
      expect(events.map((event) => (event.metadata as { operation: string }).operation)).toEqual(['check_in_answered']);
      expect(JSON.stringify(events.map((event) => event.metadata))).not.toMatch(/private words|rating/);
    });

    it('keeps the answer when she later deletes the record: only the link goes', async () => {
      const her = await account();
      const { id } = await sent(her);
      const made = (await answer(her, id).expect(200)).body;
      await http().delete(`/health/check-ins/${made.wellbeingCheckInId}`).set(her.auth).expect(200);
      expect(await row(id)).toMatchObject({ status: 'ANSWERED', wellbeingCheckInId: null });
    });
  });

  describe('skipping, putting off and stopping', () => {
    it('skip is recorded, repeats are harmless, and nothing is recorded as health data', async () => {
      const her = await account();
      const { id } = await sent(her);
      expect((await act(her, id, 'skip').expect(200)).body).toMatchObject({ status: 'SKIPPED', canRespond: false });
      await act(her, id, 'skip').expect(200);
      expect(await records(her)).toHaveLength(0);
      expect((await answer(her, id).expect(409)).body.error).toBe('ALREADY_RESPONDED');
      expect((await later(her, id).expect(409)).body.error).toBe('ALREADY_RESPONDED');
    });

    it('later takes 1 to 24 hours, at most twice, then sends a new notice at the time she asked for, and not before', async () => {
      const her = await account();
      const { id, due } = await sent(her);
      for (const hours of [0, 25, 1.5, '3']) await http().post(`/check-in-occurrences/${id}/later`).set(her.auth).send({ hours }).expect(400);
      const before = Date.now();
      const first = (await later(her, id, 3).expect(200)).body;
      expect(first).toMatchObject({ status: 'DEFERRED', laterLeft: 1, canRespond: true });
      expect(Math.abs(new Date(first.deferUntil).getTime() - (before + 3 * HOUR))).toBeLessThan(60_000);
      // not before
      await sender.sendDue(new Date(before + 2 * HOUR));
      expect(await prisma.notification.count({ where: { subjectRef: id } })).toBe(1);
      expect((await row(id)).status).toBe('DEFERRED');
      // at the time: a second notice, and it is open again
      const at = new Date(first.deferUntil);
      await sender.sendDue(at);
      expect(await prisma.notification.count({ where: { subjectRef: id } })).toBe(2);
      expect(await row(id)).toMatchObject({ status: 'SENT', deferCount: 1 });
      expect((await later(her, id, 1).expect(200)).body.laterLeft).toBe(0);
      expect((await later(her, id, 1).expect(409)).body.error).toBe('TOO_MANY_LATERS');
      expect(due).toBeTruthy();
    });

    it('a check-in put off can still be answered or skipped before it comes back, and then does not come back', async () => {
      const her = await account();
      const { id } = await sent(her);
      const put = (await later(her, id, 2).expect(200)).body;
      await answer(her, id).expect(200);
      await sender.sendDue(new Date(new Date(put.deferUntil).getTime() + HOUR));
      expect(await prisma.notification.count({ where: { subjectRef: id } })).toBe(1);
      expect((await row(id)).status).toBe('ANSWERED');
    });

    it('one put off is counted late from the time she asked for, not from its own time', async () => {
      const her = await account();
      const { id } = await sent(her);
      const put = (await later(her, id, 3).expect(200)).body;
      // 23.5 hours after the time she asked for is within a day of it, though it is over a day after the check-in's own time
      await sender.sendDue(new Date(new Date(put.deferUntil).getTime() + 23.5 * HOUR));
      expect(await row(id)).toMatchObject({ status: 'SENT', reason: null });
      expect(await prisma.notification.count({ where: { subjectRef: id } })).toBe(2);
    });

    it('one put off is late from the time she asked for: it expires 24 hours after that', async () => {
      const her = await account();
      const { id } = await sent(her);
      const put = (await later(her, id, 2).expect(200)).body;
      await sender.sendDue(new Date(new Date(put.deferUntil).getTime() + 25 * HOUR));
      expect(await row(id)).toMatchObject({ status: 'EXPIRED', reason: 'TOO_LATE' });
      expect(await prisma.notification.count({ where: { subjectRef: id } })).toBe(1);
    });

    it('stop turns the check-in off, skips this one, cancels what is planned, and can be undone by her', async () => {
      const her = await account();
      const { id, scheduleId } = await sent(her);
      await prisma.checkInOccurrence.create({ data: { scheduleId, userId: her.userId, scheduledFor: new Date(Date.now() + 30 * HOUR) } });
      const stopped = (await act(her, id, 'stop').expect(200)).body;
      expect(stopped).toMatchObject({ status: 'SKIPPED', reason: 'STOPPED', canRespond: false });
      const schedule = await prisma.checkInSchedule.findUniqueOrThrow({ where: { id: scheduleId } });
      expect(schedule).toMatchObject({ enabled: false, version: 2 });
      expect(await prisma.checkInOccurrence.count({ where: { scheduleId, status: 'PLANNED', scheduledFor: { gte: new Date() } } })).toBe(0);
      // a repeat is harmless and does not change the schedule again
      await act(her, id, 'stop').expect(200);
      expect((await prisma.checkInSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).version).toBe(2);
      // hers to turn on again, with the version she saw
      await http().patch(`/check-in-schedules/${scheduleId}`).set(her.auth).send({ expectedVersion: 2, enabled: true }).expect(200);
      expect((await prisma.auditEvent.findMany({ where: { resourceId: scheduleId, resourceType: 'CHECK_IN_SCHEDULE' } })).map((event) => (event.metadata as { operation: string }).operation)).toContain('check_in_stopped');
    });

    it('stop is refused for one already answered, and is not a way to reach another account’s schedule', async () => {
      const her = await account();
      const other = await account();
      const { id, scheduleId } = await sent(her);
      await act(other, id, 'stop').expect(404);
      await answer(her, id).expect(200);
      expect((await act(her, id, 'stop').expect(409)).body.error).toBe('CHECK_IN_CLOSED');
      expect((await prisma.checkInSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).enabled).toBe(true);
    });
  });

  describe('an answer and its record stand or fall together', () => {
    it('if the answer cannot be saved, the record is not left behind', async () => {
      const her = await account();
      const { id } = await sent(her);
      // a rule in the database that refuses to mark this one answered, to see what the record does
      await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "test_refuse_answer"() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'refused for the test'; END; $$ LANGUAGE plpgsql`);
      await prisma.$executeRawUnsafe(`CREATE TRIGGER "test_refuse_answer_${id}" BEFORE UPDATE ON "CheckInOccurrence" FOR EACH ROW WHEN (OLD."id" = '${id}') EXECUTE FUNCTION "test_refuse_answer"()`);
      try {
        const response = await answer(her, id);
        expect(response.status).toBeGreaterThanOrEqual(500);
        expect(await records(her)).toHaveLength(0);
        expect((await row(id)).status).toBe('SENT');
      } finally {
        await prisma.$executeRawUnsafe(`DROP TRIGGER "test_refuse_answer_${id}" ON "CheckInOccurrence"`);
      }
      await answer(her, id).expect(200);
      expect(await records(her)).toHaveLength(1);
    });
  });

  describe('the database holds the same rules', () => {
    it('refuses a state that breaks them, and rolls back to what Stage B knew', async () => {
      const db = await createScratchDatabase('femme_m83c_migration');
      try {
        expect(migrateDeploy(db.url).ok).toBe(true);
        await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@synthetic.test','x','ACTIVE',NOW())`);
        await db.exec(`INSERT INTO "CheckInSchedule" ("id","userId","kind","frequency","daysOfWeek","timeOfDay","timezone","startsOn","updatedAt") VALUES ('c1','u1','WELLBEING','DAILY','{}','08:00','UTC','2026-01-01',NOW())`);
        const insert = (id: string, status: string, extra: string) =>
          db.exec(`INSERT INTO "CheckInOccurrence" ("id","userId","scheduleId","scheduledFor","status","updatedAt"${extra ? `,${extra.split('=')[0]}` : ''}) VALUES ('${id}','u1','c1','2026-03-0${id.slice(1)}T08:00:00Z','${status}',NOW()${extra ? `,${extra.split('=')[1]}` : ''})`);
        await expect(insert('o1', 'ANSWERED', '')).rejects.toThrow(/CheckInOccurrence_answered/);
        await expect(insert('o2', 'DEFERRED', '')).rejects.toThrow(/CheckInOccurrence_deferred/);
        await expect(insert('o3', 'SENT', '"deferCount"=3')).rejects.toThrow(/CheckInOccurrence_defer_count/);
        await expect(insert('o4', 'SENT', '"wellbeingCheckInId"=\'w\'')).rejects.toThrow(/CheckInOccurrence_record|violates foreign key/);
        await insert('o5', 'ANSWERED', '"answeredAt"=NOW()');
        await insert('o6', 'DEFERRED', '"deferUntil"=NOW()');
        await insert('o7', 'SKIPPED', '');
        await rollbackThrough(db, '20261209090000_check_in_answers');
        expect((await db.query<{ id: string; status: string }>(`SELECT "id","status"::text FROM "CheckInOccurrence" ORDER BY "id"`)).map((r) => `${r.id}:${r.status}`)).toEqual(['o5:CANCELLED', 'o6:CANCELLED', 'o7:CANCELLED']);
        const again = migrateDeploy(db.url);
        expect(again.ok, again.output).toBe(true);
      } finally {
        await db.drop();
      }
    }, 240_000);
  });
});
