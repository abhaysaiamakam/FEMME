import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M10.4 through the API, with the module in preview. All data is synthetic. */
describe('PCOS module (e2e, M10.4)', () => {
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
    if (on) await http().put('/health/profile/me/modules/pcos').set(her.auth).send({ enabled: true }).expect(200);
    return her;
  };
  const ok = async (her: Her, method: 'get' | 'post' | 'patch' | 'delete', path: string, body?: object, status = method === 'post' ? 201 : 200) => {
    const response = await http()[method](path).set(her.auth).send(body);
    expect(response.status, `${method} ${path}: ${JSON.stringify(response.body)}`).toBe(status);
    return response.body;
  };
  const at = (day: string) => `${day}T08:00:00.000Z`;
  const symptom = (her: Her, name: string, over: object = {}) => ok(her, 'post', '/health/symptoms', { name, startedAt: at('2026-03-10'), ...over });
  const addCondition = (her: Her, name = 'PCOS') => ok(her, 'post', '/health/conditions', { name, status: 'ACTIVE' });
  const modules = async (her: Her) => (await ok(her, 'get', '/health/profile/me/modules') as Array<{ key: string; enabled: boolean }>).find((module) => module.key === 'pcos')!;
  const months = async (her: Her) => (await ok(her, 'get', '/health/modules/pcos/summary')).summary;

  beforeAll(async () => {
    process.env.FEMME_CONDITION_MODULES = 'preview';
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    if (before === undefined) delete process.env.FEMME_CONDITION_MODULES;
    else process.env.FEMME_CONDITION_MODULES = before;
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('adding PCOS asks, and switches nothing on until she says yes', async () => {
    for (const name of ['PCOS', 'PMOS']) {
      const her = await account(false);
      const created = await addCondition(her, name);
      expect(created.moduleOffer).toEqual({ moduleKey: 'pcos', title: 'PCOS', reviewStatus: 'NOT_CLINICALLY_REVIEWED' });
      expect(await modules(her)).toMatchObject({ enabled: false });
      expect(await prisma.moduleSelection.count({ where: { userId: her.userId } })).toBe(0);
      await http().put('/health/profile/me/modules/pcos').set(her.auth).send({ enabled: true }).expect(200);
      expect(await addCondition(her)).not.toHaveProperty('moduleOffer');
    }
  });

  it('is not asked again after she says never, and is asked only for PCOS', async () => {
    const her = await account(false);
    expect(await addCondition(her, 'Migraine')).not.toHaveProperty('moduleOffer');
    expect(await addCondition(her, 'Synthetic other condition')).not.toHaveProperty('moduleOffer');
    // Not now: nothing is stored, so the next time asks again.
    expect(await addCondition(her)).toHaveProperty('moduleOffer');
    expect(await addCondition(her)).toHaveProperty('moduleOffer');
    await http().put('/health/profile/me/modules/pcos').set(her.auth).send({ enabled: false }).expect(200);
    expect(await addCondition(her)).not.toHaveProperty('moduleOffer');
    expect(await modules(her)).toMatchObject({ enabled: false });
  });

  it('never asks or switches on from symptoms or lab results', async () => {
    const her = await account(false);
    expect(await symptom(her, 'Unwanted hair growth', { severity: 'SEVERE' })).not.toHaveProperty('moduleOffer');
    await prisma.laboratoryResult.create({ data: { userId: her.userId, testName: 'Testosterone', testVocabulary: 'laboratory-test', testCode: 'TESTOSTERONE_TOTAL', value: 9, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
    expect(await modules(her)).toMatchObject({ enabled: false });
    expect(await prisma.medicalCondition.count({ where: { userId: her.userId } })).toBe(0);
  });

  it('records body areas on her own skin or hair record, with history and no score', async () => {
    const her = await account();
    const other = await account();
    const acne = await symptom(her, 'Acne', { severity: 'MODERATE' });
    const cramps = await symptom(her, 'Cramps');
    const path = (id: string) => `/health/modules/pcos/symptoms/${id}/areas`;
    await ok(her, 'post', path(cramps.id), { areas: ['FACE'] }, 400);
    await ok(other, 'post', path(acne.id), { areas: ['FACE'] }, 404);
    for (const body of [{}, { areas: [] }, { areas: ['ELBOW'] }, { areas: ['FACE', 'FACE'] }, { areas: 'FACE' }, { areas: ['FACE'], score: 3 }]) await ok(her, 'post', path(acne.id), body, 400);
    expect(await prisma.skinHairDetail.count({ where: { userId: her.userId } })).toBe(0);
    const added = await ok(her, 'post', path(acne.id), { areas: ['FACE', 'CHEST'] });
    await ok(her, 'post', path(acne.id), { areas: ['CHIN'] }, 409);
    for (const method of ['get', 'patch', 'delete'] as const) {
      await ok(other, method, `/health/modules/pcos/areas/${added.id}`, method === 'patch' ? { areas: ['CHIN'] } : undefined, 404);
    }
    expect(await ok(her, 'patch', `/health/modules/pcos/areas/${added.id}`, { areas: ['CHIN'], expectedRevision: 1 })).toMatchObject({ revision: 2, areas: ['CHIN'] });
    await ok(her, 'patch', `/health/modules/pcos/areas/${added.id}`, { areas: ['NECK'], expectedRevision: 1 }, 409);
    const page = await ok(her, 'get', '/health/modules/pcos?section=symptoms');
    expect(page.data.find((item: { title: string }) => item.title === 'Acne').bodyAreas).toEqual({ id: added.id, areas: ['CHIN'] });
    expect(JSON.stringify(page)).not.toMatch(/score/i);
    await ok(her, 'delete', `/health/modules/pcos/areas/${added.id}`);
    expect(await prisma.symptomEntry.count({ where: { id: acne.id } })).toBe(1);
  });

  it('shows her page and report from shared records, with her linked medicine and marker results', async () => {
    const her = await account();
    const conditionId = (await addCondition(her)).id;
    await ok(her, 'post', '/health/cycles', { periodStart: '2026-03-03' });
    await ok(her, 'post', '/health/measurements', { type: 'WEIGHT', value: 61, unit: 'kg', measuredAt: at('2026-03-10') });
    await ok(her, 'post', '/health/medications', { name: 'Synthetic linked medicine', conditionId, status: 'ACTIVE' });
    for (const [testCode, testName] of [['TESTOSTERONE_TOTAL', 'Testosterone'], ['HAEMOGLOBIN', 'Haemoglobin']]) {
      await prisma.laboratoryResult.create({ data: { userId: her.userId, testName, testVocabulary: 'laboratory-test', testCode, value: 1, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
    }
    const report = await ok(her, 'get', '/health/modules/pcos/report');
    const titles = (name: string) => report.sections.find((section: { section: string }) => section.section === name).items.map((item: { title: string }) => item.title);
    expect(report.reviewStatus).toBe('NOT_CLINICALLY_REVIEWED');
    expect(titles('laboratory')).toEqual(['Testosterone']);
    expect(titles('measurements')).toEqual(['WEIGHT']);
    expect(titles('medications')).toEqual(['Medication: Synthetic linked medicine']);
    expect(titles('periods')).toHaveLength(1);
  });

  it('summarises by month: cycle lengths, weights, days and doses, and recalculates', async () => {
    const her = await account();
    expect(await months(her)).toMatchObject({ outcome: 'INSUFFICIENT_DATA' });
    const conditionId = (await addCondition(her)).id;
    for (const periodStart of ['2026-01-01', '2026-02-05', '2026-03-03']) await ok(her, 'post', '/health/cycles', { periodStart });
    for (const [value, day] of [[62, '2026-03-05'], [61, '2026-03-20']] as const) await ok(her, 'post', '/health/measurements', { type: 'WEIGHT', value, unit: 'kg', measuredAt: at(day) });
    await ok(her, 'post', '/health/measurements', { type: 'HEART_RATE', value: 70, unit: 'bpm', measuredAt: at('2026-03-05') });
    await symptom(her, 'Acne');
    await symptom(her, 'Acne');
    const linked = await ok(her, 'post', '/health/medications', { name: 'Synthetic linked', conditionId, status: 'ACTIVE' });
    const unlinked = await ok(her, 'post', '/health/medications', { name: 'Synthetic other', status: 'ACTIVE' });
    for (const medication of [linked, unlinked]) await ok(her, 'post', `/health/medications/${medication.id}/doses`, { status: 'TAKEN', takenAt: at('2026-03-10') });
    const summary = await months(her);
    expect(summary).toMatchObject({ outcome: 'RESULT', contentClass: 'ANALYTICAL_OBSERVATION' });
    expect(summary.result.cycleLengthsDays).toEqual({ count: 2, shortest: 26, longest: 35 });
    expect(summary.result.months.map((month: { month: string }) => month.month)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(summary.result.months[2]).toEqual({
      month: '2026-03', periodStarts: 1, cycleLengthsDays: [26], weight: [{ unit: 'kg', readings: 2, lowest: 61, highest: 62 }],
      daysRecorded: { acne: 1, hairGrowth: 0, hairLoss: 0 }, doses: { taken: 1, skipped: 0, missed: 0 },
    });
    // D6, D7: no direction, weight judgement, index or cause anywhere in the numbers.
    expect(JSON.stringify(summary.result)).not.toMatch(/bmi|gain|lost|longer|shorter|increas|decreas|improv|worse|better|target|caus|irregular/i);
    await ok(her, 'post', '/health/cycles', { periodStart: '2026-04-20' });
    expect((await months(her)).result.cycleLengthsDays).toEqual({ count: 3, shortest: 26, longest: 48 });
    expect((await ok(her, 'get', '/health/modules/pcos/summary')).reviewStatus).toBe('NOT_CLINICALLY_REVIEWED');
  });

  it('is closed until she switches it on, and to no one signed in', async () => {
    const her = await account(false);
    const acne = await symptom(her, 'Acne');
    await ok(her, 'post', `/health/modules/pcos/symptoms/${acne.id}/areas`, { areas: ['FACE'] }, 404);
    await ok(her, 'get', '/health/modules/pcos/summary', undefined, 404);
    await ok(her, 'get', '/health/modules/pcos', undefined, 404);
    await http().get('/health/modules/pcos/summary').expect(401);
  });

  it('without preview nothing is asked and nothing of the module exists', async () => {
    const her = await account(false);
    // Last: the same database, served by one application without preview.
    await app.close();
    delete process.env.FEMME_CONDITION_MODULES;
    app = await createTestApp();
    prisma = app.get(PrismaService);
    expect(await addCondition(her)).not.toHaveProperty('moduleOffer');
    await ok(her, 'get', '/health/modules/pcos/summary', undefined, 404);
    await http().put('/health/profile/me/modules/pcos').set(her.auth).send({ enabled: true }).expect(400);
  }, 120_000);
});
