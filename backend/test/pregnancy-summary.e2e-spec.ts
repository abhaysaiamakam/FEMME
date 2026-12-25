import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';
import { STANDARD_MARKERS } from '../src/modules/pregnancy-dating/pregnancy-dating-rules.js';
import { addDays, todayIn } from '../src/modules/pregnancy-dating/pregnancy-dating-summary.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { dayIn } from './helpers/her-day.js';

/** M12.2 stage B, against the frozen plan (AC1 to AC6, AC8): the week, trimester and due date, and her milestones. Synthetic data only. */
describe('Pregnancy summary and milestones (e2e, M12.2 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const me = (path: string) => `/health/profile/me/${path}`;
  const base = (pregnancyId: string) => `/health/pregnancy/${pregnancyId}`;
  /** Her accounts here set UTC explicitly, so her day is the UTC day. */
  const ago = (days: number) => dayIn(new Date(Date.now() - days * 86_400_000), 'UTC');
  const ahead = (days: number) => ago(-days);
  const patient = WORKFLOW_PROVENANCE.patientStructuredEntry;

  type Her = { id: string; auth: { Authorization: string } };
  const account = async (timeZone?: string): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    if (timeZone) await prisma.userPreferences.create({ data: { userId: created.userId, timeZone, language: 'en' } });
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const startPregnancy = async (her: Her) => (await http().post(me('pregnancies')).set(her.auth).send({ status: 'ONGOING', startedOn: { value: ago(60), precision: 'DAY' } }).expect(201)).body as { id: string; revision: number };
  const dateIt = (her: Her, pregnancyId: string, body: object) => http().post(`${base(pregnancyId)}/dating`).set(her.auth).send(body);
  const summary = async (her: Her, pregnancyId: string) => (await http().get(`${base(pregnancyId)}/summary`).set(her.auth).expect(200)).body;
  const timelineItems = async (her: Her) => (await http().get('/health/timeline').query({ types: 'MILESTONE', limit: 100 }).set(her.auth).expect(200)).body.data as Array<Record<string, any>>;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 180_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('shows no week, trimester or due date until she gives a basis, and says what the rules are (AC1, AC2)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const view = await summary(her, pregnancy.id);
    expect(view).toMatchObject({ state: 'NO_BASIS', governing: null, gestationalAge: null, trimester: null, estimatedDueDate: null, method: null, markers: [], otherBases: [] });
    expect(view.rules).toMatchObject({ status: 'DRAFT', reviewed: false });
    expect(view.rules.notice).toMatch(/clinician's dating comes first/i);
    // the start day on the pregnancy record is not a basis: nothing is guessed from it
    expect(JSON.stringify(view)).not.toMatch(/weeks/);
  });

  it('works out the week, trimester and due date from the basis she gave, with its method and the draft marker (AC1, AC2, AC4)', async () => {
    const her = await account('UTC');
    const pregnancy = await startPregnancy(her);
    await dateIt(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(100) }).expect(201);
    const view = await summary(her, pregnancy.id);
    expect(view).toMatchObject({ state: 'DATED', trimester: 2, estimatedDueDate: addDays(ago(100), 280), beyondUsualLength: false });
    expect(view.gestationalAge).toEqual({ totalDays: 100, weeks: 14, days: 2 });
    expect(view.governing).toMatchObject({ basis: 'LAST_PERIOD', fromClinician: false });
    expect(view.method).toMatch(/last period/i);
    expect(view.rules).toMatchObject({ status: 'DRAFT', reviewed: false });
    // the standard markers are worked out from the week, with reached ones marked
    expect(view.markers.map((marker: { label: string }) => marker.label)).toEqual(STANDARD_MARKERS.map((marker) => marker.label));
    expect(view.markers.map((marker: { reached: boolean }) => marker.reached)).toEqual([true, false, false, false, false, false]);
  });

  it('uses her own time zone for today, so that two women with the same date are one day apart at the extremes (AC4)', async () => {
    const east = await account('Pacific/Kiritimati');
    const west = await account('Pacific/Pago_Pago');
    const dating = { basis: 'LAST_PERIOD', basisDate: ago(80) };
    const first = await startPregnancy(east);
    const second = await startPregnancy(west);
    await dateIt(east, first.id, dating).expect(201);
    await dateIt(west, second.id, dating).expect(201);
    const a = await summary(east, first.id);
    const b = await summary(west, second.id);
    const expected = (zone: string) => Math.round((Date.parse(`${todayIn(new Date(), zone)}T00:00:00Z`) - Date.parse(`${ago(80)}T00:00:00Z`)) / 86_400_000) + 80;
    // each is counted to the date where she is; the two differ by the days between those dates
    expect(a.gestationalAge.totalDays - b.gestationalAge.totalDays).toBe(expected('Pacific/Kiritimati') - expected('Pacific/Pago_Pago'));
    expect(a.gestationalAge.totalDays).toBeGreaterThanOrEqual(b.gestationalAge.totalDays);
    expect(a.today).toBe(todayIn(new Date(), 'Pacific/Kiritimati'));
  });

  it('lets a clinician due date govern and be labelled, compares the other bases with it, and re-dates nothing (AC3)', async () => {
    const her = await account('UTC');
    const pregnancy = await startPregnancy(her);
    await dateIt(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(100) }).expect(201);
    await dateIt(her, pregnancy.id, { basis: 'ULTRASOUND', basisDate: ago(30), ageDays: 112 }).expect(201);
    const due = ahead(150);
    await dateIt(her, pregnancy.id, { basis: 'CLINICIAN_DUE_DATE', basisDate: due }).expect(201);
    const rowsBefore = await prisma.pregnancyDating.findMany({ where: { pregnancyId: pregnancy.id }, orderBy: { id: 'asc' } });
    const auditsBefore = await prisma.auditEvent.count({ where: { subjectId: her.id } });
    const view = await summary(her, pregnancy.id);
    expect(view.governing).toMatchObject({ basis: 'CLINICIAN_DUE_DATE', basisDate: due, fromClinician: true });
    expect(view.estimatedDueDate).toBe(due);
    expect(view.method).toMatch(/your clinician gave/i);
    expect(view.otherBases).toHaveLength(2);
    for (const other of view.otherBases) expect(Object.keys(other).sort()).toEqual(['basis', 'differenceDays', 'estimatedDueDate', 'id', 'noted']);
    // nothing was changed by asking, however often
    await summary(her, pregnancy.id);
    expect(await prisma.pregnancyDating.findMany({ where: { pregnancyId: pregnancy.id }, orderBy: { id: 'asc' } })).toEqual(rowsBefore);
    expect(await prisma.auditEvent.count({ where: { subjectId: her.id } })).toBe(auditsBefore);
  });

  it('says a pregnancy is beyond the usual length from the draft threshold (AC4)', async () => {
    const her = await account('UTC');
    const pregnancy = await startPregnancy(her);
    await dateIt(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(293) }).expect(201);
    expect((await summary(her, pregnancy.id)).beyondUsualLength).toBe(false);
    await prisma.pregnancyDating.deleteMany({ where: { pregnancyId: pregnancy.id } });
    await dateIt(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(294) }).expect(201);
    const view = await summary(her, pregnancy.id);
    expect(view).toMatchObject({ beyondUsualLength: true, trimester: 3 });
  });

  it('shows nothing of the week once the pregnancy has ended, and nothing of how it went (AC6)', async () => {
    const her = await account('UTC');
    const pregnancy = await startPregnancy(her);
    await dateIt(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(100) }).expect(201);
    expect((await summary(her, pregnancy.id)).state).toBe('DATED');
    await http().patch(me(`pregnancies/${pregnancy.id}`)).set(her.auth).send({ status: 'ENDED', endedOn: { value: ago(1), precision: 'DAY' }, outcome: 'MISCARRIAGE', expectedRevision: pregnancy.revision }).expect(200);
    const view = await summary(her, pregnancy.id);
    expect(view.state).toBe('ENDED');
    for (const key of ['gestationalAge', 'trimester', 'estimatedDueDate', 'method', 'markers', 'governing', 'otherBases']) expect(Object.keys(view), key).not.toContain(key);
    expect(view.pregnancy).toEqual({ id: pregnancy.id, status: 'ENDED' });
    const text = JSON.stringify(view).toLowerCase();
    for (const word of ['miscarriage', 'outcome', 'loss', 'week', 'trimester']) expect(text).not.toContain(word);
  });

  it('is hers alone (AC7)', async () => {
    const her = await account();
    const other = await account();
    const pregnancy = await startPregnancy(her);
    const missing = await http().get(`${base('missing')}/summary`).set(other.auth).expect(404);
    const foreign = await http().get(`${base(pregnancy.id)}/summary`).set(other.auth).expect(404);
    expect(foreign.body.message).toBe(missing.body.message);
    await http().get(`${base(pregnancy.id)}/summary`).expect(401);
  });

  it('keeps her own milestones: a short title and a day, owner only, with history, on any of her pregnancies (AC8)', async () => {
    const her = await account();
    const other = await account();
    const pregnancy = await startPregnancy(her);
    const path = `${base(pregnancy.id)}/milestones`;
    const first = (await http().post(path).set(her.auth).send({ title: '  First scan  ', day: ago(20) }).expect(201)).body;
    expect(first).toMatchObject({ title: 'First scan', day: ago(20), revision: 1, edited: false });
    expect(first.provenance).toMatchObject({ source: 'USER_ENTERED', informationClass: 'USER_REPORTED' });
    // blank, too long, a bad or future day: refused, nothing written
    for (const body of [{ title: '   ', day: ago(2) }, { title: 'x'.repeat(121), day: ago(2) }, { title: 'a', day: ahead(3) }, { title: 'a', day: '1899-12-31' }, { title: 'a', day: '2026-02-30' }, { day: ago(2) }, { title: 'a' }]) {
      await http().post(path).set(her.auth).send(body).expect(400);
    }
    expect(await prisma.pregnancyMilestone.count({ where: { pregnancyId: pregnancy.id } })).toBe(1);
    // she may correct it, with the history kept
    await http().patch(`${path}/${first.id}`).set(her.auth).send({ title: 'First scan, with my partner', expectedRevision: 1 }).expect(200);
    await http().patch(`${path}/${first.id}`).set(her.auth).send({ title: 'x' }).expect(400);
    await http().patch(`${path}/${first.id}`).set(her.auth).send({ day: ahead(2), expectedRevision: 2 }).expect(400);
    const history = (await http().get(`/health/records/pregnancy-milestones/${first.id}/revisions`).set(her.auth).expect(200)).body;
    expect(history.revisions[0].snapshot).toMatchObject({ title: 'First scan' });
    // the database keeps whose it is and which pregnancy, even with a valid revision context
    const another = await prisma.pregnancy.create({ data: { userId: her.id, status: 'ENDED', ...patient } });
    await expect(
      prisma.$transaction(async (tx) => {
        await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: her.id, workflow: 'PATIENT_API', reasonCode: 'USER_CORRECTION', note: null });
        await tx.pregnancyMilestone.update({ where: { id: first.id }, data: { pregnancyId: another.id } });
      }),
    ).rejects.toThrow();
    expect((await prisma.pregnancyMilestone.findUniqueOrThrow({ where: { id: first.id } })).pregnancyId).toBe(pregnancy.id);
    // hers alone
    await http().get(path).set(other.auth).expect(404);
    await http().post(path).set(other.auth).send({ title: 'x', day: ago(2) }).expect(404);
    await http().patch(`${path}/${first.id}`).set(other.auth).send({ title: 'x', expectedRevision: 2 }).expect(404);
    await http().delete(`${path}/${first.id}`).set(other.auth).expect(404);
    await http().get(path).expect(401);
    // allowed on a pregnancy that has ended, and goes with the pregnancy
    await http().patch(me(`pregnancies/${pregnancy.id}`)).set(her.auth).send({ status: 'ENDED', endedOn: { value: ago(1), precision: 'DAY' }, expectedRevision: pregnancy.revision }).expect(200);
    await http().post(path).set(her.auth).send({ title: 'Remembered later', day: ago(30) }).expect(201);
    expect((await http().get(path).set(her.auth).expect(200)).body.data).toHaveLength(2);
    await http().delete(me(`pregnancies/${pregnancy.id}`)).set(her.auth).expect(200);
    expect(await prisma.pregnancyMilestone.count({ where: { userId: her.id } })).toBe(0);
  });

  it('answers a repeated create with the same key by the first one, allows at most the limit, and audits no words (AC7)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const path = `${base(pregnancy.id)}/milestones`;
    const key = randomUUID().replaceAll('-', '');
    const send = () => http().post(path).set(her.auth).set('Idempotency-Key', key).send({ title: 'Heard the heartbeat', day: ago(10) });
    const first = await send().expect(201);
    const again = await send();
    expect([200, 201]).toContain(again.status);
    expect(again.body.id).toBe(first.body.id);
    expect(await prisma.pregnancyMilestone.count({ where: { pregnancyId: pregnancy.id } })).toBe(1);
    const events = await prisma.auditEvent.findMany({ where: { subjectId: her.id, resourceType: 'PREGNANCY_MILESTONE' } });
    for (const event of events) expect(Object.keys(event.metadata as object)).toEqual(['operation']);
    expect(JSON.stringify(events)).not.toContain('heartbeat');
    await prisma.pregnancyMilestone.createMany({ data: Array.from({ length: 99 }, (_, index) => ({ userId: her.id, pregnancyId: pregnancy.id, title: `note ${index}`, day: new Date(`${ago(5)}T00:00:00Z`), ...patient })) });
    await http().post(path).set(her.auth).send({ title: 'one too many', day: ago(2) }).expect(409);
  });

  it('puts her own milestones on her own timeline with a neutral heading, and the standard markers and dating nowhere on it (AC8)', async () => {
    const her = await account('UTC');
    const other = await account();
    const pregnancy = await startPregnancy(her);
    await dateIt(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(100) }).expect(201);
    // giving a basis adds nothing of hers to the timeline
    expect((await timelineItems(her)).filter((item) => item.provenance.sourceType !== 'Pregnancy')).toEqual([]);
    const made = (await http().post(`${base(pregnancy.id)}/milestones`).set(her.auth).send({ title: 'Felt the first kick', day: ago(15) }).expect(201)).body;
    const mine = (await timelineItems(her)).filter((item) => item.provenance.sourceType === 'PregnancyMilestone');
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id: `MILESTONE:${made.id}`, type: 'MILESTONE', title: 'Pregnancy milestone', summary: 'Felt the first kick', datePrecision: 'DAY', dateBasis: 'OCCURRED_AT' });
    expect(mine[0].provenance).toMatchObject({ sourceId: made.id, source: 'USER_ENTERED', informationClass: 'USER_REPORTED' });
    expect(mine[0].history).toEqual({ recordType: 'pregnancy-milestones', recordId: made.id });
    // a correction moves it; the summary's markers and her dating entries are never items
    await http().patch(`${base(pregnancy.id)}/milestones/${made.id}`).set(her.auth).send({ day: ago(14), expectedRevision: 1 }).expect(200);
    await summary(her, pregnancy.id);
    const all = JSON.stringify((await http().get('/health/timeline').query({ limit: 100 }).set(her.auth).expect(200)).body);
    expect(all).not.toContain('PregnancyDating');
    for (const marker of STANDARD_MARKERS) expect(all).not.toContain(marker.label);
    expect(all).toContain(ago(14));
    // another woman's timeline has none of it, and deleting removes it
    expect(JSON.stringify((await http().get('/health/timeline').query({ limit: 100 }).set(other.auth).expect(200)).body)).not.toContain('PregnancyMilestone');
    await http().delete(`${base(pregnancy.id)}/milestones/${made.id}`).set(her.auth).expect(200);
    expect((await timelineItems(her)).filter((item) => item.provenance.sourceType === 'PregnancyMilestone')).toEqual([]);
  });

  it('writes and sends nothing when she asks for the summary or the markers (AC1, AC11)', async () => {
    const her = await account('UTC');
    const pregnancy = await startPregnancy(her);
    await dateIt(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(250) }).expect(201);
    const before = { notices: await prisma.notification.count({ where: { userId: her.id } }), milestones: await prisma.pregnancyMilestone.count({ where: { userId: her.id } }), audits: await prisma.auditEvent.count({ where: { subjectId: her.id } }), datings: await prisma.pregnancyDating.count({ where: { userId: her.id } }) };
    for (let index = 0; index < 3; index += 1) await summary(her, pregnancy.id);
    expect({ notices: await prisma.notification.count({ where: { userId: her.id } }), milestones: await prisma.pregnancyMilestone.count({ where: { userId: her.id } }), audits: await prisma.auditEvent.count({ where: { subjectId: her.id } }), datings: await prisma.pregnancyDating.count({ where: { userId: her.id } }) }).toEqual(before);
  });
});
