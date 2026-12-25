import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M10.9 through the API, with the module in preview. All data is synthetic. */
describe('perimenopause and menopause module (e2e, M10.9)', () => {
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
    if (on) await http().put('/health/profile/me/modules/menopause').set(her.auth).send({ enabled: true }).expect(200);
    return her;
  };
  const ok = async (her: Her, method: 'get' | 'post', path: string, body?: object, status = method === 'post' ? 201 : 200) => {
    const response = await http()[method](path).set(her.auth).send(body);
    expect(response.status, `${method} ${path}: ${JSON.stringify(response.body)}`).toBe(status);
    return response.body;
  };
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

  it('asks her for either name, and switches nothing on; records never make it ask', async () => {
    for (const name of ['Perimenopause', 'Menopause']) {
      const her = await account(false);
      expect((await ok(her, 'post', '/health/conditions', { name, status: 'ACTIVE' })).moduleOffer, name).toMatchObject({ moduleKey: 'menopause', reviewStatus: 'NOT_CLINICALLY_REVIEWED' });
      expect(await prisma.moduleSelection.count({ where: { userId: her.userId } })).toBe(0);
    }
    const quiet = await account(false);
    expect(await ok(quiet, 'post', '/health/symptoms', { name: 'Hot flushes', startedAt: '2026-03-10T23:30:00.000Z' })).not.toHaveProperty('moduleOffer');
    await ok(quiet, 'post', '/health/cycles', { periodStart: '2024-01-01' });
    expect(await prisma.medicalCondition.count({ where: { userId: quiet.userId } })).toBe(0);
    await ok(quiet, 'get', '/health/modules/menopause', undefined, 404);
  });

  it('shows her page and report from shared records, and says nothing about a stage', async () => {
    const her = await account();
    await ok(her, 'post', '/health/conditions', { name: 'Perimenopause', status: 'ACTIVE' });
    for (const name of ['Hot flushes', 'Night sweats', 'Vaginal dryness', 'Cramps']) await ok(her, 'post', '/health/symptoms', { name, startedAt: '2026-03-10T23:30:00.000Z' });
    await ok(her, 'post', '/health/cycles', { periodStart: '2025-01-01' });
    await ok(her, 'post', '/health/measurements', { type: 'WEIGHT', value: 61, unit: 'kg', measuredAt: '2026-03-10T08:00:00.000Z' });
    const report = await ok(her, 'get', '/health/modules/menopause/report');
    expect(report).toMatchObject({ reviewStatus: 'NOT_CLINICALLY_REVIEWED', conditions: [{ name: 'Perimenopause' }] });
    expect(titles(report, 'symptoms').sort((a, b) => a.localeCompare(b))).toEqual(['Hot flushes', 'Night sweats', 'Vaginal dryness']);
    expect(titles(report, 'periods')).toHaveLength(1);
    expect(titles(report, 'measurements')).toEqual(['WEIGHT']);
    // D2: a year without a recorded period, and nothing calls it anything.
    expect(JSON.stringify(report)).not.toMatch(/postmenopaus|you are in|stage|12 months/i);
  });

  it('summarises by month without comparing or naming a stage, and recalculates', async () => {
    const her = await account();
    const months = async () => (await ok(her, 'get', '/health/modules/menopause/summary')).summary;
    expect(await months()).toMatchObject({ outcome: 'INSUFFICIENT_DATA' });
    await ok(her, 'post', '/health/symptoms', { name: 'Hot flushes', startedAt: '2026-03-10T08:00:00.000Z' });
    await ok(her, 'post', '/health/symptoms', { name: 'Night sweats', startedAt: '2026-03-11T23:00:00.000Z' });
    await ok(her, 'post', '/health/cycles', { periodStart: '2026-03-02' });
    await ok(her, 'post', '/health/measurements', { type: 'WEIGHT', value: 61, unit: 'kg', measuredAt: '2026-03-10T08:00:00.000Z' });
    const summary = await months();
    expect(summary).toMatchObject({ outcome: 'RESULT', contentClass: 'ANALYTICAL_OBSERVATION' });
    expect(summary.result.months).toEqual([{
      month: '2026-03', daysWith: { hotFlushes: 1, nightSweats: 1, disturbedSleep: 0 }, hotFlushRecordsByTime: { morning: 1, afternoon: 0, evening: 0, night: 0, noTime: 0 },
      periodStarts: 1, cycleLengthsDays: [], weight: [{ unit: 'kg', readings: 1, lowest: 61, highest: 61 }],
    }]);
    expect(JSON.stringify(summary.result)).not.toMatch(/menopaus|stage|more|fewer|increas|decreas|improv|worse|caus/i);
    await ok(her, 'post', '/health/symptoms', { name: 'Hot flushes', startedAt: '2026-03-12T08:00:00.000Z' });
    expect((await months()).result.months[0].daysWith.hotFlushes).toBe(2);
    expect((await ok(her, 'get', '/health/modules/menopause/summary')).reviewStatus).toBe('NOT_CLINICALLY_REVIEWED');
  });

  it('is closed until she switches it on, to no one signed in, and without preview', async () => {
    const her = await account(false);
    await ok(her, 'get', '/health/modules/menopause', undefined, 404);
    await ok(her, 'get', '/health/modules/menopause/summary', undefined, 404);
    await http().get('/health/modules/menopause').expect(401);
    await http().get('/health/modules/menopause/summary').expect(401);
    const on = await account();
    await ok(on, 'get', '/health/modules/menopause');
    // Last: the same database, served by one application without preview.
    await app.close();
    delete process.env.FEMME_CONDITION_MODULES;
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await ok(on, 'get', '/health/modules/menopause', undefined, 404);
    await ok(on, 'get', '/health/modules/menopause/summary', undefined, 404);
    expect(await ok(on, 'post', '/health/conditions', { name: 'Menopause', status: 'ACTIVE' })).not.toHaveProperty('moduleOffer');
  }, 120_000);
});
