import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { NotFoundException, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { CycleAnalyticsService } from '../src/modules/cycle-analytics/cycle-analytics.service.js';
import { CycleCalendarService } from '../src/modules/cycle-calendar/cycle-calendar.service.js';
import { FindingInputReader } from '../src/modules/findings/finding-input-reader.js';
import { FINDINGS_CLOCK, type FindingsClock } from '../src/modules/findings/findings.constants.js';
import { RuleRegistryService } from '../src/modules/governance/rules/rule-registry.service.js';
import { VARIABILITY_RULE_KEY } from '../src/modules/reproductive-analysis/analytics-request.js';
import { CYCLE_PATTERNS_ANALYSIS_KEY } from '../src/modules/reproductive-analysis/cycle-patterns.analysis.js';
import { CYCLE_PREDICTION_ANALYSIS_KEY, NEXT_PERIOD_FINDING_TYPE } from '../src/modules/reproductive-analysis/cycle-prediction.analysis.js';
import { IntelligenceClient } from '../src/modules/reproductive-analysis/intelligence-client.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { HISTORY_NOW, HISTORY_PREFIX, seedDuplicateHistory } from './helpers/duplicate-history.js';
import { computingNow } from './helpers/computing-now.js';

/**
 * M2.4 gate 1, "no decision, no change": what every reader of periods, symptoms, measurements and laboratory results
 * returned **before M2.4 changed any reader**, for a history that already contains duplicates. The file was written
 * once, at stage A (`WRITE_DUPLICATE_BASELINE=1`), and is never rewritten to make a later stage pass. A later stage may
 * only remove named new fields that are empty before comparing. Needs the intelligence service. Synthetic data.
 */
const BASELINE = join(import.meta.dirname, 'reference/duplicates-baseline.json');
const WRITE = process.env.WRITE_DUPLICATE_BASELINE === '1';
const id = (name: string) => `${HISTORY_PREFIX}${name}`;

describe('duplicates: readers without any decision (e2e, M2.4 gate 1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let userId: string;
  const seen: Record<string, unknown> = {};

  const removeHistory = async () => {
    const owners = await prisma.cycleRecord.findMany({ where: { id: { startsWith: HISTORY_PREFIX } }, select: { userId: true }, distinct: ['userId'] });
    await prisma.user.deleteMany({ where: { id: { in: owners.map((row) => row.userId) } } });
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await removeHistory();

    // Fixed clocks; no rule that another test file may have approved; consent for the two analyses.
    vi.spyOn(CycleCalendarService.prototype as unknown as { now(): Date }, 'now').mockReturnValue(HISTORY_NOW);
    vi.spyOn(CycleAnalyticsService.prototype as unknown as { now(): Date }, 'now').mockReturnValue(HISTORY_NOW);
    vi.spyOn(app.get<FindingsClock>(FINDINGS_CLOCK), 'now').mockReturnValue(HISTORY_NOW);
    const rules = app.get(RuleRegistryService);
    const latest = rules.latestApproved.bind(rules);
    vi.spyOn(rules, 'latestApproved').mockImplementation((key) => (key === VARIABILITY_RULE_KEY ? Promise.reject(new NotFoundException()) : latest(key)));
    const access = app.get(AccessControlService);
    const authorize = access.authorize.bind(access);
    vi.spyOn(access, 'authorize').mockImplementation((tx, req) =>
      req.purpose === 'CYCLE_PREDICTION' || req.purpose === 'CYCLE_INSIGHTS' ? Promise.resolve({ authorized: true, reason: 'RESOURCE_OWNER' }) : authorize(tx, req),
    );
    const sent = vi.spyOn(app.get(IntelligenceClient), 'postJson');

    const account = await createVerifiedAccount(app, prisma);
    userId = account.userId;
    const token = (await login(app, account)).accessToken;
    await seedDuplicateHistory(prisma, userId);

    const read = async (path: string) => (await request(app.getHttpServer()).get(path).set({ Authorization: `Bearer ${token}` }).expect(200)).body as Record<string, unknown>;

    seen.periodList = await read('/health/cycles');
    seen.periodDetail = await read(`/health/cycles/${id('p4-import')}`);
    seen.symptomList = await read('/health/symptoms');
    seen.symptomDetail = await read(`/health/symptoms/${id('s1')}`);
    seen.measurementList = await read('/health/measurements');
    seen.measurementDetail = await read(`/health/measurements/${id('w1-import')}`);
    seen.bloodPressure = await read(`/health/measurements/blood-pressure/${id('bp1')}`);
    seen.laboratoryList = await read('/health/laboratory-results');
    seen.laboratoryDetail = await read(`/health/laboratory-results/${id('l1')}`);
    seen.calendar = await read('/health/calendar?from=2026-01-01&to=2026-04-30');

    const timeline: unknown[] = [];
    let cursor: string | null = null;
    do {
      const page = await read(`/health/timeline?limit=7${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      const info = page.pageInfo as { nextCursor: string | null };
      cursor = info.nextCursor;
      // The cursor is signed with her account id, so only its presence is compared.
      timeline.push({ ...page, pageInfo: { ...info, nextCursor: cursor ? 'CURSOR' : null } });
    } while (cursor);
    seen.timeline = timeline;
    seen.timelineUndated = await read('/health/timeline/undated');

    for (const view of ['history', 'summary', 'trends']) seen[`analytics_${view}`] = await read(`/health/cycles/${view}`);

    const compute = computingNow(app);
    const slots: Array<[string, string]> = [
      [CYCLE_PREDICTION_ANALYSIS_KEY, NEXT_PERIOD_FINDING_TYPE],
      [CYCLE_PATTERNS_ANALYSIS_KEY, 'recurring-short-cycles'],
      [CYCLE_PATTERNS_ANALYSIS_KEY, 'recurring-long-cycles'],
      [CYCLE_PATTERNS_ANALYSIS_KEY, 'recurring-spotting-timing'],
    ];
    for (const [key, findingType] of slots) {
      expect(await compute.compute(userId, key, { findingType })).toMatchObject({ status: 'WRITTEN' });
      const finding = await prisma.finding.findFirstOrThrow({ where: { userId, analysisKey: key, findingType, status: 'CURRENT' } });
      seen[`finding_${findingType}`] = { outcome: finding.outcome, result: finding.result, insufficientReasons: finding.insufficientReasons, limitations: finding.limitations };
    }

    // Every request body that left for the intelligence service, once each, in a stable order.
    seen.intelligenceRequests = [...new Set(sent.mock.calls.map(([call]) => `${call.path} ${(call.body as Buffer).toString('utf8')}`))].sort();

    // The rows the shared findings reader hands to every analysis that reads periods (fertility included).
    const inputs = await app.get(FindingInputReader).context(userId).readTable('CycleRecord', { columns: ['id', 'periodStart', 'periodEnd', 'bleedingIntensity', 'source', 'verification'] });
    seen.findingPeriodRows = inputs.rows;
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.outboxEvent.updateMany({ where: { type: 'analysis.requested', status: { in: ['PENDING', 'PROCESSING'] } }, data: { status: 'DEAD', lockedAt: null, lockToken: null } });
    await removeHistory();
    await app.close();
  });

  it('returns exactly what was returned before M2.4', () => {
    // The one field stage C added to these responses is removed only where it is empty: a set value would fail the test.
    // M5.5 added the laboratory vocabulary's reading of a result's name; removed only where it is empty or not yet read.
    const unread: Record<string, unknown> = { testDisplay: null, testLoinc: null, testMappingReason: null, testVersion: null, testVocabulary: null, testMapping: 'LEGACY_UNCHECKED' };
    const empty = (key: string, value: unknown) =>
      (key === 'duplicateOfId' && value === null) || (key in unread && value === unread[key]) || (key === 'testCandidates' && Array.isArray(value) && value.length === 0);
    const now = JSON.parse(JSON.stringify(seen).split(userId).join('USER'), (key, value) => (empty(key, value) ? undefined : value)) as Record<string, unknown>;
    if (WRITE) writeFileSync(BASELINE, `${JSON.stringify(now, null, 1)}\n`);
    expect(existsSync(BASELINE), 'the stage A baseline file is missing').toBe(true);
    const before = JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(now).sort()).toEqual(Object.keys(before).sort());
    for (const key of Object.keys(before)) expect(now[key], key).toEqual(before[key]);
  });

  it('the baseline really contains the duplicates and reaches the intelligence service', () => {
    const before = JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, any>;
    const text = JSON.stringify(before);
    for (const name of ['p4-import', 'p5-again', 'p6-near', 's1-again', 'w1-import', 'bp2', 'l1-again']) expect(text, name).toContain(id(name));
    expect(before.intelligenceRequests.length).toBeGreaterThanOrEqual(3);
    expect(before.analytics_history.analytics.state).not.toBe('UNAVAILABLE');
    expect(before.findingPeriodRows).toHaveLength(10);
    expect(before.calendar.days.length).toBe(120);
    expect(before.timeline.length).toBeGreaterThan(3);
    expect(before.timeline.at(-1).pageInfo.nextCursor).toBeNull();
  });
});
