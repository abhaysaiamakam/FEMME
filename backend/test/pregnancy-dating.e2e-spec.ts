import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ago } from './helpers/her-day.js';

/** M12.2 stage A, against the frozen plan (AC1, AC2, AC3, AC5, AC7): the basis she gives for dating a pregnancy. Synthetic data only. */
describe('Pregnancy dating: the basis she enters (e2e, M12.2 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const me = (path: string) => `/health/profile/me/${path}`;
  const dating = (pregnancyId: string) => `/health/pregnancy/${pregnancyId}/dating`;
  const ahead = (days: number) => ago(-days);

  type Her = { id: string; auth: { Authorization: string } };
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const startPregnancy = async (her: Her) =>
    (await http().post(me('pregnancies')).set(her.auth).send({ status: 'ONGOING', startedOn: { value: ago(60), precision: 'DAY' } }).expect(201)).body as { id: string; revision: number };
  const endPregnancy = (her: Her, pregnancy: { id: string; revision: number }) =>
    http().patch(me(`pregnancies/${pregnancy.id}`)).set(her.auth).send({ status: 'ENDED', endedOn: { value: ago(1), precision: 'DAY' }, expectedRevision: pregnancy.revision });
  const add = (her: Her, pregnancyId: string, body: object) => http().post(dating(pregnancyId)).set(her.auth).send(body);
  const read = async (her: Her, pregnancyId: string) => (await http().get(dating(pregnancyId)).set(her.auth).expect(200)).body;
  const rowsOf = (pregnancyId: string) => prisma.pregnancyDating.findMany({ where: { pregnancyId }, orderBy: { createdAt: 'asc' } });
  const audits = (her: Her) => prisma.auditEvent.count({ where: { subjectId: her.id, resourceType: 'PREGNANCY_DATING' } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 180_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('holds no dating until she gives one: nothing is inferred from the pregnancy record or its start day (AC1)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const view = await read(her, pregnancy.id);
    expect(view.entries).toEqual([]);
    expect(view.governingId).toBeNull();
    expect(view.pregnancy).toEqual({ id: pregnancy.id, status: 'ONGOING' });
    expect(await prisma.pregnancyDating.count({ where: { userId: her.id } })).toBe(0);
    // and every answer says what the rules are
    expect(view.rules).toMatchObject({ status: 'DRAFT', reviewed: false });
    expect(view.rules.notice).toMatch(/not clinically reviewed/i);
  });

  it('records each kind of basis with its date and age, owner only, with provenance (AC1, AC2)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const lmp = (await add(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(70) }).expect(201)).body;
    expect(lmp).toMatchObject({ basis: 'LAST_PERIOD', basisDate: ago(70), ageDays: null, governing: true, revision: 1, edited: false, corrected: false });
    expect(lmp.provenance).toMatchObject({ source: 'USER_ENTERED', informationClass: 'USER_REPORTED' });
    const scan = (await add(her, pregnancy.id, { basis: 'ULTRASOUND', basisDate: ago(14), ageDays: 56 }).expect(201)).body;
    expect(scan).toMatchObject({ basis: 'ULTRASOUND', ageDays: 56 });
    const ivf = (await add(her, pregnancy.id, { basis: 'IVF_TRANSFER', basisDate: ago(40), ageDays: 5 }).expect(201)).body;
    expect(ivf).toMatchObject({ basis: 'IVF_TRANSFER', ageDays: 5 });
    const clinician = (await add(her, pregnancy.id, { basis: 'CLINICIAN_DUE_DATE', basisDate: ahead(200) }).expect(201)).body;
    expect(clinician).toMatchObject({ basis: 'CLINICIAN_DUE_DATE', ageDays: null });
    expect((await read(her, pregnancy.id)).entries).toHaveLength(4);
  });

  it('lets a clinician due date govern and otherwise her latest entry, read each time and never stored (AC3)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const governing = async () => (await read(her, pregnancy.id)).entries.filter((entry: { governing: boolean }) => entry.governing).map((entry: { basis: string }) => entry.basis);
    await add(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(70) }).expect(201);
    expect(await governing()).toEqual(['LAST_PERIOD']);
    await add(her, pregnancy.id, { basis: 'ULTRASOUND', basisDate: ago(10), ageDays: 60 }).expect(201);
    expect(await governing()).toEqual(['ULTRASOUND']);
    const due = (await add(her, pregnancy.id, { basis: 'CLINICIAN_DUE_DATE', basisDate: ahead(180) }).expect(201)).body;
    expect(await governing()).toEqual(['CLINICIAN_DUE_DATE']);
    // a later entry of any other kind does not take over from a clinician's date, and nothing is re-dated by itself
    await add(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(65) }).expect(201);
    expect(await governing()).toEqual(['CLINICIAN_DUE_DATE']);
    expect((await read(her, pregnancy.id)).governingId).toBe(due.id);
    // removing it hands the role back to her latest entry
    await http().delete(`${dating(pregnancy.id)}/${due.id}`).set(her.auth).expect(200);
    expect(await governing()).toEqual(['LAST_PERIOD']);
    // governing is not a column
    expect(Object.keys((await rowsOf(pregnancy.id))[0])).not.toContain('governing');
  });

  it('refuses a date or age that cannot be right, saying why, and writes nothing (AC5)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const auditsBefore = await audits(her);
    const refused: Array<[object, RegExp]> = [
      [{ basis: 'LAST_PERIOD', basisDate: ahead(2) }, /future/i],
      [{ basis: 'ULTRASOUND', basisDate: ago(5) }, /needs an age/i],
      [{ basis: 'LAST_PERIOD', basisDate: ago(10), ageDays: 3 }, /age belongs only/i],
      [{ basis: 'IVF_TRANSFER', basisDate: ago(10), ageDays: 2 }, /embryo age/i],
      [{ basis: 'IVF_TRANSFER', basisDate: ago(10), ageDays: 9 }, /embryo age/i],
      [{ basis: 'LAST_PERIOD', basisDate: ago(310) }, /longer than is plausible/i],
      [{ basis: 'ULTRASOUND', basisDate: ago(200), ageDays: 110 }, /longer than is plausible/i],
      [{ basis: 'CLINICIAN_DUE_DATE', basisDate: ago(40) }, /too long ago/i],
      [{ basis: 'CLINICIAN_DUE_DATE', basisDate: ahead(283) }, /too far ahead/i],
    ];
    for (const [body, why] of refused) expect((await add(her, pregnancy.id, body).expect(400)).body.message, JSON.stringify(body)).toMatch(why);
    for (const body of [{ basis: 'LAST_PERIOD', basisDate: '1899-12-31' }, { basis: 'LAST_PERIOD', basisDate: '2026-02-30' }, { basis: 'LAST_PERIOD', basisDate: 'soon' }, { basis: 'UNKNOWN', basisDate: ago(5) }, { basisDate: ago(5) }, { basis: 'ULTRASOUND', basisDate: ago(5), ageDays: -1 }, { basis: 'ULTRASOUND', basisDate: ago(5), ageDays: 1.5 }]) {
      await add(her, pregnancy.id, body).expect(400);
    }
    expect(await rowsOf(pregnancy.id)).toEqual([]);
    expect(await audits(her)).toBe(auditsBefore);
  });

  it('allows at most as many entries as the rules say, then refuses the next (AC5)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    for (let index = 0; index < 20; index += 1) await add(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(60 + (index % 5)) }).expect(201);
    await add(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(60) }).expect(409);
    expect(await prisma.pregnancyDating.count({ where: { pregnancyId: pregnancy.id } })).toBe(20);
  });

  it('is hers alone: another woman cannot read, add to, change or delete it, and her ids answer as missing (AC7)', async () => {
    const her = await account();
    const other = await account();
    const pregnancy = await startPregnancy(her);
    const entry = (await add(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(70) }).expect(201)).body;
    const theirs = await startPregnancy(other);
    const missing = await http().get(dating('missing-pregnancy')).set(other.auth).expect(404);
    const foreign = await http().get(dating(pregnancy.id)).set(other.auth).expect(404);
    expect(foreign.body.message).toBe(missing.body.message);
    await add(other, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(70) }).expect(404);
    await http().patch(`${dating(pregnancy.id)}/${entry.id}`).set(other.auth).send({ basisDate: ago(71), expectedRevision: 1 }).expect(404);
    // her entry through the other woman's own pregnancy is missing too
    await http().patch(`${dating(theirs.id)}/${entry.id}`).set(other.auth).send({ basisDate: ago(71), expectedRevision: 1 }).expect(404);
    await http().delete(`${dating(pregnancy.id)}/${entry.id}`).set(other.auth).expect(404);
    await http().get(`/health/records/pregnancy-dating/${entry.id}/revisions`).set(other.auth).expect(404);
    await http().get(dating(pregnancy.id)).expect(401);
    expect((await rowsOf(pregnancy.id)).map((row) => row.id)).toEqual([entry.id]);
  });

  it('answers a repeated create with the same key by the first entry, and writes one row (AC7)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const key = randomUUID().replaceAll('-', '');
    const send = () => http().post(dating(pregnancy.id)).set(her.auth).set('Idempotency-Key', key).send({ basis: 'LAST_PERIOD', basisDate: ago(70) });
    const first = await send().expect(201);
    const second = await send();
    expect([200, 201]).toContain(second.status);
    expect(second.body.id).toBe(first.body.id);
    expect(await prisma.pregnancyDating.count({ where: { pregnancyId: pregnancy.id } })).toBe(1);
  });

  it('takes no new entry once the pregnancy has ended, and still lets her correct or remove what she gave (AC5)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const entry = (await add(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(70) }).expect(201)).body;
    await endPregnancy(her, pregnancy).expect(200);
    expect((await add(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(70) }).expect(409)).body.message).toMatch(/ended/i);
    // a date she gave long ago is still hers to correct: only its shape is checked now
    const fixed = await http().patch(`${dating(pregnancy.id)}/${entry.id}`).set(her.auth).send({ basisDate: ago(400), expectedRevision: 1 }).expect(200);
    expect(fixed.body).toMatchObject({ basisDate: ago(400), revision: 2 });
    await http().patch(`${dating(pregnancy.id)}/${entry.id}`).set(her.auth).send({ basisDate: ahead(3), expectedRevision: 2 }).expect(400);
    await http().delete(`${dating(pregnancy.id)}/${entry.id}`).set(her.auth).expect(200);
    expect((await read(her, pregnancy.id)).entries).toEqual([]);
  });

  it('cannot add an entry after the pregnancy has ended, even when the two happen together (AC5)', async () => {
    for (const mode of ['together', 'ending-first', 'adding-first'] as const) {
      for (let round = 0; round < 4; round += 1) {
        const her = await account();
        const pregnancy = await startPregnancy(her);
        const adding = async () => { await add(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(70) }); };
        const ending = async () => { await endPregnancy(her, pregnancy).expect(200); };
        const slow = (work: () => Promise<void>, ms: number) => new Promise<void>((resolve, reject) => setTimeout(() => work().then(resolve, reject), ms));
        await Promise.all(mode === 'ending-first' ? [ending(), slow(adding, 3)] : mode === 'adding-first' ? [adding(), slow(ending, 3)] : [adding(), ending()]);
        expect((await prisma.pregnancy.findUniqueOrThrow({ where: { id: pregnancy.id } })).status, `${mode} ${round}`).toBe('ENDED');
        // whichever came first, a late entry is never accepted after the end
        await add(her, pregnancy.id, { basis: 'ULTRASOUND', basisDate: ago(5), ageDays: 60 }).expect(409);
        expect(await prisma.pregnancyDating.count({ where: { pregnancyId: pregnancy.id } }), `${mode} ${round}`).toBeLessThanOrEqual(1);
      }
    }
  }, 120_000);

  it('corrects only the date or the age, keeping the earlier value and who changed it, and never the kind (AC3, AC7)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const scan = (await add(her, pregnancy.id, { basis: 'ULTRASOUND', basisDate: ago(14), ageDays: 56 }).expect(201)).body;
    const path = `${dating(pregnancy.id)}/${scan.id}`;
    await http().patch(path).set(her.auth).send({ basisDate: ago(15) }).expect(400);
    await http().patch(path).set(her.auth).send({ expectedRevision: 1 }).expect(400);
    await http().patch(path).set(her.auth).send({ basisDate: ago(15), expectedRevision: 7 }).expect(409);
    await http().patch(path).set(her.auth).send({ basisDate: ahead(2), expectedRevision: 1 }).expect(400);
    await http().patch(path).set(her.auth).send({ ageDays: null, expectedRevision: 1 }).expect(400);
    expect((await rowsOf(pregnancy.id))[0]).toMatchObject({ revision: 1, ageDays: 56 });
    const fixed = (await http().patch(path).set(her.auth).send({ basisDate: ago(15), ageDays: 57, expectedRevision: 1, revisionReason: 'USER_CORRECTION' }).expect(200)).body;
    expect(fixed).toMatchObject({ basis: 'ULTRASOUND', basisDate: ago(15), ageDays: 57, revision: 2, corrected: true });
    // a request to change the kind is ignored or refused; the kind stays
    await http().patch(path).set(her.auth).send({ basis: 'LAST_PERIOD', basisDate: ago(16), expectedRevision: 2 });
    expect((await rowsOf(pregnancy.id))[0].basis).toBe('ULTRASOUND');
    // the history keeps the first values, and only she can read it
    const history = (await http().get(`/health/records/pregnancy-dating/${scan.id}/revisions`).set(her.auth).expect(200)).body;
    expect(history.revisions[0]).toMatchObject({ revision: 1, actorKind: 'PATIENT', actorId: her.id, reasonCode: 'USER_CORRECTION' });
    expect(history.revisions[0].snapshot).toMatchObject({ basisDate: ago(14), ageDays: 56 });
    // and the database itself keeps the kind, the pregnancy and the owner, even with a valid revision context
    const stranger = await account();
    for (const data of [{ basis: 'LAST_PERIOD' as const, ageDays: null }, { userId: stranger.id }]) {
      await expect(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: her.id, workflow: 'PATIENT_API', reasonCode: 'USER_CORRECTION', note: null });
          await tx.pregnancyDating.update({ where: { id: scan.id }, data });
        }),
      ).rejects.toThrow();
    }
    expect(await rowsOf(pregnancy.id)).toHaveLength(1);
  });

  it('writes nothing about her health into the audit, and is on no timeline, share or notification (AC7)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const noticesBefore = await prisma.notification.count({ where: { userId: her.id } });
    const entry = (await add(her, pregnancy.id, { basis: 'ULTRASOUND', basisDate: ago(21), ageDays: 63 }).expect(201)).body;
    await http().patch(`${dating(pregnancy.id)}/${entry.id}`).set(her.auth).send({ basisDate: ago(22), expectedRevision: 1 }).expect(200);
    await http().delete(`${dating(pregnancy.id)}/${entry.id}`).set(her.auth).expect(200);
    const events = await prisma.auditEvent.findMany({ where: { subjectId: her.id, resourceType: 'PREGNANCY_DATING' } });
    expect(events.map((event) => (event.metadata as { operation: string }).operation).sort()).toEqual(['pregnancy_dating_created', 'pregnancy_dating_deleted', 'pregnancy_dating_updated']);
    // the metadata holds the name of the act and nothing else: no date, age or kind
    for (const event of events) expect(Object.keys(event.metadata as object)).toEqual(['operation']);
    const text = JSON.stringify(events);
    for (const word of [ago(21), ago(22), 'ULTRASOUND', 'ultrasound']) expect(text).not.toContain(word);
    expect(await prisma.notification.count({ where: { userId: her.id } })).toBe(noticesBefore);
    const again = (await add(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(70) }).expect(201)).body;
    const timeline = JSON.stringify((await http().get('/health/timeline').query({ limit: 100 }).set(her.auth).expect(200)).body);
    expect(timeline).not.toContain('PregnancyDating');
    expect(timeline).not.toContain(again.id);
  });

  it('goes with the pregnancy record when she removes it, entries and history together (AC7)', async () => {
    const her = await account();
    const pregnancy = await startPregnancy(her);
    const entry = (await add(her, pregnancy.id, { basis: 'LAST_PERIOD', basisDate: ago(70) }).expect(201)).body;
    await http().patch(`${dating(pregnancy.id)}/${entry.id}`).set(her.auth).send({ basisDate: ago(71), expectedRevision: 1 }).expect(200);
    expect(await prisma.recordRevision.count({ where: { recordTable: 'PregnancyDating', recordId: entry.id } })).toBe(1);
    await http().delete(me(`pregnancies/${pregnancy.id}`)).set(her.auth).expect(200);
    expect(await prisma.pregnancyDating.count({ where: { userId: her.id } })).toBe(0);
    expect(await prisma.recordRevision.count({ where: { recordTable: 'PregnancyDating', recordId: entry.id } })).toBe(0);
  });
});
