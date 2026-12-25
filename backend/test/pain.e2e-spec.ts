import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { CONDITION_DEFINITIONS } from '../src/modules/condition-modules/condition-catalogue.js';
import type { ConditionDefinition } from '../src/modules/condition-modules/condition-definitions.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';

/** The module definition is Stage C. Until then the routes are proven with this SYNTHETIC one. */
const SYNTHETIC: ConditionDefinition = {
  key: 'endometriosis', version: 1, conditionCodes: ['ENDOMETRIOSIS'], symptomCodes: ['PELVIC_PAIN'], measurementTypes: [], labTestCodes: [],
  checkInKinds: [], kinds: [], reportSections: ['symptoms'], contentSlots: [], packKey: 'synthetic-pack',
};

/** M10.6/M10.7 stage B through the API. All data is synthetic. */
describe('pain details and medicines (e2e, M10.6/M10.7)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const before = process.env.FEMME_CONDITION_MODULES;

  type Her = { userId: string; auth: Record<string, string> };
  const http = () => request(app.getHttpServer());
  const account = async (on = true): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const her = { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
    if (on) await http().put('/health/profile/me/modules/endometriosis').set(her.auth).send({ enabled: true }).expect(200);
    return her;
  };
  const ok = async (her: Her, method: 'get' | 'post' | 'patch' | 'delete', path: string, body?: object, status = method === 'post' ? 201 : 200) => {
    const response = await http()[method](path).set(her.auth).send(body);
    expect(response.status, `${method} ${path}: ${JSON.stringify(response.body)}`).toBe(status);
    return response.body;
  };
  const pain = (her: Her, name = 'Pelvic pain', over: object = {}) => ok(her, 'post', '/health/symptoms', { name, painScore: 6, painLocations: ['LEFT_PELVIS'], startedAt: '2026-03-10T08:00:00.000Z', ...over });
  const add = (symptomId: string) => `/health/modules/pain/symptoms/${symptomId}/details`;
  const dose = async (her: Her) => {
    const medication = await ok(her, 'post', '/health/medications', { name: `Synthetic ${randomUUID().slice(0, 8)}`, status: 'ACTIVE' });
    return (await ok(her, 'post', `/health/medications/${medication.id}/doses`, { status: 'TAKEN', takenAt: '2026-03-10T09:00:00.000Z' })).id as string;
  };

  beforeAll(async () => {
    process.env.FEMME_CONDITION_MODULES = 'preview';
    const fixture = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CONDITION_DEFINITIONS).useValue([SYNTHETIC]).compile();
    app = fixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    if (before === undefined) delete process.env.FEMME_CONDITION_MODULES;
    else process.env.FEMME_CONDITION_MODULES = before;
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('adds details to her own pelvic pain or cramps only', async () => {
    const her = await account();
    const other = await account();
    const first = await pain(her);
    const headache = await pain(her, 'Headache', { painLocations: ['HEAD'] });
    await ok(her, 'post', add(headache.id), {}, 400);
    await ok(other, 'post', add(first.id), {}, 404);
    for (const body of [{ details: { feels: ['TEARING'] } }, { details: { feels: ['DULL', 'DULL'] } }, { details: { feels: null } }, { details: { dailyImpact: 'HUGE' } }, { details: { duringSex: 'yes' } }, { details: { score: 1 } }, { details: [] }, { userId: her.userId }]) {
      await ok(her, 'post', add(first.id), body, 400);
    }
    expect(await prisma.painDetail.count({ where: { userId: her.userId } })).toBe(0);
    const made = await ok(her, 'post', add(first.id), { details: { feels: ['CRAMPING'], dailyImpact: 'STOPPED_ME', duringSex: true, openingBowels: false } });
    expect(made).toMatchObject({ feels: ['CRAMPING'], dailyImpact: 'STOPPED_ME', duringSex: true, openingBowels: false, passingUrine: null, medicines: [] });
    await ok(her, 'post', add(first.id), {}, 409);
    for (const method of ['get', 'patch', 'delete'] as const) {
      await ok(other, method, `/health/modules/pain/details/${made.id}`, method === 'patch' ? { details: { duringSex: false } } : undefined, 404);
    }
    const changed = await ok(her, 'patch', `/health/modules/pain/details/${made.id}`, { details: { duringSex: null, feels: [] }, expectedRevision: 1 });
    expect(changed).toMatchObject({ revision: 2, duringSex: null, feels: [] });
    await ok(her, 'patch', `/health/modules/pain/details/${made.id}`, { details: { duringSex: true }, expectedRevision: 1 }, 409);
    for (const body of [{}, { details: {} }]) await ok(her, 'patch', `/health/modules/pain/details/${made.id}`, body, 400);
  });

  it('keeps the private answers from anyone she shares her symptoms or history with', async () => {
    const her = await account();
    const other = await account();
    const record = await pain(her);
    const made = await ok(her, 'post', add(record.id), { details: { duringSex: true } });
    const history = await http().get(`/health/records/pain-details/${made.id}/revisions`).set(other.auth);
    expect(history.status).toBeGreaterThanOrEqual(403);
    await ok(her, 'get', `/health/records/pain-details/${made.id}/revisions`);
    // Neither the symptom record nor her timeline carries them.
    const shown = [await ok(her, 'get', `/health/symptoms/${record.id}`), await ok(her, 'get', '/health/timeline')];
    expect(JSON.stringify(shown)).not.toMatch(/duringSex|openingBowels|passingUrine/);
  });

  it('links a dose she took, once, with her answer; removing the details keeps the records', async () => {
    const her = await account();
    const other = await account();
    const record = await pain(her, 'Cramps');
    const made = await ok(her, 'post', add(record.id), {});
    const taken = await dose(her);
    const links = `/health/modules/pain/details/${made.id}/medicines`;
    await ok(her, 'post', links, { doseLogId: await dose(other) }, 404);
    const medication = await prisma.medication.create({ data: { userId: her.userId, name: 'Synthetic skipped', status: 'ACTIVE', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
    const skipped = await prisma.medicationDoseLog.create({ data: { userId: her.userId, medicationId: medication.id, status: 'SKIPPED', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
    await ok(her, 'post', links, { doseLogId: skipped.id }, 400);
    await ok(other, 'post', links, { doseLogId: await dose(other) }, 404);
    const link = await ok(her, 'post', links, { doseLogId: taken, response: 'DID_NOT_HELP' });
    await ok(her, 'post', links, { doseLogId: taken }, 409);
    expect(await ok(her, 'patch', `/health/modules/pain/medicines/${link.id}`, { response: null, expectedRevision: 1 })).toMatchObject({ response: null, revision: 2 });
    await ok(other, 'delete', `/health/modules/pain/medicines/${link.id}`, undefined, 404);
    await ok(her, 'delete', `/health/modules/pain/details/${made.id}`);
    expect([await prisma.symptomEntry.count({ where: { id: record.id } }), await prisma.medicationDoseLog.count({ where: { id: taken } }), await prisma.painDetailMedicine.count({ where: { id: link.id } })]).toEqual([1, 1, 0]);
  });

  it('is closed until she switches a pain module on, and to no one signed in', async () => {
    const her = await account(false);
    const record = await pain(her);
    await ok(her, 'post', add(record.id), {}, 404);
    await request(app.getHttpServer()).post(add(record.id)).send({}).expect(401);
  });
});

/** M10.6/M10.7 stage C with the shipped definitions. All data is synthetic. */
describe('endometriosis and adenomyosis modules (e2e, M10.6/M10.7)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const before = process.env.FEMME_CONDITION_MODULES;

  type Her = { userId: string; auth: Record<string, string> };
  const http = () => request(app.getHttpServer());
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const ok = async (her: Her, method: 'get' | 'post' | 'patch' | 'put', path: string, body?: object, status = method === 'post' ? 201 : 200) => {
    const response = await http()[method](path).set(her.auth).send(body);
    expect(response.status, `${method} ${path}: ${JSON.stringify(response.body)}`).toBe(status);
    return response.body;
  };
  const switchOn = (her: Her, key: string) => ok(her, 'put', `/health/profile/me/modules/${key}`, { enabled: true });
  const at = (day: string) => `${day}T08:00:00.000Z`;
  const pain = (her: Her, day: string, over: object = {}) => ok(her, 'post', '/health/symptoms', { name: 'Pelvic pain', painScore: 6, startedAt: at(day), ...over });
  const period = (her: Her, periodStart: string, periodEnd?: string) => ok(her, 'post', '/health/cycles', { periodStart, ...(periodEnd ? { periodEnd } : {}) });
  const months = async (her: Her, key: string) => (await ok(her, 'get', `/health/modules/${key}/summary`)).summary;

  beforeAll(async () => {
    process.env.FEMME_CONDITION_MODULES = 'preview';
    const fixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = fixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    if (before === undefined) delete process.env.FEMME_CONDITION_MODULES;
    else process.env.FEMME_CONDITION_MODULES = before;
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('asks about each module for its own condition, and switches nothing on', async () => {
    for (const [name, key] of [['Endometriosis', 'endometriosis'], ['Adenomyosis', 'adenomyosis']]) {
      const her = await account();
      expect((await ok(her, 'post', '/health/conditions', { name, status: 'ACTIVE' })).moduleOffer.moduleKey).toBe(key);
      expect(await prisma.moduleSelection.count({ where: { userId: her.userId } })).toBe(0);
      await ok(her, 'get', `/health/modules/${key}`, undefined, 404);
    }
  });

  it('marks each pain during, outside or unknown from her periods, on the page and report', async () => {
    const her = await account();
    await switchOn(her, 'endometriosis');
    await period(her, '2026-01-01', '2026-01-05');
    await period(her, '2026-02-01', '2026-02-04');
    await period(her, '2026-03-01');
    for (const day of ['2026-01-03', '2026-01-20', '2026-02-01', '2026-02-20', '2026-03-20', '2025-12-01']) await pain(her, day);
    const made = await ok(her, 'post', `/health/modules/pain/symptoms/${(await pain(her, '2026-01-05')).id}/details`, { details: { duringSex: true, dailyImpact: 'A_LOT' } });
    const page = await ok(her, 'get', '/health/modules/endometriosis?section=symptoms&limit=100');
    const positions = Object.fromEntries(page.data.map((item: { date: { value: string }; period: string }) => [item.date.value.slice(0, 10), item.period]));
    expect(positions).toEqual({ '2025-12-01': 'UNKNOWN', '2026-01-03': 'DURING', '2026-01-05': 'DURING', '2026-01-20': 'OUTSIDE', '2026-02-01': 'DURING', '2026-02-20': 'OUTSIDE', '2026-03-20': 'UNKNOWN' });
    expect(page.data.find((item: { painDetail?: { id: string } }) => item.painDetail?.id === made.id).painDetail).toMatchObject({ duringSex: true, dailyImpact: 'A_LOT' });
    const report = await ok(her, 'get', '/health/modules/endometriosis/report');
    expect(JSON.stringify(report)).toContain('"duringSex":true');

    // Only her own periods count, and only pain is placed against them.
    const other = await account();
    await switchOn(other, 'adenomyosis');
    await pain(other, '2026-01-20');
    await ok(other, 'post', '/health/symptoms', { name: 'Bloating', startedAt: at('2026-01-20') });
    const theirs = (await ok(other, 'get', '/health/modules/adenomyosis?section=symptoms&limit=100')).data as Array<{ title: string; period?: string }>;
    expect(theirs.map((item) => [item.title, item.period ?? null]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([['Bloating', null], ['Pelvic pain', 'UNKNOWN']]);
  });

  it('summarises pain days by month without reading daily bleeding, and recalculates', async () => {
    const her = await account();
    await switchOn(her, 'endometriosis');
    await switchOn(her, 'adenomyosis');
    expect(await months(her, 'adenomyosis')).toMatchObject({ outcome: 'INSUFFICIENT_DATA' });
    await period(her, '2026-03-01', '2026-03-03');
    await period(her, '2026-03-29', '2026-03-31');
    const first = await pain(her, '2026-03-02', { painScore: 8 });
    await pain(her, '2026-03-02', { painScore: 3 });
    await pain(her, '2026-03-15', { name: 'Cramps', painScore: 4 });
    await pain(her, '2026-03-16', { name: 'Headache' });
    await ok(her, 'post', '/health/bleeding-days', { day: '2026-03-01', intensity: 'HEAVY' });
    const detail = await ok(her, 'post', `/health/modules/pain/symptoms/${first.id}/details`, { details: { dailyImpact: 'STOPPED_ME', duringSex: true } });
    const adeno = await months(her, 'adenomyosis');
    expect(adeno.result.months).toEqual([{
      month: '2026-03', painDays: { during: 1, outside: 1, unknown: 0 }, painScore: { lowest: 3, highest: 8 },
      daysByImpact: { NONE: 0, SOME: 0, A_LOT: 0, STOPPED_ME: 1 },
    }]);
    const endo = await months(her, 'endometriosis');
    expect((await ok(her, 'get', '/health/modules/adenomyosis/summary')).reviewStatus).toBe('NOT_CLINICALLY_REVIEWED');
    expect(endo.result.months).toEqual(adeno.result.months);
    // M7.4: the bleeding day she recorded is on her page, and in no summary.
    expect((await ok(her, 'get', '/health/modules/adenomyosis?section=bleeding')).data).toHaveLength(1);
    expect(JSON.stringify(adeno)).not.toMatch(/HEAVY|bleeding/i);
    // D3, D5: no private answer, effectiveness, direction or cause in any summary.
    expect(JSON.stringify([adeno.result, endo.result])).not.toMatch(/duringSex|passingUrine|openingBowels|effective|increas|decreas|improv|worse|caus/i);
    await ok(her, 'patch', `/health/modules/pain/details/${detail.id}`, { details: { dailyImpact: 'SOME' }, expectedRevision: 1 });
    expect((await months(her, 'adenomyosis')).result.months[0].daysByImpact).toMatchObject({ SOME: 1, STOPPED_ME: 0 });
  });

  it('is closed until she switches it on, to no one signed in, and without preview', async () => {
    const her = await account();
    for (const key of ['endometriosis', 'adenomyosis']) {
      await ok(her, 'get', `/health/modules/${key}/summary`, undefined, 404);
      await http().get(`/health/modules/${key}/summary`).expect(401);
    }
    await switchOn(her, 'adenomyosis');
    await ok(her, 'get', '/health/modules/adenomyosis/summary');
    await ok(her, 'get', '/health/modules/endometriosis/summary', undefined, 404);
    await app.close();
    delete process.env.FEMME_CONDITION_MODULES;
    const fixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = fixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await ok(her, 'get', '/health/modules/adenomyosis/summary', undefined, 404);
    expect(await ok(her, 'post', '/health/conditions', { name: 'Adenomyosis', status: 'ACTIVE' })).not.toHaveProperty('moduleOffer');
  }, 120_000);
});
