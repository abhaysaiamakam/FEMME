import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M10.5 through the API, with the module in preview. All data is synthetic. */
describe('thyroid module (e2e, M10.5)', () => {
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
    if (on) await http().put('/health/profile/me/modules/thyroid').set(her.auth).send({ enabled: true }).expect(200);
    return her;
  };
  const ok = async (her: Her, method: 'get' | 'post', path: string, body?: object, status = method === 'post' ? 201 : 200) => {
    const response = await http()[method](path).set(her.auth).send(body);
    expect(response.status, `${method} ${path}: ${JSON.stringify(response.body)}`).toBe(status);
    return response.body;
  };
  const condition = (her: Her, name: string) => ok(her, 'post', '/health/conditions', { name, status: 'ACTIVE' });
  const result = (her: Her, testCode: string, testName: string) =>
    prisma.laboratoryResult.create({ data: { userId: her.userId, testName, testVocabulary: 'laboratory-test', testCode, value: 9.9, unit: 'mIU/L', referenceRange: '0.4 - 4.0', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
  const titles = (report: { sections: Array<{ section: string; items: Array<{ title: string }> }> }, name: string) =>
    report.sections.find((section) => section.section === name)!.items.map((item) => item.title);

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

  it('asks her for each usual name of a thyroid condition, and switches nothing on', async () => {
    for (const name of ['Thyroid', 'Hypothyroidism', 'Hyperthyroidism']) {
      const her = await account(false);
      expect((await condition(her, name)).moduleOffer, name).toEqual({ moduleKey: 'thyroid', title: 'Thyroid condition', reviewStatus: 'NOT_CLINICALLY_REVIEWED' });
      expect(await prisma.moduleSelection.count({ where: { userId: her.userId } })).toBe(0);
    }
  });

  it('never asks or switches on from a result', async () => {
    const her = await account(false);
    await result(her, 'TSH', 'TSH');
    const listed = (await ok(her, 'get', '/health/profile/me/modules') as Array<{ key: string; enabled: boolean }>).find((module) => module.key === 'thyroid')!;
    expect(listed.enabled).toBe(false);
    expect(await prisma.medicalCondition.count({ where: { userId: her.userId } })).toBe(0);
    await ok(her, 'get', '/health/modules/thyroid', undefined, 404);
  });

  it('shows her results with the printed range and no judgement, beside linked medicine and her records', async () => {
    const her = await account();
    const conditionId = (await condition(her, 'Hypothyroidism')).id;
    await result(her, 'TSH', 'TSH');
    await result(her, 'T4_FREE', 'Free T4');
    await result(her, 'HAEMOGLOBIN', 'Haemoglobin');
    await ok(her, 'post', '/health/medications', { name: 'Synthetic thyroid medicine', conditionId, status: 'ACTIVE' });
    await ok(her, 'post', '/health/measurements', { type: 'WEIGHT', value: 61, unit: 'kg', measuredAt: '2026-03-10T08:00:00.000Z' });
    await ok(her, 'post', '/health/check-ins', { kind: 'ENERGY', rating: 2, occurredAt: '2026-03-10T08:00:00.000Z' });
    await ok(her, 'post', '/health/symptoms', { name: 'Fatigue', startedAt: '2026-03-10T08:00:00.000Z' });
    const report = await ok(her, 'get', '/health/modules/thyroid/report');
    expect(report).toMatchObject({ reviewStatus: 'NOT_CLINICALLY_REVIEWED', conditions: [{ id: conditionId }] });
    // Only what the plan names: no food, activity or cycle records travel with a thyroid report.
    expect(report.sections.map((section: { section: string }) => section.section)).toEqual(['conditions', 'symptoms', 'medications', 'events', 'measurements', 'laboratory', 'check-ins', 'sleep']);
    const page = await ok(her, 'get', '/health/modules/thyroid');
    expect(page.sections.map((section: { section: string }) => section.section).sort()).toEqual(['check-ins', 'conditions', 'events', 'laboratory', 'measurements', 'medications', 'sleep', 'symptoms']);
    expect(titles(report, 'laboratory').sort()).toEqual(['Free T4', 'TSH']);
    expect(titles(report, 'medications')).toEqual(['Medication: Synthetic thyroid medicine']);
    expect(titles(report, 'measurements')).toEqual(['WEIGHT']);
    expect(titles(report, 'check-ins')).toEqual(['Energy']);
    expect(titles(report, 'symptoms')).toEqual(['Fatigue']);
    const laboratory = report.sections.find((section: { section: string }) => section.section === 'laboratory');
    expect(laboratory.items[0].summary).toContain('Reference: 0.4 - 4.0');
    // D3, D4: the value is far outside the printed range, and nothing says so or says anything about a dose.
    expect(JSON.stringify(report)).not.toMatch(/\bhigh\b|\blow\b|abnormal|above|below|increas|decreas|dose should|take your/i);
  });

  it('summarises by month without reading a result, and recalculates when a record changes', async () => {
    const her = await account();
    const months = async () => (await ok(her, 'get', '/health/modules/thyroid/summary')).summary;
    expect(await months()).toMatchObject({ outcome: 'INSUFFICIENT_DATA' });
    const conditionId = (await condition(her, 'Thyroid')).id;
    await result(her, 'TSH', 'TSH');
    expect(await months()).toMatchObject({ outcome: 'INSUFFICIENT_DATA' });
    const medication = await ok(her, 'post', '/health/medications', { name: 'Synthetic thyroid medicine', conditionId, status: 'ACTIVE' });
    await ok(her, 'post', `/health/medications/${medication.id}/doses`, { status: 'TAKEN', takenAt: '2026-03-10T07:00:00.000Z' });
    await ok(her, 'post', '/health/measurements', { type: 'WEIGHT', value: 61, unit: 'kg', measuredAt: '2026-03-10T08:00:00.000Z' });
    await ok(her, 'post', '/health/symptoms', { name: 'Fatigue', startedAt: '2026-03-10T08:00:00.000Z' });
    const summary = await months();
    expect(summary).toMatchObject({ outcome: 'RESULT', contentClass: 'ANALYTICAL_OBSERVATION' });
    expect(summary.result.months).toEqual([{ month: '2026-03', doses: { taken: 1, skipped: 0, missed: 0 }, weight: [{ unit: 'kg', readings: 1, lowest: 61, highest: 61 }], daysWithSymptom: { fatigue: 1 } }]);
    expect(JSON.stringify(summary.result)).not.toMatch(/TSH|high"|abnormal|increas|decreas|improv|worse|caus/i);
    await ok(her, 'post', '/health/symptoms', { name: 'Fatigue', startedAt: '2026-03-12T08:00:00.000Z' });
    expect((await months()).result.months[0].daysWithSymptom).toEqual({ fatigue: 2 });
    expect((await ok(her, 'get', '/health/modules/thyroid/summary')).reviewStatus).toBe('NOT_CLINICALLY_REVIEWED');
  });

  it('is closed until she switches it on, to no one signed in, and without preview', async () => {
    const her = await account(false);
    await ok(her, 'get', '/health/modules/thyroid/summary', undefined, 404);
    await ok(her, 'get', '/health/modules/thyroid', undefined, 404);
    await http().get('/health/modules/thyroid/summary').expect(401);
    const on = await account();
    await ok(on, 'get', '/health/modules/thyroid/summary');
    // Last: the same database, served by one application without preview.
    await app.close();
    delete process.env.FEMME_CONDITION_MODULES;
    app = await createTestApp();
    prisma = app.get(PrismaService);
    expect(await condition(on, 'Thyroid')).not.toHaveProperty('moduleOffer');
    await ok(on, 'get', '/health/modules/thyroid/summary', undefined, 404);
  }, 120_000);
});
