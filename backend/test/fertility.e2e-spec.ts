import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { AnalysisRegistry } from '../src/modules/findings/analysis-registry.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { FERTILITY_ANALYSIS_KEY, FERTILITY_CONTRACT_FIXTURES } from '../src/modules/reproductive-analysis/fertility-estimate.analysis.js';
import { FERTILITY_RULE_KEY } from '../src/modules/reproductive-analysis/fertility-parameters.js';
import { IntelligenceClient } from '../src/modules/reproductive-analysis/intelligence-client.js';
import { FertilityRegistrar } from '../src/modules/reproductive-analysis/reproductive-analysis.module.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { computingNow } from './helpers/computing-now.js';

/**
 * M7.2 stage D (REP-040, REP-041): the fertility mechanism end to end, against the real service. The rule used here is
 * a SYNTHETIC test rule that exists only while this file runs; no clinical rule is authored, seeded or approved.
 * Until a reviewed rule exists the analysis is simply not there, and the first tests prove it.
 */
const CONTRACT = join(import.meta.dirname, '../../contracts/intelligence');
const DAY = 86_400_000;
const SLOT = { findingType: 'ovulation-estimate' };

describe('Fertility estimates (e2e, M7.2 REP-040)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let registry: AnalysisRegistry;
  let registrar: FertilityRegistrar;
  let compute: ReturnType<typeof computingNow>;
  let client: IntelligenceClient;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const synthetic = (JSON.parse(readFileSync(join(CONTRACT, 'fixtures/reproductive/fertility-calendar-only.request.json'), 'utf8')) as { fertility: Record<string, number> }).fertility;
  const realUrl = process.env.FEMME_INTELLIGENCE_URL;

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, token: (await login(app, created)).accessToken };
  };
  const cycles = async (userId: string, intervals: number[], daysAgo: number) => {
    const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`).getTime();
    let start = today - daysAgo * DAY - intervals.reduce((sum, value) => sum + value, 0) * DAY;
    const firstOfLatest = { value: 0 };
    for (let index = 0; index <= intervals.length; index += 1) {
      await prisma.cycleRecord.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId, periodStart: new Date(start), periodEnd: index < intervals.length ? new Date(start + 4 * DAY) : null } });
      firstOfLatest.value = start;
      if (index < intervals.length) start += intervals[index] * DAY;
    }
    return new Date(firstOfLatest.value);
  };
  const chart = async (userId: string, first: Date, days: number, shiftFrom: number) => {
    for (let offset = 0; offset < days; offset += 1) {
      const celsius = 36.4 + 0.01 * (offset % 3) + (offset >= shiftFrom ? 0.35 : 0);
      await prisma.reproductiveObservation.create({
        data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, source: 'DEVICE_IMPORTED', inputChannel: 'CONNECTED_DATA', userId, type: 'BASAL_BODY_TEMPERATURE', observedOn: new Date(first.getTime() + offset * DAY), numericValue: celsius.toFixed(2), temperatureUnit: 'CELSIUS' },
      });
    }
  };
  const consent = (allowed: boolean) => {
    const access = app.get(AccessControlService);
    const original = access.authorize.bind(access);
    return vi.spyOn(access, 'authorize').mockImplementation((tx, req) =>
      req.purpose === 'CYCLE_PREDICTION' ? Promise.resolve(allowed ? { authorized: true, reason: 'RESOURCE_OWNER' } : { authorized: false, reason: 'CONSENT_NOT_ACTIVE' as never }) : original(tx, req),
    );
  };
  const consentService = (granted: boolean) =>
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockResolvedValue(granted ? ({ authorized: true } as never) : ({ authorized: false, reason: 'NO_CONSENT' } as never));

  /** A synthetic APPROVED rule written through the same database rules as any other (four eyes, evidence, hash).
   *  Staff, definition and source rows are fixed and reused: rule rows are append-only, so they stay in the test database. */
  const approveSyntheticRule = async () => {
    const tag = randomUUID().replace(/-/g, '').slice(0, 12);
    await prisma.$executeRawUnsafe(`
      INSERT INTO "StaffAccount" ("id","email","displayName","status","updatedAt") VALUES ('m72-author','m72-author@fertility.test','Synthetic','ACTIVE',NOW()),('m72-reviewer','m72-reviewer@fertility.test','Synthetic','ACTIVE',NOW()) ON CONFLICT DO NOTHING;
      INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt","reliability","relevance","applicability","assessedById","assessedAt","nextAssessmentDue")
        VALUES ('m72-src','CLINICAL_GUIDELINE','Synthetic source','Synthetic publisher',2024,'m72-reviewer',NOW(),'HIGH','MODERATE','Synthetic applicability','m72-reviewer',NOW(),CURRENT_DATE + 365) ON CONFLICT DO NOTHING;
      INSERT INTO "RuleDefinition" ("id","key","kind","createdById") VALUES ('m72-def','${FERTILITY_RULE_KEY}','CALCULATION_METHOD','m72-author') ON CONFLICT DO NOTHING;
    `);
    const [{ next }] = await prisma.$queryRawUnsafe<{ next: number }[]>(`SELECT COALESCE(MAX("number"),0)+1 AS next FROM "RuleVersion" WHERE "ruleDefinitionId"='m72-def'`);
    const parameters = JSON.stringify(synthetic).replace(/'/g, "''");
    const id = `m72-ver-${tag}`;
    await prisma.$executeRawUnsafe(`
      INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","healthDomains","analyticalPurpose","requiredInputs","method","rationale","limitations","parameters","authorId","updatedAt")
        VALUES ('${id}','m72-def',${Number(next)},ARRAY['synthetic-domain']::text[],'Synthetic purpose',ARRAY['synthetic.input']::text[],'Synthetic method','Synthetic rationale','Synthetic limitations','${parameters}'::jsonb,'m72-author',NOW());
      INSERT INTO "RuleVersionEvidence" ("ruleVersionId","evidenceSourceId") VALUES ('${id}','m72-src');
      UPDATE "RuleVersion" SET "status"='IN_REVIEW' WHERE "id"='${id}';
      UPDATE "RuleVersion" SET "status"='APPROVED',"reviewerId"='m72-reviewer',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 180 WHERE "id"='${id}';
    `);
    return id;
  };
  const retire = (id: string) =>
    prisma.$executeRawUnsafe(`UPDATE "RuleVersion" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='Synthetic retirement' WHERE "id"='${id}'`);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    registry = app.get(AnalysisRegistry);
    registrar = app.get(FertilityRegistrar);
    compute = computingNow(app);
    client = app.get(IntelligenceClient);
  }, 120_000);

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.FEMME_INTELLIGENCE_URL = realUrl;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.outboxEvent.updateMany({ where: { type: 'analysis.requested', status: { in: ['PENDING', 'PROCESSING'] } }, data: { status: 'DEAD', lockedAt: null, lockToken: null } });
    await app.close();
  });

  describe('with no approved rule: inactive, and nothing is asked of anyone', () => {
    it('the analysis does not exist, its status says INACTIVE, and computing it is refused', async () => {
      expect(registry.latest(FERTILITY_ANALYSIS_KEY)).toBeUndefined();
      expect(await registrar.refresh()).toEqual({ state: 'INACTIVE', reason: 'NO_APPROVED_RULE' });
      const her = await account();
      consentService(true);
      const status = await http().get('/health/cycle-predictions/status').set(bearer(her.token)).expect(200);
      expect(status.body.fertility).toEqual({ state: 'INACTIVE', reasons: [], finding: null });
      await expect(compute.compute(her.userId, FERTILITY_ANALYSIS_KEY, SLOT)).rejects.toMatchObject({ status: 404 });
    });

    it('records written meanwhile queue no fertility request and the service is never called for it', async () => {
      const her = await account();
      const spy = vi.spyOn(client, 'postJson');
      await cycles(her.userId, [28, 29, 27, 30, 28, 29], 6);
      const events = await prisma.outboxEvent.findMany({ where: { type: 'analysis.requested', dedupeKey: { startsWith: `${her.userId}-` } } });
      expect(events.map((event) => event.dedupeKey.replace(/-\d{12}$/, '').replace(her.userId + '-', ''))).toEqual(['cycle-prediction']);
      expect(spy).not.toHaveBeenCalled();
    });

  });

  describe('once a reviewed rule is approved (a synthetic one, retired when this file ends)', () => {
    let versionId = '';
    beforeAll(async () => {
      versionId = await approveSyntheticRule();
    });
    afterAll(async () => {
      await retire(versionId);
    });

    it('activates, pins the exact rule version, and start-up verification accepts it', async () => {
      expect((await registrar.refresh()).state).toBe('ACTIVE');
      expect(registry.latest(FERTILITY_ANALYSIS_KEY)).toMatchObject({ key: FERTILITY_ANALYSIS_KEY });
      await expect(registry.verify()).resolves.toBeUndefined();
    });

    it.each(FERTILITY_CONTRACT_FIXTURES)('answers %s exactly as the shared fixture says', async (name) => {
      const raw = readFileSync(join(CONTRACT, 'fixtures/reproductive', `${name}.request.json`));
      const expected = JSON.parse(readFileSync(join(CONTRACT, 'fixtures/reproductive', `${name}.response.json`), 'utf8')) as unknown;
      expect(await client.postJson({ path: '/internal/v1/reproductive/analyses', body: raw })).toEqual(expected);
    });

    it('turns a temperature chart into a pinned finding and three linked estimates, and goes stale on a new reading', async () => {
      await registrar.refresh();
      const her = await account();
      const first = await cycles(her.userId, [28, 29, 27, 30, 28, 29], 3);
      await chart(her.userId, first, 20, 14);
      consent(true);
      const outcome = await compute.compute(her.userId, FERTILITY_ANALYSIS_KEY, SLOT);
      expect(outcome.status).toBe('WRITTEN');
      const finding = await prisma.finding.findUniqueOrThrow({ where: { id: (outcome as { findingId: string }).findingId } });
      expect(finding).toMatchObject({ analysisKey: FERTILITY_ANALYSIS_KEY, status: 'CURRENT', contentClass: 'ANALYTICAL_OBSERVATION' });
      const pins = await prisma.findingRulePin.findMany({ where: { findingId: finding.id }, include: { ruleVersion: { include: { ruleDefinition: true } } } });
      expect(pins.map((pin) => pin.ruleVersion.ruleDefinition.key)).toContain(FERTILITY_RULE_KEY);
      expect(finding.outcome).toBe('RESULT');
      const rows = await prisma.cyclePrediction.findMany({ where: { userId: her.userId, findingId: finding.id } });
      expect(rows.map((row) => row.type).sort()).toEqual(['FERTILE_WINDOW_END', 'FERTILE_WINDOW_START', 'OVULATION']);
      expect(rows.every((row) => row.confidence === null && row.source === 'SYSTEM_GENERATED')).toBe(true);
      await prisma.reproductiveObservation.create({
        data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, type: 'BASAL_BODY_TEMPERATURE', observedOn: new Date(first.getTime() + 21 * DAY), numericValue: '36.80', temperatureUnit: 'CELSIUS' },
      });
      expect((await prisma.finding.findUniqueOrThrow({ where: { id: finding.id } })).status).toBe('STALE');
    });

    it('queues a fertility request alongside the cycle one now that a rule is approved', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29], 6);
      const events = await prisma.outboxEvent.findMany({ where: { type: 'analysis.requested', dedupeKey: { startsWith: `${her.userId}-` } } });
      const keys = events.map((event) => event.dedupeKey.replace(her.userId + '-', '').replace(/-\d{12}$/, '')).sort();
      expect(keys).toEqual(['cycle-prediction', 'fertility-estimate']);
    });

    it('gives no estimate once she records hormonal contraception, and needs new periods after she stops (R-57)', async () => {
      await registrar.refresh();
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29], 3);
      consent(true);
      const compute1 = () => compute.compute(her.userId, FERTILITY_ANALYSIS_KEY, SLOT);
      const read = async (outcome: unknown) => prisma.finding.findUniqueOrThrow({ where: { id: (outcome as { findingId: string }).findingId } });
      const before = await read(await compute1());
      expect(before.outcome).toBe('RESULT');

      const pill = await prisma.contraceptionPeriod.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, method: 'COMBINED_PILL', startedPrecision: 'UNKNOWN', isCurrent: true } });
      expect((await prisma.finding.findUniqueOrThrow({ where: { id: before.id } })).status).toBe('STALE');
      const held = await read(await compute1());
      expect(held).toMatchObject({ outcome: 'INSUFFICIENT_DATA', status: 'CURRENT' });
      expect(await prisma.cyclePrediction.count({ where: { findingId: held.id } })).toBe(0);

      // stopped yesterday: none of her recorded periods started since
      const yesterday = new Date(new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`).getTime() - DAY);
      await http()
        .patch(`/health/profile/me/contraception/${pill.id}`)
        .set(bearer(her.token))
        .send({ expectedRevision: pill.revision, isCurrent: false, endedOn: { value: yesterday.toISOString().slice(0, 10), precision: 'DAY' } })
        .expect(200);
      const after = await read(await compute1());
      expect(after.outcome).toBe('INSUFFICIENT_DATA');
      expect(JSON.stringify(after.limitations)).toContain('since hormonal contraception ended');
    });

    it('without consent nothing is computed', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29], 3);
      consent(false);
      expect(await compute.compute(her.userId, FERTILITY_ANALYSIS_KEY, SLOT)).toMatchObject({ status: 'NOT_AUTHORIZED' });
    });
  });
});
