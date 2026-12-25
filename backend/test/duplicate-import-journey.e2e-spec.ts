import { NotFoundException, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { CycleAnalyticsService } from '../src/modules/cycle-analytics/cycle-analytics.service.js';
import { FINDINGS_CLOCK, type FindingsClock } from '../src/modules/findings/findings.constants.js';
import { RuleRegistryService } from '../src/modules/governance/rules/rule-registry.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { VARIABILITY_RULE_KEY } from '../src/modules/reproductive-analysis/analytics-request.js';
import { CYCLE_PREDICTION_ANALYSIS_KEY, NEXT_PERIOD_FINDING_TYPE } from '../src/modules/reproductive-analysis/cycle-prediction.analysis.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { computingNow } from './helpers/computing-now.js';

/**
 * M2.4 gate 3, end to end with the real intelligence service: a manual period and an overlapping imported one, through
 * analytics, calendar and the next-period estimate, before she decides, after "discard the import" and after undo.
 * Needs the intelligence service. Synthetic data; the imported row is inserted directly (no import exists yet).
 */
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

describe('imported period journey (e2e, M2.4 gate 3)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let userId: string;
  let token: string;
  let manual: string;
  let imported: string;
  const http = () => request(app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const get = async (path: string) => (await http().get(path).set(auth()).expect(200)).body;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    // no variability rule another test file may have approved; consent for the estimate
    const rules = app.get(RuleRegistryService);
    const latest = rules.latestApproved.bind(rules);
    vi.spyOn(rules, 'latestApproved').mockImplementation((key) => (key === VARIABILITY_RULE_KEY ? Promise.reject(new NotFoundException()) : latest(key)));
    const access = app.get(AccessControlService);
    const authorize = access.authorize.bind(access);
    vi.spyOn(access, 'authorize').mockImplementation((tx, req) => (req.purpose === 'CYCLE_PREDICTION' ? Promise.resolve({ authorized: true, reason: 'RESOURCE_OWNER' }) : authorize(tx, req)));

    // the synthetic history ends in March 2026: calculate as of then
    vi.spyOn(app.get<FindingsClock>(FINDINGS_CLOCK), 'now').mockReturnValue(new Date('2026-04-01T12:00:00.000Z'));
    vi.spyOn(CycleAnalyticsService.prototype as unknown as { now(): Date }, 'now').mockReturnValue(new Date('2026-04-01T12:00:00.000Z'));

    const account = await createVerifiedAccount(app, prisma);
    userId = account.userId;
    token = (await login(app, account)).accessToken;
    const add = async (start: string, provenance: object = WORKFLOW_PROVENANCE.patientStructuredEntry) =>
      (await prisma.cycleRecord.create({ data: { userId, periodStart: day(start), ...(provenance as typeof WORKFLOW_PROVENANCE.patientStructuredEntry) } })).id;
    for (const start of ['2025-10-06', '2025-11-03', '2025-12-01', '2025-12-29', '2026-01-26', '2026-02-23']) await add(start);
    manual = await add('2026-03-23');
    imported = await add('2026-03-20', { source: 'DEVICE_IMPORTED', verification: 'UNVERIFIED', inputChannel: 'CONNECTED_DATA' });
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: userId } });
    await app.close();
  });

  type Estimate = { predictedDate: string; evidenceRecordIds: string[]; contextFlags: string[] };
  const estimate = async () => {
    const outcome = (await computingNow(app).compute(userId, CYCLE_PREDICTION_ANALYSIS_KEY, { findingType: NEXT_PERIOD_FINDING_TYPE })) as { status: string };
    const current = await prisma.finding.findFirstOrThrow({ where: { userId, analysisKey: CYCLE_PREDICTION_ANALYSIS_KEY, status: 'CURRENT' } });
    expect(['WRITTEN', 'UNCHANGED']).toContain(outcome.status);
    return { id: current.id, result: current.result as unknown as Estimate };
  };
  const history = async () => {
    const body = await get('/health/cycles/history');
    expect(body.analytics.state).toBe('AVAILABLE');
    return body.cycles.map((cycle: { id: string }) => cycle.id) as string[];
  };
  const statusOf = async (id: string) => (await prisma.finding.findUniqueOrThrow({ where: { id } })).status;

  it('counts nothing differently until she decides, then counts one cycle, and returns after undo', async () => {
    const candidates = (await get('/health/duplicates?type=PERIOD')).data;
    expect(candidates).toHaveLength(1);
    expect(candidates[0].availableActions).toEqual(['KEEP_BOTH', 'SAME_THING', 'DISCARD_IMPORT']);

    // before: nothing is decided for her. The engine consolidates overlapping starts and says so.
    const before = await estimate();
    expect(before.result.contextFlags).toContain('OVERLAPPING_RECORDS_CONSOLIDATED');
    expect(await history()).toEqual(expect.arrayContaining([manual, imported]));

    const made = (await http().post('/health/duplicates/decisions').set(auth()).send({ type: 'PERIOD', recordIds: [manual, imported], keptId: manual, choice: 'DISCARD_IMPORT' }).expect(201)).body;
    expect(await statusOf(before.id)).toBe('STALE');
    const after = await estimate();
    expect(after.result.contextFlags).not.toContain('OVERLAPPING_RECORDS_CONSOLIDATED');
    expect(after.result.evidenceRecordIds).toContain(manual);
    expect(after.result.evidenceRecordIds).not.toContain(imported);
    expect(after.result.predictedDate).toBe('2026-04-20'); // 28 days after the period she kept
    expect(before.result.predictedDate).not.toBe(after.result.predictedDate);
    const listed = await history();
    expect(listed).toContain(manual);
    expect(listed).not.toContain(imported);
    const calendar = await get('/health/calendar?from=2026-03-01&to=2026-03-31');
    expect(JSON.stringify(calendar)).not.toContain(imported);

    await http().post(`/health/duplicates/decisions/${made.id}/undo`).set(auth()).expect(200);
    expect(await statusOf(after.id)).toBe('STALE');
    const restored = await estimate();
    expect(restored.result.predictedDate).toBe(before.result.predictedDate);
    expect(restored.result.evidenceRecordIds).toEqual(before.result.evidenceRecordIds);
    expect(await history()).toContain(imported);
  }, 120_000);
});
