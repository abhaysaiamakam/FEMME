import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';
import { NotificationDispatchService } from '../src/modules/notifications/notification-dispatch.service.js';
import { PREGNANCY_TYPES } from '../src/modules/notifications/notification-kinds.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { PLANNERS } from './helpers/quiet-background.js';

/**
 * M12.1 stage C, against the frozen plan (AC8, AC8a to AC8e, AC9): a pregnancy notification exists, can be queued and can be
 * delivered only while an ongoing pregnancy record exists, whatever her life stage. The kinds used here are made for the test:
 * no pregnancy kind exists yet. Notices are due years ahead so that the application's own scheduled pass never takes them.
 */
const TYPE = 'test.pregnancy-notice';
const OWN = 'security.new-device'; // not pregnancy-tagged; a type with a template
const NOON = new Date('2031-01-07T10:00:00Z');

describe('pregnancy notifications need an ongoing pregnancy record (e2e, M12.1 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const me = (path: string) => `/health/profile/me/${path}`;
  const day = (value: string) => ({ value, precision: 'DAY' });
  const planner = () => app.get(NotificationsService);
  const dispatcher = () => app.get(NotificationDispatchService);

  type Her = { id: string; auth: { Authorization: string } };
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const startPregnancy = async (her: Her) => (await http().post(me('pregnancies')).set(her.auth).send({ status: 'ONGOING', startedOn: day('2026-02-01') }).expect(201)).body as { id: string; revision: number };
  const endPregnancy = (her: Her, pregnancy: { id: string; revision: number }) => http().patch(me(`pregnancies/${pregnancy.id}`)).set(her.auth).send({ status: 'ENDED', endedOn: day('2026-03-01'), expectedRevision: pregnancy.revision });
  const request_ = (her: Her, type = TYPE, subjectRef: string = randomUUID(), window = 'w') => ({ userId: her.id, type, category: 'REMINDERS' as const, templateVersion: 1, subjectRef, window });
  const plan = (her: Her, type = TYPE, subjectRef?: string, now = NOON) => planner().plan(request_(her, type, subjectRef), now);
  const deliveries = (her: Her, type = TYPE) => prisma.notificationDelivery.findMany({ where: { userId: her.id, notification: { type } }, orderBy: { channel: 'asc' } });
  const waiting = (her: Her) => prisma.notificationDelivery.count({ where: { userId: her.id, status: 'SCHEDULED', notification: { type: TYPE } } });
  const stageEvents = (her: Her) => prisma.auditEvent.count({ where: { subjectId: her.id, resourceType: 'LIFE_STAGE_ENTRY' } });

  beforeAll(async () => {
    PREGNANCY_TYPES.add(TYPE);
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (const planner of PLANNERS) await app.get(planner).worker.pause();
  }, 120_000);

  afterAll(async () => {
    PREGNANCY_TYPES.delete(TYPE);
    for (const planner of PLANNERS) await app.get(planner).worker.resume();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('refuses to create one for a woman whose stage says pregnant but who has no ongoing pregnancy record (AC8a, AC8b)', async () => {
    const her = await account();
    await http().post('/life-stage/transitions').set(her.auth).send({ stage: 'PREGNANT' }).expect(201);
    const subject = randomUUID();
    expect(await plan(her, TYPE, subject)).toEqual({ planned: false, reason: 'PREGNANCY_NOT_ONGOING' });
    expect(await planner().deliverNow({ userId: her.id, type: TYPE, subjectRef: subject, window: 'w', templateVersion: 1 }, NOON)).toEqual({ planned: false, reason: 'PREGNANCY_NOT_ONGOING' });
    expect(await prisma.notification.count({ where: { userId: her.id } })).toBe(0);
    // nothing was written, so the duplicate key is still free: the same request is planned once a record exists
    await startPregnancy(her);
    expect(await plan(her, TYPE, subject)).toMatchObject({ planned: true });
  });

  it('lets confirming "pregnancy ended" without a record succeed, and then no notification can be created or delivered (AC8b, AC8c)', async () => {
    const her = await account();
    const before = await prisma.pregnancy.count({ where: { userId: her.id } });
    const res = await http().post('/life-stage/transitions').set(her.auth).send({ stage: 'PREGNANCY_ENDED' }).expect(201);
    expect(res.body.stage).toBe('PREGNANCY_ENDED');
    // it creates no pregnancy record and no notification, and sends nothing
    expect(await prisma.pregnancy.count({ where: { userId: her.id } })).toBe(before);
    expect(await prisma.notification.count({ where: { userId: her.id } })).toBe(0);
    expect(await plan(her)).toEqual({ planned: false, reason: 'PREGNANCY_NOT_ONGOING' });
    expect(await dispatcher().dispatch(NOON)).toBeDefined();
    expect(await prisma.notificationDelivery.count({ where: { userId: her.id } })).toBe(0);
    // the record decides, not the stage: an ongoing record allows creation even while her stage says "pregnancy ended"
    await startPregnancy(her);
    expect(await plan(her)).toMatchObject({ planned: true });
    // her stage was never touched by any of it
    expect((await http().get('/life-stage').set(her.auth).expect(200)).body.current.stage).toBe('PREGNANCY_ENDED');
  });

  it('creates one while an ongoing record exists, and ending it closes every waiting delivery without touching her stage or her own reminders (AC8, AC8a)', async () => {
    const her = await account();
    await http().post('/life-stage/transitions').set(her.auth).send({ stage: 'PREGNANT', day: '2026-02-01' }).expect(201);
    const pregnancy = await startPregnancy(her);
    const first = await plan(her, TYPE, 'a');
    const second = await plan(her, TYPE, 'b');
    const third = await plan(her, TYPE, 'c');
    const fourth = await plan(her, TYPE, 'd');
    const own = await plan(her, OWN, 'own');
    for (const outcome of [first, second, third, fourth, own]) expect(outcome).toMatchObject({ planned: true });
    const ids = [first, second, third, fourth].map((outcome) => (outcome as { id: string }).id);
    // scheduled now; delayed to a later time; retrying after a failed attempt; leased by a worker
    await prisma.notificationDelivery.updateMany({ where: { notificationId: ids[1] }, data: { nextAttemptAt: new Date('2031-06-01T00:00:00Z') } });
    await prisma.notificationDelivery.updateMany({ where: { notificationId: ids[2] }, data: { attempts: 2, failureCode: 'DELIVERY_FAILED', nextAttemptAt: new Date('2031-02-01T00:00:00Z') } });
    await prisma.notificationDelivery.updateMany({ where: { notificationId: ids[3] }, data: { nextAttemptAt: new Date(NOON.getTime() + 120_000) } });
    expect(await waiting(her)).toBe((await deliveries(her)).length);
    const ownBefore = await deliveries(her, OWN);
    const stageBefore = await stageEvents(her);
    const notificationsBefore = await prisma.notification.count({ where: { userId: her.id } });

    await endPregnancy(her, pregnancy).expect(200);

    const closed = await deliveries(her);
    expect(closed.length).toBeGreaterThan(0);
    for (const row of closed) expect(row, row.id).toMatchObject({ status: 'SUPPRESSED', failureCode: 'PREGNANCY_NOT_ONGOING', nextAttemptAt: null });
    expect(await waiting(her)).toBe(0);
    // her own reminders are untouched, and so is everything about her stage: no change of stage, no new record, nothing sent
    expect(await deliveries(her, OWN)).toEqual(ownBefore);
    expect(await stageEvents(her)).toBe(stageBefore);
    expect((await http().get('/life-stage').set(her.auth).expect(200)).body.current.stage).toBe('PREGNANT');
    expect(await prisma.notification.count({ where: { userId: her.id } })).toBe(notificationsBefore);
    expect(await prisma.notificationDelivery.count({ where: { userId: her.id, status: 'SENT', notification: { type: TYPE } } })).toBe(0);
    // and no new one can be created
    expect(await plan(her, TYPE, 'e')).toEqual({ planned: false, reason: 'PREGNANCY_NOT_ONGOING' });
    // a later pass sends nothing for it
    await dispatcher().dispatch(new Date('2031-12-31T10:00:00Z'));
    expect(await prisma.notificationDelivery.count({ where: { userId: her.id, status: 'SENT', notification: { type: TYPE } } })).toBe(0);
  });

  it('leaves what is waiting alone while the pregnancy record is still ongoing, however it is edited (AC8)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    await plan(her, TYPE, 'a');
    await plan(her, TYPE, 'b');
    const before = await deliveries(her);
    await http().patch(me(`pregnancies/${pregnancy.id}`)).set(her.auth).send({ plurality: 1, expectedRevision: pregnancy.revision }).expect(200);
    expect(await deliveries(her)).toEqual(before);
    expect(await waiting(her)).toBe(before.length);
  });

  it('stops a delivery at dispatch even when the creation guard and the cancellation have not run: one waiting, delayed, retrying or already leased (AC8d)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const ids: string[] = [];
    for (const subject of ['a', 'b', 'c', 'd']) ids.push(((await plan(her, TYPE, subject)) as { id: string }).id);
    // the record stops being ongoing by a path that does not cancel anything (straight in the database)
    await prisma.$transaction(async (tx) => {
      await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: her.id, workflow: 'PATIENT_API', reasonCode: 'STATUS_CHANGE', note: null });
      await tx.pregnancy.update({ where: { id: pregnancy.id }, data: { status: 'ENDED', endedOn: new Date('2026-03-01T00:00:00Z'), endedPrecision: 'DAY' } });
    });
    expect(await waiting(her)).toBe((await deliveries(her)).length);
    // due now, due later, retrying (earlier attempts), and leased (already claimed once)
    await prisma.notificationDelivery.updateMany({ where: { notificationId: ids[1] }, data: { nextAttemptAt: new Date('2031-01-07T09:00:00Z') } });
    await prisma.notificationDelivery.updateMany({ where: { notificationId: ids[2] }, data: { attempts: 1, failureCode: 'DELIVERY_FAILED', nextAttemptAt: new Date('2031-01-07T09:30:00Z') } });
    await prisma.notificationDelivery.updateMany({ where: { notificationId: ids[3] }, data: { nextAttemptAt: new Date('2031-01-07T09:45:00Z') } });
    for (let pass = 0; pass < 6; pass += 1) if (!Object.keys(await dispatcher().dispatch(new Date('2031-01-07T10:30:00Z'))).length) break;
    for (const row of await deliveries(her)) expect(row, row.id).toMatchObject({ status: 'SUPPRESSED', failureCode: 'PREGNANCY_NOT_ONGOING' });
    expect(await prisma.notificationDelivery.count({ where: { userId: her.id, status: 'SENT' } })).toBe(0);
  });

  it('leaves no deliverable pregnancy notification when creating and ending the pregnancy happen together, in either order and by deleting the record (AC8e)', async () => {
    for (const mode of ['create-first', 'end-first', 'together', 'delete'] as const) {
      for (let round = 0; round < 6; round += 1) {
        const her = await account();
        const pregnancy = await startPregnancy(her);
        const creating = async () => { await plan(her, TYPE, `${mode}-${round}`); };
        const ending = async () => {
          if (mode === 'delete') await http().delete(me(`pregnancies/${pregnancy.id}`)).set(her.auth).expect(200);
          else await endPregnancy(her, pregnancy).expect(200);
        };
        const slow = (work: () => Promise<void>, ms: number) => new Promise<void>((resolve, reject) => setTimeout(() => work().then(resolve, reject), ms));
        await Promise.all(mode === 'end-first' ? [ending(), slow(creating, 3)] : mode === 'create-first' ? [creating(), slow(ending, 3)] : [creating(), ending()]);
        // whichever came first, nothing is waiting to be sent for a pregnancy that is no longer ongoing
        expect(await waiting(her), `${mode} ${round}`).toBe(0);
        expect(await prisma.pregnancy.count({ where: { userId: her.id, status: 'ONGOING' } })).toBe(0);
        // and after it, creation is refused
        expect(await plan(her, TYPE, `after-${mode}-${round}`)).toEqual({ planned: false, reason: 'PREGNANCY_NOT_ONGOING' });
      }
    }
  }, 240_000);

  it('shows a support slot only for "pregnancy ended", and it is empty until a reviewer approves content (D7, LSX-004)', async () => {
    const her = await account();
    const slot = async () => (await http().get('/life-stage').set(her.auth).expect(200)).body.supportResources;
    expect(await slot()).toBeNull();
    await http().post('/life-stage/transitions').set(her.auth).send({ stage: 'PREGNANT' }).expect(201);
    expect(await slot()).toBeNull();
    await http().post('/life-stage/transitions').set(her.auth).send({ stage: 'PREGNANCY_ENDED' }).expect(201);
    expect(await slot()).toEqual({ status: 'NONE_APPROVED', items: [] });
  });
});
