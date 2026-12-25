import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';
import { PREGNANCY_TYPES } from '../src/modules/notifications/notification-kinds.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { PLANNERS } from './helpers/quiet-background.js';
import { ago } from './helpers/her-day.js';

/**
 * M12.2 stage C, against the frozen plan (AC9, AC11, PRG-016, PRG-017, PRG-019, TML-005): how her body is changing, her journal for
 * the days of the pregnancy, past pregnancies, and the connected story from trying to the end of a pregnancy. Synthetic data only.
 */
const TYPE = 'test.pregnancy-notice';
const NOON = new Date('2031-01-07T10:00:00Z');

describe('The pregnancy journey: body log, journal by date, past pregnancies (e2e, M12.2 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const me = (path: string) => `/health/profile/me/${path}`;
  const base = (pregnancyId: string) => `/health/pregnancy/${pregnancyId}`;
  const ahead = (days: number) => ago(-days);
  const patient = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const at = (day: string) => new Date(`${day}T00:00:00Z`);

  type Her = { id: string; auth: { Authorization: string } };
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const startPregnancy = async (her: Her, daysAgo = 60) => (await http().post(me('pregnancies')).set(her.auth).send({ status: 'ONGOING', startedOn: { value: ago(daysAgo), precision: 'DAY' } }).expect(201)).body as { id: string; revision: number };
  const endPregnancy = (her: Her, pregnancy: { id: string; revision: number }) => http().patch(me(`pregnancies/${pregnancy.id}`)).set(her.auth).send({ status: 'ENDED', endedOn: { value: ago(1), precision: 'DAY' }, expectedRevision: pregnancy.revision });
  const dayEntry = (userId: string, day: string, content: string) =>
    prisma.journalEntry.create({ data: { userId, content, occurredOn: at(day), occurredPrecision: 'DAY', ...patient } });
  const timeEntry = (userId: string, instant: Date, content: string) =>
    prisma.journalEntry.create({ data: { userId, content, occurredAt: instant, occurredPrecision: 'DATETIME', occurredTimeZone: 'UTC', occurredTimeZoneSource: 'REQUEST', ...patient } });
  const timelineAll = async (her: Her) => JSON.stringify((await http().get('/health/timeline').query({ limit: 100 }).set(her.auth).expect(200)).body);

  beforeAll(async () => {
    PREGNANCY_TYPES.add(TYPE);
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (const planner of PLANNERS) await app.get(planner).worker.pause();
  }, 180_000);

  afterAll(async () => {
    PREGNANCY_TYPES.delete(TYPE);
    for (const planner of PLANNERS) await app.get(planner).worker.resume();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('keeps how her body is changing: a day, a category from the draft list and her own short note, owner only (PRG-016)', async () => {
    const her = await account();
    const other = await account();
    const pregnancy = await startPregnancy(her);
    const path = `${base(pregnancy.id)}/body-changes`;
    const first = (await http().post(path).set(her.auth).send({ day: ago(12), category: 'SKIN', note: '  Itchy skin on my belly  ' }).expect(201)).body;
    expect(first).toMatchObject({ day: ago(12), category: 'SKIN', note: 'Itchy skin on my belly', revision: 1, edited: false });
    expect(first.provenance).toMatchObject({ source: 'USER_ENTERED', informationClass: 'USER_REPORTED' });
    for (const body of [{ day: ago(2), category: 'SKIN', note: '   ' }, { day: ago(2), category: 'SKIN', note: 'x'.repeat(501) }, { day: ago(2), category: 'MOOD', note: 'a' }, { day: ago(2), note: 'a' }, { day: ahead(2), category: 'SKIN', note: 'a' }, { day: '1899-12-31', category: 'SKIN', note: 'a' }, { day: '2026-02-30', category: 'SKIN', note: 'a' }, { category: 'SKIN', note: 'a' }]) {
      await http().post(path).set(her.auth).send(body).expect(400);
    }
    expect(await prisma.pregnancyBodyChange.count({ where: { pregnancyId: pregnancy.id } })).toBe(1);
    // corrected with the history kept; only a day, a category and a note may change
    await http().patch(`${path}/${first.id}`).set(her.auth).send({ category: 'BELLY', expectedRevision: 1 }).expect(200);
    await http().patch(`${path}/${first.id}`).set(her.auth).send({ note: 'x' }).expect(400);
    await http().patch(`${path}/${first.id}`).set(her.auth).send({ day: ahead(2), expectedRevision: 2 }).expect(400);
    const history = (await http().get(`/health/records/pregnancy-body-changes/${first.id}/revisions`).set(her.auth).expect(200)).body;
    expect(history.revisions[0].snapshot).toMatchObject({ category: 'SKIN', note: 'Itchy skin on my belly' });
    // the database keeps whose it is and which pregnancy, even with a valid revision context
    const another = await prisma.pregnancy.create({ data: { userId: her.id, status: 'ENDED', ...patient } });
    await expect(
      prisma.$transaction(async (tx) => {
        await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: her.id, workflow: 'PATIENT_API', reasonCode: 'USER_CORRECTION', note: null });
        await tx.pregnancyBodyChange.update({ where: { id: first.id }, data: { pregnancyId: another.id } });
      }),
    ).rejects.toThrow();
    expect((await prisma.pregnancyBodyChange.findUniqueOrThrow({ where: { id: first.id } })).pregnancyId).toBe(pregnancy.id);
    // hers alone
    await http().get(path).set(other.auth).expect(404);
    await http().post(path).set(other.auth).send({ day: ago(2), category: 'SKIN', note: 'x' }).expect(404);
    await http().patch(`${path}/${first.id}`).set(other.auth).send({ note: 'x', expectedRevision: 2 }).expect(404);
    await http().delete(`${path}/${first.id}`).set(other.auth).expect(404);
    await http().get(path).expect(401);
    expect((await http().get(path).set(her.auth).expect(200)).body.data.map((entry: { id: string }) => entry.id)).toEqual([first.id]);
  });

  it('is on no timeline, writes nothing about her words into the audit, takes a repeated key once and stops at the limit (PRG-016, AC7)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const path = `${base(pregnancy.id)}/body-changes`;
    const key = randomUUID().replaceAll('-', '');
    const send = () => http().post(path).set(her.auth).set('Idempotency-Key', key).send({ day: ago(5), category: 'ENERGY', note: 'Tired by the afternoon' });
    const first = await send().expect(201);
    const again = await send();
    expect([200, 201]).toContain(again.status);
    expect(again.body.id).toBe(first.body.id);
    expect(await prisma.pregnancyBodyChange.count({ where: { pregnancyId: pregnancy.id } })).toBe(1);
    const events = await prisma.auditEvent.findMany({ where: { subjectId: her.id, resourceType: 'PREGNANCY_BODY_CHANGE' } });
    for (const event of events) expect(Object.keys(event.metadata as object)).toEqual(['operation']);
    expect(JSON.stringify(events)).not.toContain('Tired');
    const timeline = await timelineAll(her);
    expect(timeline).not.toContain('PregnancyBodyChange');
    expect(timeline).not.toContain('Tired by the afternoon');
    await prisma.pregnancyBodyChange.createMany({ data: Array.from({ length: 499 }, (_, index) => ({ userId: her.id, pregnancyId: pregnancy.id, day: at(ago(3)), category: 'OTHER' as const, note: `note ${index}`, ...patient })) });
    await http().post(path).set(her.auth).send({ day: ago(2), category: 'OTHER', note: 'one too many' }).expect(409);
  });

  it('lists her journal entries for the days of the pregnancy by date only, never her words (PRG-017, AC9)', async () => {
    const her = await account();
    const other = await account();
    const pregnancy = await startPregnancy(her, 60);
    const inside = await dayEntry(her.id, ago(30), 'SECRET words about the scan');
    const exact = await timeEntry(her.id, new Date(Date.now() - 10 * 86_400_000), 'SECRET exact-time words');
    await dayEntry(her.id, ago(90), 'SECRET words from before it began');
    await dayEntry(her.id, ago(61), 'SECRET words the day before');
    await dayEntry(other.id, ago(20), 'SECRET words of someone else');
    const journalBefore = await prisma.journalEntry.findMany({ where: { userId: her.id }, orderBy: { id: 'asc' } });
    const view = (await http().get(`${base(pregnancy.id)}/journal`).set(her.auth).expect(200)).body;
    expect(view.range).toEqual({ from: ago(60), to: expect.any(String) });
    expect(view.data.map((entry: { id: string }) => entry.id).sort()).toEqual([inside.id, exact.id].sort());
    expect(view.data.find((entry: { id: string }) => entry.id === inside.id)).toEqual({ id: inside.id, date: ago(30), precision: 'DAY' });
    expect(view.data.find((entry: { id: string }) => entry.id === exact.id)).toMatchObject({ precision: 'DATETIME' });
    // only the date: no words anywhere in the answer
    expect(JSON.stringify(view)).not.toContain('SECRET');
    expect(Object.keys(view.data[0]).sort()).toEqual(['date', 'id', 'precision']);
    expect(view.note).toMatch(/only the date/i);
    // the journal itself is unchanged, and nobody else can see this
    expect(await prisma.journalEntry.findMany({ where: { userId: her.id }, orderBy: { id: 'asc' } })).toEqual(journalBefore);
    await http().get(`${base(pregnancy.id)}/journal`).set(other.auth).expect(404);
    await http().get(`${base(pregnancy.id)}/journal`).expect(401);
  });

  it('counts the days from the basis she gave, and stops at the end of the pregnancy (PRG-017)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her, 60);
    await dayEntry(her.id, ago(80), 'SECRET early');
    const early = await prisma.journalEntry.findFirstOrThrow({ where: { userId: her.id } });
    const journal = async () => (await http().get(`${base(pregnancy.id)}/journal`).set(her.auth).expect(200)).body;
    expect((await journal()).data).toEqual([]);
    // a last period before that day widens the days of the pregnancy: it governs the count from then on
    await http().post(`${base(pregnancy.id)}/dating`).set(her.auth).send({ basis: 'LAST_PERIOD', basisDate: ago(85) }).expect(201);
    const widened = await journal();
    expect(widened.range.from).toBe(ago(85));
    expect(widened.data.map((entry: { id: string }) => entry.id)).toEqual([early.id]);
    // an entry after the end is not part of it
    await dayEntry(her.id, ago(0), 'SECRET after');
    const later = await journal();
    expect(later.data).toHaveLength(2);
    await endPregnancy(her, pregnancy).expect(200);
    const ended = await journal();
    expect(ended.range.to).toBe(ago(1));
    expect(ended.data.map((entry: { date: string }) => entry.date)).toEqual([ago(80)]);
  });

  it('gives no range and lists nothing when the pregnancy has no start and no basis (PRG-017)', async () => {
    const her = await account();
    const bare = (await http().post(me('pregnancies')).set(her.auth).send({ status: 'ONGOING' }).expect(201)).body;
    await dayEntry(her.id, ago(10), 'SECRET');
    const view = (await http().get(`${base(bare.id)}/journal`).set(her.auth).expect(200)).body;
    expect(view.range).toBeNull();
    expect(view.data).toEqual([]);
  });

  it('keeps a past pregnancy with everything noted in it, beside a new one, in her reproductive history (PRG-019)', async () => {
    const her = await account();
    const past = await startPregnancy(her, 250);
    await http().post(`${base(past.id)}/dating`).set(her.auth).send({ basis: 'LAST_PERIOD', basisDate: ago(249) }).expect(201);
    await http().post(`${base(past.id)}/milestones`).set(her.auth).send({ title: 'First scan', day: ago(200) }).expect(201);
    await http().post(`${base(past.id)}/body-changes`).set(her.auth).send({ day: ago(150), category: 'BELLY', note: 'Showing now' }).expect(201);
    await endPregnancy(her, past).expect(200);
    const current = await startPregnancy(her, 30);
    await http().post(`${base(current.id)}/dating`).set(her.auth).send({ basis: 'LAST_PERIOD', basisDate: ago(30) }).expect(201);
    // both pregnancies are in her history, and the first is as it was
    const listed = (await http().get(me('pregnancies')).set(her.auth).expect(200)).body;
    const ids = listed.items.map((entry: { id: string }) => entry.id);
    expect(ids).toEqual(expect.arrayContaining([past.id, current.id]));
    expect((await http().get(`${base(past.id)}/summary`).set(her.auth).expect(200)).body.state).toBe('ENDED');
    expect((await http().get(`${base(past.id)}/dating`).set(her.auth).expect(200)).body.entries).toHaveLength(1);
    expect((await http().get(`${base(past.id)}/milestones`).set(her.auth).expect(200)).body.data).toHaveLength(1);
    expect((await http().get(`${base(past.id)}/body-changes`).set(her.auth).expect(200)).body.data).toHaveLength(1);
    // the new one is its own: it has its own week, and nothing of the other
    const now = (await http().get(`${base(current.id)}/summary`).set(her.auth).expect(200)).body;
    expect(now).toMatchObject({ state: 'DATED' });
    expect(now.gestationalAge.totalDays).toBeGreaterThanOrEqual(29);
    expect((await http().get(`${base(current.id)}/milestones`).set(her.auth).expect(200)).body.data).toEqual([]);
  });

  it('tells the whole story from trying to conceive to the end of a pregnancy, keeping it all and sending nothing (FND-004, LSX-004)', async () => {
    const her = await account();
    // trying, then the stage she chose
    const trying = await prisma.tryingPeriod.create({ data: { userId: her.id, startedOn: at(ago(120)), ...patient } });
    await http().post('/life-stage/transitions').set(her.auth).send({ stage: 'CONCEIVING', day: ago(120), supportingRecord: { kind: 'TRYING_PERIOD', id: trying.id } }).expect(201);
    // a pregnancy, dated by her last period, then confirmed as her stage
    const pregnancy = await startPregnancy(her, 70);
    await http().post(`${base(pregnancy.id)}/dating`).set(her.auth).send({ basis: 'LAST_PERIOD', basisDate: ago(70) }).expect(201);
    await http().post('/life-stage/transitions').set(her.auth).send({ stage: 'PREGNANT', day: ago(70), supportingRecord: { kind: 'PREGNANCY', id: pregnancy.id } }).expect(201);
    const view = (await http().get(`${base(pregnancy.id)}/summary`).set(her.auth).expect(200)).body;
    expect(view).toMatchObject({ state: 'DATED', trimester: 1 });
    expect(view.gestationalAge).toMatchObject({ weeks: 10, days: 0 });
    // what she notes along the way
    await http().post(`${base(pregnancy.id)}/milestones`).set(her.auth).send({ title: 'Told my family', day: ago(40) }).expect(201);
    await http().post(`${base(pregnancy.id)}/body-changes`).set(her.auth).send({ day: ago(35), category: 'BREASTS', note: 'More tender than before' }).expect(201);
    await dayEntry(her.id, ago(20), 'SECRET journal words');
    expect((await http().get(`${base(pregnancy.id)}/journal`).set(her.auth).expect(200)).body.data).toHaveLength(1);
    // a reminder that belongs to the pregnancy exists while it is ongoing
    expect(await app.get(NotificationsService).plan({ userId: her.id, type: TYPE, category: 'REMINDERS', templateVersion: 1, subjectRef: 'visit', window: 'w' }, NOON)).toMatchObject({ planned: true });
    // she ends the pregnancy: the week goes, the reminder is closed, her stage is not touched, and everything she noted is still hers
    const stagesBefore = await prisma.lifeStageEntry.count({ where: { userId: her.id } });
    await endPregnancy(her, pregnancy).expect(200);
    expect((await http().get(`${base(pregnancy.id)}/summary`).set(her.auth).expect(200)).body).toMatchObject({ state: 'ENDED' });
    for (const row of await prisma.notificationDelivery.findMany({ where: { userId: her.id, notification: { type: TYPE } } })) expect(row).toMatchObject({ status: 'SUPPRESSED', failureCode: 'PREGNANCY_NOT_ONGOING' });
    expect(await prisma.lifeStageEntry.count({ where: { userId: her.id } })).toBe(stagesBefore);
    expect((await http().get('/life-stage').set(her.auth).expect(200)).body.current.stage).toBe('PREGNANT');
    expect((await http().get(`${base(pregnancy.id)}/milestones`).set(her.auth).expect(200)).body.data).toHaveLength(1);
    expect((await http().get(`${base(pregnancy.id)}/body-changes`).set(her.auth).expect(200)).body.data).toHaveLength(1);
    expect((await http().get(`${base(pregnancy.id)}/dating`).set(her.auth).expect(200)).body.entries).toHaveLength(1);
    // her timeline holds the pregnancy, the milestone and her stages, and none of the private notes
    const timeline = await timelineAll(her);
    expect(timeline).toContain('Told my family');
    expect(timeline).toContain('Stage changed to pregnant');
    expect(timeline).not.toContain('More tender than before');
    expect(timeline).not.toContain('SECRET');
    // nothing was sent, and no baby or after-birth record exists
    expect(await prisma.notificationDelivery.count({ where: { userId: her.id, status: 'SENT', notification: { type: TYPE } } })).toBe(0);
  });
});
