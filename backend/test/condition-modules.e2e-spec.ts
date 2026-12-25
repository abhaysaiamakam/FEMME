import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { CONDITION_DEFINITIONS } from '../src/modules/condition-modules/condition-catalogue.js';
import type { ConditionDefinition } from '../src/modules/condition-modules/condition-definitions.js';
import { ConditionRecordsService, REPORT_SECTION_LIMIT } from '../src/modules/condition-modules/condition-records.service.js';
import { LocalPrivateStorageService } from '../src/modules/private-storage/local-private-storage.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';

/** M10.2. The definition is SYNTHETIC test data under the `migraine` key: not a real module, not clinically meaningful. */
const SYNTHETIC: ConditionDefinition = {
  key: 'migraine',
  version: 1,
  conditionCodes: ['MIGRAINE'],
  symptomCodes: ['HEADACHE'],
  measurementTypes: ['HEART_RATE'],
  labTestCodes: [],
  checkInKinds: ['STRESS'],
  kinds: ['sleep', 'bleeding'],
  reportSections: ['conditions', 'symptoms', 'medications', 'measurements', 'check-ins', 'sleep', 'bleeding'],
  contentSlots: [],
  packKey: 'synthetic-pack',
};

/** A second synthetic definition, with the same sections, so that nothing can cross between two modules. */
const SECOND: ConditionDefinition = { ...SYNTHETIC, key: 'pcos', conditionCodes: ['PCOS'] };

async function appWith(preview: boolean): Promise<INestApplication> {
  const before = process.env.FEMME_CONDITION_MODULES;
  if (preview) process.env.FEMME_CONDITION_MODULES = 'preview';
  else delete process.env.FEMME_CONDITION_MODULES;
  try {
    const fixture = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CONDITION_DEFINITIONS).useValue([SYNTHETIC, SECOND]).compile();
    const app = fixture.createNestApplication();
    configureApp(app);
    await app.init();
    return app;
  } finally {
    if (before === undefined) delete process.env.FEMME_CONDITION_MODULES;
    else process.env.FEMME_CONDITION_MODULES = before;
  }
}

describe('condition modules (e2e, M10.2)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];

  type Her = { userId: string; auth: Record<string, string>; account: Awaited<ReturnType<typeof createVerifiedAccount>> };
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, account: created, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const http = () => request(app.getHttpServer());
  const post = async (her: Her, path: string, body: object) => {
    const response = await http().post(path).set(her.auth).send(body);
    expect(response.status, `${path}: ${JSON.stringify(response.body)}`).toBe(201);
    return response.body;
  };
  const get = (her: Her, path: string) => http().get(path).set(her.auth);
  const page = async (her: Her, query = '') => (await get(her, `/health/modules/migraine${query}`).expect(200)).body;
  const switchOn = (her: Her, enabled = true) => http().put('/health/profile/me/modules/migraine').set(her.auth).send({ enabled });
  const at = (day: string) => `${day}T08:00:00.000Z`;
  const symptom = (her: Her, over: object = {}) =>
    post(her, '/health/symptoms', { name: 'Headache', termCode: 'HEADACHE', severity: 'MILD', startedAt: at('2026-03-10'), ...over });
  const titles = (body: { data: Array<{ title: string; includedBecause: string }> }) => body.data.map((item) => `${item.title}:${item.includedBecause}`);

  let her: Her;
  let conditionId: string;

  beforeAll(async () => {
    app = await appWith(true);
    prisma = app.get(PrismaService);
    her = await account();
    conditionId = (await post(her, '/health/conditions', { name: 'Migraine', status: 'ACTIVE' })).id;
    await post(her, '/health/conditions', { name: 'Synthetic other condition', status: 'ACTIVE' });
    await symptom(her);
    await symptom(her, { startedAt: at('2026-03-12') });
    // Linked though its type is not listed; and neither listed nor linked.
    await symptom(her, { name: 'Nausea', termCode: 'NAUSEA', conditionId, startedAt: at('2026-03-11') });
    await symptom(her, { name: 'Cramps', termCode: 'CRAMPS', startedAt: at('2026-03-11') });
    await symptom(her, { startedAt: undefined, startedOn: { value: null, precision: 'UNKNOWN' } });
    await post(her, '/health/medications', { name: 'Synthetic linked medicine', conditionId, status: 'ACTIVE', startedOn: { value: '2026-03-01', precision: 'DAY' } });
    await post(her, '/health/medications', { name: 'Synthetic other medicine', status: 'ACTIVE', startedOn: { value: '2026-03-01', precision: 'DAY' } });
    await post(her, '/health/measurements', { type: 'HEART_RATE', value: 64, unit: 'bpm', measuredAt: at('2026-03-10') });
    await post(her, '/health/measurements', { type: 'WEIGHT', value: 61, unit: 'kg', measuredAt: at('2026-03-10') });
    await post(her, '/health/check-ins', { kind: 'STRESS', stressLevel: 'HIGH', occurredAt: at('2026-03-10') });
    await post(her, '/health/check-ins', { kind: 'MOOD', rating: 2, occurredAt: at('2026-03-10') });
    await post(her, '/health/sleep', { startedAt: at('2026-03-09'), durationMinutes: 300 });
    await post(her, '/health/journal', { content: 'synthetic private words', occurredAt: at('2026-03-10') });
    await post(her, '/health/bleeding-days', { day: '2026-03-10', intensity: 'LIGHT' });
    await switchOn(her).expect(200);
  }, 180_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('in preview is available and marked unreviewed; a module with no definition stays planned', async () => {
    const modules = (await get(her, '/health/profile/me/modules').expect(200)).body as Array<Record<string, unknown>>;
    expect(modules.find((module) => module.key === 'migraine')).toMatchObject({ availability: 'AVAILABLE', enabled: true, reviewStatus: 'NOT_CLINICALLY_REVIEWED' });
    expect(modules.find((module) => module.key === 'thyroid')).toMatchObject({ availability: 'PLANNED', enabled: false });
    await http().put('/health/profile/me/modules/thyroid').set(her.auth).send({ enabled: true }).expect(400);
    await get(her, '/health/modules/thyroid').expect(404);
    // Open in preview, but she has not switched it on.
    await get(her, '/health/modules/pcos').expect(404);
    await get(her, '/health/modules/nothing').expect(404);
  });

  it('she must switch it on, and needs no diagnosis to do so', async () => {
    const other = await account();
    await get(other, '/health/modules/migraine').expect(404);
    await switchOn(other).expect(200);
    const empty = await page(other);
    expect(empty).toMatchObject({ reviewStatus: 'NOT_CLINICALLY_REVIEWED', conditions: [] });
    for (const section of empty.sections) expect(section, section.section).toMatchObject({ total: 0, undated: 0, latest: null });
    expect(await prisma.medicalCondition.count({ where: { userId: other.userId } })).toBe(0);
    const report = (await get(other, '/health/modules/migraine/report').expect(200)).body;
    expect(report.gaps[0]).toEqual({ code: 'NO_CONDITION_RECORD' });
    expect(report.gaps.filter((gap: { code: string }) => gap.code === 'NO_RECORDS')).toHaveLength(SYNTHETIC.reportSections.length);
    // Nothing of hers reaches the other account.
    expect(JSON.stringify(report)).not.toContain('Headache');
    await switchOn(other, false).expect(200);
    await get(other, '/health/modules/migraine').expect(404);
  });

  it('summarises by section with counts and dates only', async () => {
    const summary = await page(her);
    expect(summary.module).toEqual({ key: 'migraine', title: 'Migraine', version: 1 });
    expect(summary.conditions).toEqual([{ id: conditionId, name: 'Migraine', status: 'ACTIVE' }]);
    const counts = Object.fromEntries(summary.sections.map((section: { section: string; total: number; undated: number }) => [section.section, [section.total, section.undated]]));
    expect(counts).toEqual({
      conditions: [1, 0], symptoms: [3, 1], medications: [1, 0], laboratory: [0, 0], measurements: [1, 0],
      events: [0, 0], bleeding: [1, 0], sleep: [1, 0], 'check-ins': [1, 0],
    });
    expect(summary.sections.find((section: { section: string }) => section.section === 'symptoms').latest).toMatchObject({ value: at('2026-03-12') });

    const oneDay = await page(her, `?from=${at('2026-03-11')}&to=${at('2026-03-11')}`);
    const inRange = oneDay.sections.find((section: { section: string }) => section.section === 'symptoms');
    // Only the dated count follows the range; what has no date is always shown.
    expect([inRange.total, inRange.undated, inRange.latest.value]).toEqual([1, 1, at('2026-03-11')]);
  });

  it('says why each item is there, and leaves out what is neither linked nor listed', async () => {
    expect(titles(await page(her, '?section=symptoms'))).toEqual(['Headache:LISTED', 'Nausea:LINKED', 'Headache:LISTED']);
    expect(titles(await page(her, '?section=symptoms&undated=true'))).toEqual(['Headache:LISTED']);
    expect(titles(await page(her, '?section=medications'))).toEqual(['Medication: Synthetic linked medicine:LINKED']);
    expect((await page(her, '?section=measurements')).data.map((item: { title: string }) => item.title)).toEqual(['HEART_RATE']);
    expect((await page(her, '?section=check-ins')).data.map((item: { title: string }) => item.title)).toEqual(['Stress']);
  });

  it('pages each item exactly once, within a date range, and a cursor works only where it was issued', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let first: string | null = null;
    do {
      const body: { data: Array<{ id: string }>; nextCursor: string | null } = await page(her, `?section=symptoms&limit=1${cursor ? `&cursor=${cursor}` : ''}`);
      seen.push(...body.data.map((item) => item.id));
      cursor = body.nextCursor;
      first ??= cursor;
    } while (cursor);
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(3);
    expect(titles(await page(her, `?section=symptoms&from=${at('2026-03-11')}&to=${at('2026-03-11')}`))).toEqual(['Nausea:LINKED']);
    await get(her, `/health/modules/migraine?section=sleep&cursor=${first}`).expect(400);
    await get(her, `/health/modules/migraine?section=symptoms&undated=true&cursor=${first}`).expect(400);
    const other = await account();
    await switchOn(other).expect(200);
    await get(other, `/health/modules/migraine?section=symptoms&cursor=${first}`).expect(400);
  });

  it('shows nothing linked or listed where she has no condition record and the module names no type', async () => {
    const without = await account();
    await symptom(without);
    await symptom(without, { name: 'Cramps', termCode: 'CRAMPS' });
    await post(without, '/health/medications', { name: 'Synthetic medicine', status: 'ACTIVE' });
    await prisma.laboratoryResult.create({ data: { userId: without.userId, testName: 'Synthetic test', textValue: 'synthetic', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
    await switchOn(without).expect(200);
    const counts = Object.fromEntries((await page(without)).sections.map((section: { section: string; total: number }) => [section.section, section.total]));
    expect(counts).toMatchObject({ symptoms: 1, medications: 0, laboratory: 0, events: 0, conditions: 0 });
  });

  it('a cursor from one module is refused by another, and only modules she uses are exported', async () => {
    const both = await account();
    await symptom(both);
    await symptom(both);
    await switchOn(both).expect(200);
    const service = app.get(ConditionRecordsService);
    expect(await prisma.$transaction((tx) => service.reportKeys(tx, both.userId))).toEqual(['migraine']);
    await http().put('/health/profile/me/modules/pcos').set(both.auth).send({ enabled: true }).expect(200);
    const cursor = (await page(both, '?section=symptoms&limit=1')).nextCursor;
    await get(both, `/health/modules/pcos?section=symptoms&cursor=${cursor}`).expect(400);
    await get(both, `/health/modules/migraine?section=symptoms&cursor=${cursor}`).expect(200);
  });

  it('a long section is cut in the answer, says so, and is whole in the export', async () => {
    const long = await account();
    const many = REPORT_SECTION_LIMIT + 3;
    await prisma.symptomEntry.createMany({
      data: Array.from({ length: many }, (_, index) => ({
        userId: long.userId, name: 'Headache', termVocabulary: 'symptom', termCode: 'HEADACHE', termDisplay: 'Headache', termVersion: 1, termMapping: 'MAPPED' as const,
        startedAt: new Date(Date.UTC(2025, 0, 1) + index * 3_600_000), startedPrecision: 'DATETIME' as const, startedTimeZoneSource: 'NOT_CAPTURED' as const,
        source: 'USER_ENTERED' as const, verification: 'UNVERIFIED' as const, inputChannel: 'FORM' as const,
      })),
    });
    await switchOn(long).expect(200);
    const report = (await get(long, '/health/modules/migraine/report').expect(200)).body;
    const symptoms = report.sections.find((section: { section: string }) => section.section === 'symptoms');
    expect([symptoms.total, symptoms.items.length]).toEqual([many, REPORT_SECTION_LIMIT]);
    expect(report.gaps).toContainEqual({ code: 'TRUNCATED', section: 'symptoms', count: 3 });
    const exported = await prisma.$transaction(async (tx) => {
      let text = '';
      for await (const chunk of app.get(ConditionRecordsService).exportReport(tx, long.userId, 'migraine')) text += chunk;
      return JSON.parse(text);
    }, { timeout: 60_000 });
    const items = exported.sections.find((section: { section: string }) => section.section === 'symptoms').items as Array<{ id: string }>;
    expect(new Set(items.map((item) => item.id)).size).toBe(many);
  }, 120_000);

  it('refuses hostile or meaningless requests', async () => {
    for (const query of [
      '?section=journal', '?section=food', '?section=', '?section=symptoms&limit=0', '?section=symptoms&limit=101', '?section=symptoms&undated=1',
      '?section=symptoms&cursor=abc', '?from=not-a-date', '?from=2026-03-02&to=2026-03-01', '?limit=5', '?cursor=x', '?undated=true',
      "?section=symptoms'--", '?userId=someone', '?ownerId=someone', '?section=symptoms&section=sleep',
    ]) {
      expect((await get(her, `/health/modules/migraine${query}`)).status, query).toBe(400);
    }
    await get(her, '/health/modules/__proto__').expect(404);
    await get(her, '/health/modules/constructor/report').expect(404);
    await request(app.getHttpServer()).get('/health/modules/migraine').expect(401);
    await request(app.getHttpServer()).get('/health/modules/migraine/report').expect(401);
  });

  it('gives her a report with sources, verification and what is missing, and never the journal', async () => {
    const report = (await get(her, '/health/modules/migraine/report').expect(200)).body;
    expect(report.sections.map((section: { section: string }) => section.section)).toEqual(SYNTHETIC.reportSections);
    const symptoms = report.sections.find((section: { section: string }) => section.section === 'symptoms');
    expect(symptoms).toMatchObject({ total: 3, undated: 1 });
    expect(symptoms.items).toHaveLength(4);
    expect(symptoms.items[0].provenance).toMatchObject({ sourceType: 'SymptomEntry', source: expect.any(String), verification: expect.any(String), inputChannel: expect.any(String) });
    expect(report.gaps).toEqual([{ code: 'UNDATED_RECORDS', section: 'symptoms', count: 1 }]);
    expect(JSON.stringify(report)).not.toMatch(/synthetic private words|Journal entry|Cramps|other medicine/);
  });

  it('the report written for export holds the same items', async () => {
    const service = app.get(ConditionRecordsService);
    const exported = await prisma.$transaction(async (tx) => {
      expect(await service.reportKeys(tx, her.userId)).toEqual(['migraine']);
      let text = '';
      for await (const chunk of service.exportReport(tx, her.userId, 'migraine')) text += chunk;
      return JSON.parse(text);
    });
    const report = (await get(her, '/health/modules/migraine/report').expect(200)).body;
    expect(exported.sections).toEqual(report.sections.map(({ section, items }: { section: string; items: unknown[] }) => ({ section, items })));
    expect(exported).toMatchObject({ reviewStatus: 'NOT_CLINICALLY_REVIEWED', conditions: report.conditions });
  });

  it('her real data export carries that report beside her records', async () => {
    const requested = (await http().post('/data-rights/exports').set(her.auth).send({ scope: 'ALL', password: her.account.password }).expect(202)).body;
    let status = requested.status;
    for (let i = 0; i < 300 && ['REQUESTED', 'RUNNING'].includes(status); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      status = (await get(her, `/data-rights/exports/${requested.id}`).expect(200)).body.status;
    }
    expect(status).toBe('READY');
    const archive = await http()
      .post(`/data-rights/exports/${requested.id}/download`)
      .set(her.auth)
      .send({ password: her.account.password })
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const folder = mkdtempSync(join(tmpdir(), 'femme-module-export-'));
    try {
      writeFileSync(join(folder, 'export.zip'), archive.body as Buffer);
      execFileSync('unzip', ['-q', join(folder, 'export.zip'), '-d', join(folder, 'out')]);
      const report = JSON.parse(readFileSync(join(folder, 'out', 'reports', 'migraine.json'), 'utf8'));
      expect(report.module.key).toBe('migraine');
      expect(report.sections.find((section: { section: string }) => section.section === 'symptoms').items).toHaveLength(4);
      const manifest = JSON.parse(readFileSync(join(folder, 'out', 'manifest.json'), 'utf8'));
      expect(manifest.files.map((file: { path: string }) => file.path)).toContain('reports/migraine.json');
    } finally {
      rmSync(folder, { recursive: true, force: true });
      const row = await prisma.exportRequest.findUniqueOrThrow({ where: { id: requested.id } });
      if (row.artefactKey) await app.get(LocalPrivateStorageService).deleteExport(row.artefactKey);
    }
  }, 120_000);

  it('switching it off takes away the page and the report, and no record', async () => {
    const count = () => prisma.symptomEntry.count({ where: { userId: her.userId } });
    const before = await count();
    await switchOn(her, false).expect(200);
    await get(her, '/health/modules/migraine').expect(404);
    expect(await count()).toBe(before);
    await switchOn(her).expect(200);
    await page(her);
  });

  it('is off without preview: not available, not switchable, no page, no report, though she had switched it on', async () => {
    await app.close();
    app = await appWith(false);
    prisma = app.get(PrismaService);
    const listed = (await get(her, '/health/profile/me/modules').expect(200)).body.find((module: { key: string }) => module.key === 'migraine');
    expect(listed).toMatchObject({ availability: 'PLANNED', enabled: false });
    expect(listed).not.toHaveProperty('reviewStatus');
    await switchOn(her).expect(400);
    await get(her, '/health/modules/migraine').expect(404);
    await get(her, '/health/modules/migraine/report').expect(404);
    expect(await prisma.$transaction((tx) => app.get(ConditionRecordsService).reportKeys(tx, her.userId))).toEqual([]);
  }, 120_000);
});
