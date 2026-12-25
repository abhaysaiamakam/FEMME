import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { AnalysisRequestService } from '../src/modules/findings/analysis-request.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { CYCLE_ANALYTICS_PATH, CYCLE_PATTERNS_PATH, VARIABILITY_RULE_KEY } from '../src/modules/reproductive-analysis/analytics-request.js';
import { CYCLE_PATTERNS_ANALYSIS_KEY, PATTERN_CONTRACT_FIXTURES } from '../src/modules/reproductive-analysis/cycle-patterns.analysis.js';
import { IntelligenceClient } from '../src/modules/reproductive-analysis/intelligence-client.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { computingNow } from './helpers/computing-now.js';

/**
 * M7.3 stage C: the cycle analytics end to end, against the real intelligence service (history, summary, trends,
 * recurring patterns), with the shared contract replayed. The variability rule used here is a SYNTHETIC test rule that
 * exists only while this file runs; no clinical rule is authored, seeded or approved.
 */
const CONTRACT = join(import.meta.dirname, '../../contracts/intelligence');
const FIXTURES = join(CONTRACT, 'fixtures/cycle-analytics');
const DAY = 86_400_000;
const PATTERN_TYPES = ['recurring-short-cycles', 'recurring-long-cycles', 'recurring-spotting-timing'];

describe('Cycle analytics (e2e, M7.3)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let client: IntelligenceClient;
  let compute: ReturnType<typeof computingNow>;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const realUrl = process.env.FEMME_INTELLIGENCE_URL;

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, token: (await login(app, created)).accessToken };
  };
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  const day = (offset: number) => new Date(new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`).getTime() + offset * DAY);
  /** Cycle records whose start-to-start lengths are `intervals`, the last one starting `daysAgo` days ago, each with a 5-day period. */
  const cycles = async (userId: string, intervals: number[], daysAgo = 5, options: { withEnd?: boolean } = {}) => {
    let start = -daysAgo - intervals.reduce((sum, value) => sum + value, 0);
    const ids: string[] = [];
    for (let index = 0; index <= intervals.length; index += 1) {
      const row = await prisma.cycleRecord.create({
        data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId, periodStart: day(start), periodEnd: options.withEnd === false ? null : day(start + 4), cycleNotes: 'SENTINEL-NOTE' },
      });
      ids.push(row.id);
      if (index < intervals.length) start += intervals[index];
    }
    return { ids, firstStart: start - intervals.reduce((s, v) => s + v, 0) };
  };
  const spotting = (userId: string, cycleRecordId: string, startOffset: number, cycleDay: number) =>
    prisma.reproductiveObservation.create({
      data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId, cycleRecordId, type: 'SPOTTING', observedOn: day(startOffset + cycleDay - 1), valueCode: 'PRESENT' },
    });
  const consent = (allowed: boolean, purpose = 'CYCLE_INSIGHTS') => {
    const access = app.get(AccessControlService);
    const original = access.authorize.bind(access);
    return vi.spyOn(access, 'authorize').mockImplementation((tx, req) =>
      req.purpose === purpose ? Promise.resolve(allowed ? { authorized: true, reason: 'RESOURCE_OWNER' } : { authorized: false, reason: 'CONSENT_NOT_ACTIVE' as never }) : original(tx, req),
    );
  };
  const consentService = (granted: boolean) =>
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockResolvedValue(granted ? ({ authorized: true } as never) : ({ authorized: false, reason: 'NO_CONSENT' } as never));
  const grantRow = async (userId: string, status: 'GRANTED' | 'WITHDRAWN') => {
    const policy = await prisma.consentPolicy.findFirstOrThrow({ where: { purposeKey: 'CYCLE_INSIGHTS' } });
    return prisma.healthConsent.create({
      data: { userId, policyId: policy.id, type: policy.type, status, purposeKey: 'CYCLE_INSIGHTS', policyVersion: policy.version, grantedAt: status === 'GRANTED' ? new Date() : null, withdrawnAt: status === 'WITHDRAWN' ? new Date() : null },
    });
  };
  const events = (userId: string) => prisma.outboxEvent.findMany({ where: { type: 'analysis.requested', dedupeKey: { startsWith: `${userId}-` } } });

  /** A synthetic APPROVED rule written through the same database rules as any other. Rows are append-only and stay in the test database. */
  const approveRule = async (parameters: Record<string, unknown>) => {
    const tag = randomUUID().replace(/-/g, '').slice(0, 12);
    await prisma.$executeRawUnsafe(`
      INSERT INTO "StaffAccount" ("id","email","displayName","status","updatedAt") VALUES ('m73-author','m73-author@variability.test','Synthetic','ACTIVE',NOW()),('m73-reviewer','m73-reviewer@variability.test','Synthetic','ACTIVE',NOW()) ON CONFLICT DO NOTHING;
      INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt","reliability","relevance","applicability","assessedById","assessedAt","nextAssessmentDue")
        VALUES ('m73-src','CLINICAL_GUIDELINE','Synthetic source','Synthetic publisher',2024,'m73-reviewer',NOW(),'HIGH','MODERATE','Synthetic applicability','m73-reviewer',NOW(),CURRENT_DATE + 365) ON CONFLICT DO NOTHING;
      INSERT INTO "RuleDefinition" ("id","key","kind","createdById") VALUES ('m73-def','${VARIABILITY_RULE_KEY}','THRESHOLD','m73-author') ON CONFLICT DO NOTHING;
    `);
    const [{ next }] = await prisma.$queryRawUnsafe<{ next: number }[]>(`SELECT COALESCE(MAX("number"),0)+1 AS next FROM "RuleVersion" WHERE "ruleDefinitionId"='m73-def'`);
    const id = `m73-ver-${tag}`;
    const json = JSON.stringify(parameters).replace(/'/g, "''");
    await prisma.$executeRawUnsafe(`
      INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","healthDomains","analyticalPurpose","requiredInputs","method","rationale","limitations","parameters","authorId","updatedAt")
        VALUES ('${id}','m73-def',${Number(next)},ARRAY['synthetic-domain']::text[],'Synthetic purpose',ARRAY['synthetic.input']::text[],'Synthetic method','Synthetic rationale','Synthetic limitations','${json}'::jsonb,'m73-author',NOW());
      INSERT INTO "RuleVersionEvidence" ("ruleVersionId","evidenceSourceId") VALUES ('${id}','m73-src');
      UPDATE "RuleVersion" SET "status"='IN_REVIEW' WHERE "id"='${id}';
      UPDATE "RuleVersion" SET "status"='APPROVED',"reviewerId"='m73-reviewer',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 180 WHERE "id"='${id}';
    `);
    return id;
  };
  const retire = (id: string) => prisma.$executeRawUnsafe(`UPDATE "RuleVersion" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='Synthetic retirement' WHERE "id"='${id}'`);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    client = app.get(IntelligenceClient);
    compute = computingNow(app);
  }, 120_000);

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.FEMME_INTELLIGENCE_URL = realUrl;
    // an unreachable service in one test must not leave the circuit open for the next
    (client as unknown as { breaker: { succeed(): void } }).breaker.succeed();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.outboxEvent.updateMany({ where: { type: 'analysis.requested', status: { in: ['PENDING', 'PROCESSING'] } }, data: { status: 'DEAD', lockedAt: null, lockToken: null } });
    await app.close();
  });

  describe('the shared contract, replayed against the real service', () => {
    const scenarios = readdirSync(FIXTURES).filter((name) => name.endsWith('.request.json')).map((name) => name.replace('.request.json', ''));

    it('has the scenarios the backend promises to replay', () => {
      expect(scenarios.length).toBeGreaterThanOrEqual(20);
      for (const name of PATTERN_CONTRACT_FIXTURES) expect(scenarios).toContain(name);
    });

    it.each(['steady-ten-cycles', 'lengthening-eight', 'exclusions-of-every-kind', 'overlap-and-merge', 'leap-year-lengths', 'variability-flag-exceeded', 'no-history', 'recurring-spotting', 'spotting-without-period-end', 'long-history-sixty'])(
      'answers %s exactly as the shared fixtures say, on both routes',
      async (name) => {
        const raw = readFileSync(join(FIXTURES, `${name}.request.json`));
        for (const [suffix, path] of [['analytics', CYCLE_ANALYTICS_PATH], ['patterns', CYCLE_PATTERNS_PATH]] as const) {
          const expected = JSON.parse(readFileSync(join(FIXTURES, `${name}.${suffix}.response.json`), 'utf8')) as unknown;
          expect(await client.postJson({ path, body: raw })).toEqual(expected);
        }
      },
    );
  });

  describe('history, summary and trends for the woman herself', () => {
    it('returns her records in order with computed lengths, exclusions and durations, never her notes', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29]);
      const response = await http().get('/health/cycles/history').set(bearer(her.token)).expect(200);
      expect(response.body.analytics).toMatchObject({ state: 'AVAILABLE', reasons: [] });
      expect(response.body.cycles).toHaveLength(7);
      expect(response.body.cycles.map((cycle: { computed: { intervalToNextDays: number | null } }) => cycle.computed.intervalToNextDays)).toEqual([28, 29, 27, 30, 28, 29, null]);
      expect(response.body.cycles[0]).toMatchObject({ computed: { periodLengthDays: 5, state: 'INCLUDED', exclusionReason: null }, provenance: expect.anything() });
      expect(JSON.stringify(response.body)).not.toContain('SENTINEL-NOTE');
      expect(response.body.truncated).toBe(false);
    });

    it('reports exclusions with their reason and keeps excluded records out of every interval', async () => {
      const her = await account();
      await cycles(her.userId, [28, 28, 28, 28]);
      await prisma.cycleRecord.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, periodStart: day(-3), periodEnd: day(-2) } });      // overlaps her latest period
      const response = await http().get('/health/cycles/history').set(bearer(her.token)).expect(200);
      const excluded = response.body.cycles.filter((cycle: { computed: { state: string } }) => cycle.computed.state === 'EXCLUDED');
      expect(excluded).toHaveLength(1);
      expect(excluded[0].computed.exclusionReason).toBe('OVERLAPPING_PERIOD');
      const summary = await http().get('/health/cycles/summary').set(bearer(her.token)).expect(200);
      expect(summary.body.dataQuality).toMatchObject({ accepted_cycle_count: 5, used_interval_count: 4, excluded_record_count: 1 });
    });

    it('summarises variability per window, with the flag inactive while no reviewed rule exists', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 35, 28, 29]);
      const summary = (await http().get('/health/cycles/summary').set(bearer(her.token)).expect(200)).body;
      expect(summary.variability.map((window: { label: string }) => window.label)).toEqual(['LAST_6', 'LAST_12', 'LAST_24', 'ALL']);
      expect(summary.variability[0]).toMatchObject({ intervalCount: 6, medianDays: 28.5, rangeDays: 8, minimumDays: 27, maximumDays: 35 });
      expect(summary.variabilityFlag).toMatchObject({ status: 'FLAG_INACTIVE', exceedsThreshold: null, rule: null });
    });

    it('evaluates the variability flag only against an approved rule, and says which version', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 35, 28, 29]);
      const ruleId = await approveRule({ window_cycles: 6, max_range_days: 7 });
      try {
        const summary = (await http().get('/health/cycles/summary').set(bearer(her.token)).expect(200)).body;
        expect(summary.variabilityFlag).toMatchObject({ status: 'EVALUATED', exceedsThreshold: true, windowCycles: 6, maxRangeDays: 7, observedRangeDays: 8, rule: { key: VARIABILITY_RULE_KEY, version: expect.any(Number) } });
      } finally {
        await retire(ruleId);
      }
      const after = (await http().get('/health/cycles/summary').set(bearer(her.token)).expect(200)).body;
      expect(after.variabilityFlag.status).toBe('FLAG_INACTIVE');
    });

    it('finds a clear lengthening and says how it knows, and claims nothing for a flat history or a short one', async () => {
      const her = await account();
      await cycles(her.userId, [26, 27, 28, 29, 30, 31, 32, 33]);
      const trends = (await http().get('/health/cycles/trends').set(bearer(her.token)).expect(200)).body;
      expect(trends.method).toBe('THEIL_SEN_MANN_KENDALL_EXACT');
      expect(trends.trends[0]).toMatchObject({ series: 'CYCLE_LENGTH', status: 'GENERATED', direction: 'LENGTHENING', sampleSize: 8, slopeDaysPerCycle: 1, alpha: 0.05 });
      expect(trends.trends[0].pValue).toBeLessThan(0.05);
      const flat = await account();
      await cycles(flat.userId, [28, 28, 28, 28, 28, 28]);
      expect((await http().get('/health/cycles/trends').set(bearer(flat.token)).expect(200)).body.trends[0].direction).toBe('NO_CLEAR_TREND');
      const short = await account();
      await cycles(short.userId, [28, 29, 30]);
      expect((await http().get('/health/cycles/trends').set(bearer(short.token)).expect(200)).body.trends[0]).toMatchObject({ status: 'INSUFFICIENT_DATA', direction: null });
    });

    it('is owner-only: another account sees only its own history, and no token sees nothing', async () => {
      const her = await account();
      const other = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28]);
      expect((await http().get('/health/cycles/history').set(bearer(other.token)).expect(200)).body.cycles).toEqual([]);
      await http().get('/health/cycles/history').expect(401);
      await http().get('/health/cycles/summary').expect(401);
      await http().get('/health/cycles/trends').expect(401);
      await http().get('/health/cycles/patterns').expect(401);
      await http().post('/health/cycles/patterns/refresh').expect(401);
    });

    it('routes the literals before the record identifier route, which still works for real identifiers', async () => {
      const her = await account();
      const { ids } = await cycles(her.userId, [28, 29, 27]);
      expect((await http().get('/health/cycles/history').set(bearer(her.token)).expect(200)).body.analytics).toBeDefined();
      expect((await http().get(`/health/cycles/${ids[0]}`).set(bearer(her.token)).expect(200)).body.id).toBe(ids[0]);
      await http().get('/health/cycles/not-a-real-identifier').set(bearer(her.token)).expect(404);
    });

    it('still returns her records, with the computed parts absent and a reason, when the service cannot be reached', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30]);
      process.env.FEMME_INTELLIGENCE_URL = 'http://127.0.0.1:9';
      const history = (await http().get('/health/cycles/history').set(bearer(her.token)).expect(200)).body;
      expect(history.analytics).toMatchObject({ state: 'UNAVAILABLE', reasons: ['SERVICE_UNAVAILABLE'], engineVersion: null });
      expect(history.cycles).toHaveLength(5);
      expect(history.cycles.every((cycle: { computed: unknown }) => cycle.computed === null)).toBe(true);
      const summary = (await http().get('/health/cycles/summary').set(bearer(her.token)).expect(200)).body;
      expect(summary).toMatchObject({ analytics: { state: 'UNAVAILABLE' }, variability: [], dataQuality: null });
      expect((await http().get('/health/cycles/trends').set(bearer(her.token)).expect(200)).body.trends).toEqual([]);
    }, 60_000);

    it('refuses an answer that is not the answer to what was sent, and shows records without computed parts', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30]);
      const real = client.postJson.bind(client);
      vi.spyOn(client, 'postJson').mockImplementation(async (args) => {
        const answer = (await real(args)) as Record<string, unknown>;
        return { ...answer, request_sha256: 'a'.repeat(64) };
      });
      const history = (await http().get('/health/cycles/history').set(bearer(her.token)).expect(200)).body;
      expect(history.analytics).toMatchObject({ state: 'UNAVAILABLE', reasons: ['RESPONSE_REFUSED'] });
      expect(history.cycles.every((cycle: { computed: unknown }) => cycle.computed === null)).toBe(true);
    });

    it('sends only what the route needs: dates, identifiers and codes, never notes', async () => {
      const her = await account();
      const { ids } = await cycles(her.userId, [28, 29, 27]);
      const stored = await spotting(her.userId, ids[1], -5 - 84 + 28, 5);
      const spy = vi.spyOn(client, 'postJson');
      await http().get('/health/cycles/history').set(bearer(her.token)).expect(200);
      const body = (spy.mock.calls[0][0].body as Buffer).toString('utf8');
      expect(body).not.toContain('SENTINEL-NOTE');
      const sent = JSON.parse(body) as { observations: Array<Record<string, unknown>>; context: unknown; cycle_history: Array<Record<string, unknown>> };
      expect(Object.keys(sent).sort()).toEqual(['analysis_date', 'context', 'cycle_history', 'observations', 'schema_version']);
      expect(sent.observations).toHaveLength(1);
      expect(sent.observations[0]).toEqual({
        id: stored.id, cycle_record_id: ids[1], type: 'SPOTTING', observed_on: iso(day(-5 - 84 + 28 + 4)), value_code: 'PRESENT', source: stored.source, verification: stored.verification,
      });
      expect(Object.keys(sent.cycle_history[0]).sort()).toEqual(['id', 'period_end', 'period_start', 'source', 'verification']);
      expect(sent.context).toEqual({ ongoing_pregnancy: false, active_contraception: [] });
    });

    it('tells the service about an ongoing pregnancy and nothing else about it', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27]);
      await prisma.pregnancy.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, status: 'ONGOING', startedOn: day(-20), startedPrecision: 'DAY' } });
      const spy = vi.spyOn(client, 'postJson');
      await http().get('/health/cycles/summary').set(bearer(her.token)).expect(200);
      expect(JSON.parse((spy.mock.calls[0][0].body as Buffer).toString('utf8')).context).toEqual({ ongoing_pregnancy: true, active_contraception: [] });
    });

    it('sends the newest 500 records and says it left older ones out', async () => {
      const her = await account();
      await prisma.cycleRecord.createMany({
        data: Array.from({ length: 505 }, (_, index) => ({ ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, periodStart: day(-5 - (504 - index) * 30), periodEnd: day(-1 - (504 - index) * 30) })),
      });
      const spy = vi.spyOn(client, 'postJson');
      const history = (await http().get('/health/cycles/history').set(bearer(her.token)).expect(200)).body;
      expect(history.truncated).toBe(true);
      expect(history.cycles).toHaveLength(500);
      expect((JSON.parse((spy.mock.calls[0][0].body as Buffer).toString('utf8')) as { cycle_history: unknown[] }).cycle_history).toHaveLength(500);
      expect(history.cycles[499].periodStart).toBe(iso(day(-5)));
      expect((await http().get('/health/cycles/summary').set(bearer(her.token)).expect(200)).body.truncated).toBe(true);
    }, 60_000);
  });

  describe('recurring patterns as findings, under her CYCLE_INSIGHTS consent', () => {
    const slot = (findingType: string) => ({ findingType });

    it('is registered with one slot per pattern kind, and nothing is computed or sent without consent', async () => {
      const her = await account();
      await cycles(her.userId, [28, 28, 28, 28, 28, 28, 28, 28, 28, 35, 35, 35]);
      const spy = vi.spyOn(client, 'postJson');
      consent(false);
      for (const type of PATTERN_TYPES) expect(await compute.compute(her.userId, CYCLE_PATTERNS_ANALYSIS_KEY, slot(type))).toMatchObject({ status: 'NOT_AUTHORIZED' });
      expect(spy).not.toHaveBeenCalled();
      expect(await prisma.finding.count({ where: { userId: her.userId } })).toBe(0);
    });

    it('finds planted recurring long cycles and writes a finding with its evidence, pinned to no clinical rule', async () => {
      const her = await account();
      const { ids } = await cycles(her.userId, [28, 28, 28, 28, 28, 28, 28, 28, 28, 35, 35, 35]);
      consent(true);
      const outcomes = [];
      for (const type of PATTERN_TYPES) outcomes.push(await compute.compute(her.userId, CYCLE_PATTERNS_ANALYSIS_KEY, slot(type)));
      expect(outcomes.every((outcome) => outcome.status === 'WRITTEN')).toBe(true);
      const findings = await prisma.finding.findMany({ where: { userId: her.userId, analysisKey: CYCLE_PATTERNS_ANALYSIS_KEY }, orderBy: { findingType: 'asc' } });
      expect(findings.map((finding) => finding.findingType)).toEqual([...PATTERN_TYPES].sort());
      const long = findings.find((finding) => finding.findingType === 'recurring-long-cycles')!;
      expect(long).toMatchObject({ outcome: 'RESULT', status: 'CURRENT', contentClass: 'ANALYTICAL_OBSERVATION', consentPurpose: 'CYCLE_INSIGHTS' });
      expect(long.analysisVersion).toBe(1);
      expect(long.result).toMatchObject({ kind: 'RECURRING_LONG_CYCLES', present: true, occurrences: 3, evidenceRecordIds: expect.arrayContaining(ids.slice(-4)) });
      expect(JSON.stringify(long)).not.toContain('SENTINEL-NOTE');
      expect(await prisma.findingRulePin.count({ where: { findingId: long.id } })).toBe(0);
      expect(findings.find((finding) => finding.findingType === 'recurring-short-cycles')!.result).toMatchObject({ present: false });
    });

    it('withholds with a reason when there is too little history', async () => {
      const her = await account();
      await cycles(her.userId, [28, 28, 28]);
      consent(true);
      await compute.compute(her.userId, CYCLE_PATTERNS_ANALYSIS_KEY, slot('recurring-long-cycles'));
      expect(await prisma.finding.findFirstOrThrow({ where: { userId: her.userId, findingType: 'recurring-long-cycles' } })).toMatchObject({ outcome: 'INSUFFICIENT_DATA', insufficientReasons: ['NOT_ENOUGH_RECORDS'] });
    });

    it('carries the limitations the finding was stored with, including what the engine noticed', async () => {
      const her = await account();
      await cycles(her.userId, [28, 28, 28, 28, 56, 28, 28, 28, 28]);                       // one gap looks like an unlogged period
      consent(true);
      consentService(true);
      for (const type of PATTERN_TYPES) await compute.compute(her.userId, CYCLE_PATTERNS_ANALYSIS_KEY, slot(type));
      const stored = await prisma.finding.findFirstOrThrow({ where: { userId: her.userId, findingType: 'recurring-long-cycles', status: 'CURRENT' } });
      expect(stored.limitations).toEqual(['DESCRIBES_HER_OWN_RECORDED_HISTORY_ONLY', 'PROBABLE_UNLOGGED_PERIOD_SET_ASIDE']);
      const long = (await http().get('/health/cycles/patterns').set(bearer(her.token)).expect(200)).body.patterns.find((pattern: { kind: string }) => pattern.kind === 'RECURRING_LONG_CYCLES');
      expect(long.limitations).toEqual(stored.limitations);
    });

    it('shows a withheld pattern with its reason, and an assessed pattern is not asked for again while current', async () => {
      const thin = await account();
      await cycles(thin.userId, [28, 28, 28]);
      consent(true);
      consentService(true);
      for (const type of PATTERN_TYPES) await compute.compute(thin.userId, CYCLE_PATTERNS_ANALYSIS_KEY, slot(type));
      const patterns = (await http().get('/health/cycles/patterns').set(bearer(thin.token)).expect(200)).body.patterns;
      expect(patterns.find((pattern: { kind: string }) => pattern.kind === 'RECURRING_LONG_CYCLES')).toMatchObject({ state: 'WITHHELD', reasons: ['NOT_ENOUGH_RECORDS'], present: null });
      const refreshed = await http().post('/health/cycles/patterns/refresh').set(bearer(thin.token)).expect(202);
      expect(refreshed.body).toEqual({ requested: false, reason: 'ALREADY_CURRENT' });
    });

    it('finds spotting that recurs at a similar cycle day, outside her recorded period', async () => {
      const her = await account();
      const intervals = [28, 28, 28, 28, 28, 28, 28, 28];
      const { ids, firstStart } = await cycles(her.userId, intervals);
      let offset = firstStart;
      for (let index = 0; index < ids.length; index += 1) {
        if (index >= 1 && index <= 5) await spotting(her.userId, ids[index], offset, 13 + (index % 3));
        offset += intervals[index] ?? 0;
      }
      consent(true);
      await compute.compute(her.userId, CYCLE_PATTERNS_ANALYSIS_KEY, slot('recurring-spotting-timing'));
      const finding = await prisma.finding.findFirstOrThrow({ where: { userId: her.userId, findingType: 'recurring-spotting-timing' } });
      expect(finding.result).toMatchObject({ kind: 'RECURRING_SPOTTING_TIMING', present: true, cycleDayFrom: 13, cycleDayTo: 17 });
    });

    it('shows each pattern with its state through the API and never shows a stale one as current', async () => {
      const her = await account();
      await cycles(her.userId, [28, 28, 28, 28, 28, 28, 28, 28, 28, 35, 35, 35]);
      consent(true);
      consentService(true);
      for (const type of PATTERN_TYPES) await compute.compute(her.userId, CYCLE_PATTERNS_ANALYSIS_KEY, slot(type));
      const first = (await http().get('/health/cycles/patterns').set(bearer(her.token)).expect(200)).body;
      expect(first.consentGranted).toBe(true);
      const long = first.patterns.find((pattern: { kind: string }) => pattern.kind === 'RECURRING_LONG_CYCLES');
      const storedLong = await prisma.finding.findFirstOrThrow({ where: { userId: her.userId, findingType: 'recurring-long-cycles', status: 'CURRENT' } });
      expect(long.finding).toEqual({ id: storedLong.id, status: 'CURRENT', computedAt: storedLong.computedAt.toISOString(), staleSince: null });
      expect(long).toMatchObject({ state: 'AVAILABLE', present: true, occurrences: 3, finding: { status: 'CURRENT' }, limitations: expect.arrayContaining(['DESCRIBES_HER_OWN_RECORDED_HISTORY_ONLY']) });
      await prisma.cycleRecord.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, periodStart: day(0) } });
      const stale = (await http().get('/health/cycles/patterns').set(bearer(her.token)).expect(200)).body;
      const staleLong = stale.patterns.find((pattern: { kind: string }) => pattern.kind === 'RECURRING_LONG_CYCLES');
      expect(staleLong).toMatchObject({ state: 'RECALCULATING', present: null, finding: { status: 'STALE', staleSince: expect.any(String) } });
    });

    it('says CONSENT_REQUIRED or WAITING, and refuses a refresh without consent', async () => {
      const her = await account();
      await cycles(her.userId, [28, 28, 28, 28, 28, 28]);
      consentService(false);
      const without = (await http().get('/health/cycles/patterns').set(bearer(her.token)).expect(200)).body;
      expect(without.patterns.every((pattern: { state: string }) => pattern.state === 'CONSENT_REQUIRED')).toBe(true);
      await http().post('/health/cycles/patterns/refresh').set(bearer(her.token)).expect(403);
      vi.restoreAllMocks();
      consent(true);
      consentService(true);
      const waiting = (await http().get('/health/cycles/patterns').set(bearer(her.token)).expect(200)).body;
      expect(waiting.patterns.every((pattern: { state: string }) => pattern.state === 'WAITING')).toBe(true);
      const requested = await http().post('/health/cycles/patterns/refresh').set(bearer(her.token)).expect(202);
      expect(requested.body).toMatchObject({ requested: true });
      expect((await http().post('/health/cycles/patterns/refresh').set(bearer(her.token)).expect(202)).body).toMatchObject({ requested: true, alreadyQueued: true });
    });

    it('computes a first time from the queued request, once, and then has nothing to do', async () => {
      const her = await account();
      await cycles(her.userId, [28, 28, 28, 28, 28, 28, 28, 28, 28, 35, 35, 35]);
      consent(true);
      const service = app.get(AnalysisRequestService);
      const first = await service.run(her.userId, CYCLE_PATTERNS_ANALYSIS_KEY);
      expect(first).toMatchObject({ status: 'COMPUTED' });
      expect(await service.run(her.userId, CYCLE_PATTERNS_ANALYSIS_KEY)).toEqual({ status: 'NOT_NEEDED' });
      expect(await prisma.finding.count({ where: { userId: her.userId, status: 'CURRENT' } })).toBe(3);
    });
  });

  describe('the database asks for a first computation only for a woman who consented', () => {
    it('writes no request before consent, one when consent is granted, and none after it is withdrawn', async () => {
      const her = await account();
      await cycles(her.userId, [28, 28, 28]);
      expect((await events(her.userId)).filter((event) => event.dedupeKey.includes('cycle-patterns'))).toHaveLength(0);
      await grantRow(her.userId, 'GRANTED');
      const afterGrant = (await events(her.userId)).filter((event) => event.dedupeKey.includes('cycle-patterns'));
      expect(afterGrant).toHaveLength(1);
      expect(afterGrant[0].payload).toMatchObject({ userId: her.userId, analysisKey: 'cycle-patterns' });
      await prisma.outboxEvent.update({ where: { id: afterGrant[0].id }, data: { status: 'DEAD' } });
      await grantRow(her.userId, 'WITHDRAWN');
      const marker = new Date(Date.now() - 1000);
      await prisma.cycleRecord.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, periodStart: day(0) } });
      const created = (await events(her.userId)).filter((event) => event.dedupeKey.includes('cycle-patterns') && event.createdAt > marker && event.id !== afterGrant[0].id);
      expect(created).toHaveLength(0);
    });

    it('does not request for another account when one woman consents', async () => {
      const her = await account();
      const other = await account();
      await grantRow(her.userId, 'GRANTED');
      await cycles(other.userId, [28, 28, 28]);
      expect((await events(other.userId)).filter((event) => event.dedupeKey.includes('cycle-patterns'))).toHaveLength(0);
    });
  });
});
