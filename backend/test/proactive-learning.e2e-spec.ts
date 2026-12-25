import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { AnalysisRequestService } from '../src/modules/findings/analysis-request.service.js';
import { ExperienceContextService } from '../src/modules/experience/experience-context.service.js';
import { ProactiveEngine } from '../src/modules/proactive/engine.js';
import { ProactiveInsightsService } from '../src/modules/proactive/insights.service.js';
import { ProactiveLearningService } from '../src/modules/proactive/learning.service.js';
import { POLICY } from '../src/modules/proactive/policy/config.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';

/**
 * M14.4 stage G against the frozen plan (D21, D28, D35, D36): the engine learns when she reads within the stability rule, asks for approved
 * analyses within its limits, and staff see only aggregates. Real accounts and database; consent decisions are stood in for. Synthetic data only.
 */
describe('Proactive engine: learning, analysis readiness and what staff see (e2e, M14.4 stage G)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let learning: ProactiveLearningService;
  let engine: ProactiveEngine;
  let insights: ProactiveInsightsService;
  let experience: ExperienceContextService;
  const staff = new Map<string, TestStaff>();
  const decisions = new Map<string, boolean>();
  const refused = new Set<string>();
  const http = () => request(app.getHttpServer());
  const db = () => prisma as any;
  const DAY = 86_400_000;
  const hours = (at: Record<number, number>) => Array.from({ length: 24 }, (_, h) => at[h] ?? 0);

  interface Her { userId: string; auth: { Authorization: string } }
  const woman = async (opts: { auto?: boolean; consent?: boolean } = {}): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    decisions.set(`${created.userId}|PERSONALISATION`, opts.consent !== false);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    if (opts.auto) await http().put('/personalisation/preferences/adaptation.mode').set(auth).send({ value: 'AUTO' }).expect(200);
    return { userId: created.userId, auth };
  };
  /** Counts that say she opens things in the evening, begun `daysAgo` days ago. */
  const readsInTheEvening = (her: Her, daysAgo = 20, at: Record<number, number> = { 19: 6, 20: 4 }) => db().proactiveKindStat.create({ data: { userId: her.userId, kind: 'NOTICE_CHANGE', shown: 10, opened: 10, openHours: hours(at), createdAt: new Date(Date.now() - daysAgo * DAY) } });
  const windowOf = async (her: Her) => (await experience.read(her.userId)).chosen['proactive.window'];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    learning = app.get(ProactiveLearningService);
    engine = app.get(ProactiveEngine);
    insights = app.get(ProactiveInsightsService);
    experience = app.get(ExperienceContextService);
    staff.set('security', await createStaff(app, prisma, [StaffRole.SECURITY], 'm144g-security'));
    staff.set('support', await createStaff(app, prisma, [StaffRole.SUPPORT], 'm144g-support'));
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: !refused.has(`${userId}|${purposeKey}`) && (purposeKey !== 'PERSONALISATION' || decisions.get(`${userId}|PERSONALISATION`) === true) }) as never);
  }, 180_000);
  afterAll(async () => {
    vi.restoreAllMocks();
    await removeTestStaff(prisma);
    await app?.close();
  });

  describe('learning when she reads (D28)', () => {
    it('moves her window to the evening, as an automatic change she can see, understand and undo', async () => {
      const her = await woman({ auto: true });
      await readsInTheEvening(her);
      expect(await learning.learnFor(her.userId)).toEqual({ applied: 'EVENING', reason: 'APPLIED' });
      expect(await windowOf(her)).toBe('EVENING');
      const change = await db().preferenceChange.findFirst({ where: { userId: her.userId, key: 'proactive.window' } });
      expect(change).toMatchObject({ kind: 'AUTO_APPLIED', actor: 'ENGINE', reason: 'PROACTIVE_OPEN_HOURS_V1' });
      const log = (await http().get('/personalisation/changelog').set(her.auth).expect(200)).body;
      expect(JSON.stringify(log)).toContain('proactive.window');
      await http().post('/personalisation/preferences/proactive.window/revert').set(her.auth).expect(200);
      expect(await windowOf(her)).toBeUndefined();
      expect(await db().preferenceChange.count({ where: { userId: her.userId, key: 'proactive.window', kind: 'REVERTED' } })).toBe(1);
    });

    it('does nothing for a woman who did not choose automatic adaptation, who did not consent or who paused', async () => {
      const suggestOnly = await woman();
      await readsInTheEvening(suggestOnly);
      expect(await learning.learnFor(suggestOnly.userId)).toEqual({ applied: null, reason: 'NOT_AUTO' });
      const noConsent = await woman({ auto: true });
      decisions.set(`${noConsent.userId}|PERSONALISATION`, false);
      await readsInTheEvening(noConsent);
      expect((await learning.learnFor(noConsent.userId)).applied).toBeNull();
      const paused = await woman({ auto: true });
      await readsInTheEvening(paused);
      await http().post('/personalisation/collection/pause').set(paused.auth).expect(200);
      expect((await learning.learnFor(paused.userId)).applied).toBeNull();
      for (const her of [suggestOnly, noConsent, paused]) expect(await windowOf(her)).toBeUndefined();
    });

    it('never replaces a window she chose herself', async () => {
      const her = await woman({ auto: true });
      await http().put('/personalisation/preferences/proactive.window').set(her.auth).send({ value: 'AFTERNOON' }).expect(200);
      await readsInTheEvening(her);
      expect(await learning.learnFor(her.userId)).toEqual({ applied: null, reason: 'EXPLICIT_CHOICE' });
      expect(await windowOf(her)).toBe('AFTERNOON');
    });

    it('waits for enough days and opens, and then for the period and the quiet days', async () => {
      const early = await woman({ auto: true });
      await readsInTheEvening(early, 13);
      expect(await learning.learnFor(early.userId)).toEqual({ applied: null, reason: 'TOO_LITTLE_EVIDENCE' });
      const few = await woman({ auto: true });
      await readsInTheEvening(few, 20, { 19: 7 });
      expect((await learning.learnFor(few.userId)).reason).toBe('TOO_LITTLE_EVIDENCE');

      const her = await woman({ auto: true });
      await readsInTheEvening(her);
      expect((await learning.learnFor(her.userId)).applied).toBe('EVENING');
      // she undoes it: the engine leaves it alone for 30 days
      await http().post('/personalisation/preferences/proactive.window/revert').set(her.auth).expect(200);
      expect(await learning.learnFor(her.userId)).toEqual({ applied: null, reason: 'QUIET_PERIOD' });
      // and one change in 14 days across every automatic change, including M14.2's
      const other = await woman({ auto: true });
      await db().preferenceChange.create({ data: { userId: other.userId, key: 'input.preferred', kind: 'AUTO_APPLIED', actor: 'ENGINE', reason: 'USE_COUNTS_V1', before: null, after: { value: 'VOICE' } } });
      await readsInTheEvening(other);
      expect(await learning.learnFor(other.userId)).toEqual({ applied: null, reason: 'PERIOD_LIMIT' });
    });

    it('treats "not helpful" about the key as a no, from the day she said it', async () => {
      const her = await woman({ auto: true });
      await readsInTheEvening(her);
      await db().adaptationFeedback.create({ data: { userId: her.userId, changeId: `syn-${her.userId}`, key: 'proactive.window', verdict: 'NOT_HELPFUL' } });
      expect(await learning.learnFor(her.userId)).toEqual({ applied: null, reason: 'QUIET_PERIOD' });
      expect(await windowOf(her)).toBeUndefined();
      // and an answer of "helpful" is no reason to wait
      const glad = await woman({ auto: true });
      await readsInTheEvening(glad);
      await db().adaptationFeedback.create({ data: { userId: glad.userId, changeId: `syn-${glad.userId}`, key: 'proactive.window', verdict: 'HELPFUL' } });
      expect((await learning.learnFor(glad.userId)).applied).toBe('EVENING');
    });
  });

  describe('asking for an approved analysis (D21)', () => {
    const optIn = async (her: Her, kinds = ['ANALYSIS_READY']) => {
      await http().put('/personalisation/preferences/proactive.master').set(her.auth).send({ value: 'ON' }).expect(200);
      await http().put('/personalisation/preferences/proactive.kinds').set(her.auth).send({ value: kinds }).expect(200);
    };
    const asked = (her: Her) => db().proactiveDecision.findMany({ where: { userId: her.userId, reasons: { has: 'ANALYSIS_REQUESTED' } } });
    /** The budget is for everyone and the test database is shared all day, so the tests that expect a request give the pass an ample one. */
    const ample = { cfg: { ...POLICY, analysis: { ...POLICY.analysis, dailyBudget: 1_000_000 } } };
    const stub = () => vi.spyOn(app.get(AnalysisRequestService), 'run').mockResolvedValue({ status: 'NOT_NEEDED' });

    it('asks the request service for approved analyses that have no finding yet, at most two a pass', async () => {
      const her = await woman();
      await optIn(her);
      const run = stub();
      await engine.runForWoman(her.userId, new Date(), ample);
      expect(run.mock.calls.length).toBeGreaterThan(0);
      expect(run.mock.calls.length).toBeLessThanOrEqual(POLICY.analysis.perRun);
      expect(run.mock.calls.every(([userId]) => userId === her.userId)).toBe(true);
      expect(await asked(her)).toHaveLength(run.mock.calls.length);
      run.mockRestore();
    });

    it('asks about the same analysis only once a week for her', async () => {
      const her = await woman();
      await optIn(her);
      const run = stub();
      await engine.runForWoman(her.userId, new Date(), ample);
      const first = run.mock.calls.length;
      await engine.runForWoman(her.userId, new Date(), ample);
      const second = run.mock.calls.length - first;
      // the second pass asks about analyses not asked about yet (if any), never the same ones
      const keys = run.mock.calls.map((c) => c[1]);
      expect(new Set(keys).size).toBe(keys.length);
      expect(second).toBeLessThanOrEqual(POLICY.analysis.perRun);
      run.mockRestore();
    });

    it('asks for nothing without the kind, without the master switch, without consent for findings, or when she asked to look now', async () => {
      const run = stub();
      const off = await woman();
      await engine.runForWoman(off.userId, new Date(), ample);
      const otherKind = await woman();
      await optIn(otherKind, ['INCOMPLETE_RECORD']);
      await engine.runForWoman(otherKind.userId, new Date(), ample);
      const noConsent = await woman();
      await optIn(noConsent);
      refused.add(`${noConsent.userId}|CROSS_CONDITION_INTELLIGENCE`);
      await engine.runForWoman(noConsent.userId, new Date(), ample);
      const looking = await woman();
      await engine.runForWoman(looking.userId, new Date(), { lookNow: true, ...ample });
      expect(run).not.toHaveBeenCalled();
      // and with the consent the same woman is asked about
      refused.delete(`${noConsent.userId}|CROSS_CONDITION_INTELLIGENCE`);
      await engine.runForWoman(noConsent.userId, new Date(), ample);
      expect(run).toHaveBeenCalled();
      run.mockRestore();
    });

    it('stops at the daily budget for everyone', async () => {
      const her = await woman();
      await optIn(her);
      const run = stub();
      const used = await db().proactiveDecision.count({ where: { day: new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`), reasons: { has: 'ANALYSIS_REQUESTED' } } });
      await engine.runForWoman(her.userId, new Date(), { cfg: { ...POLICY, analysis: { ...POLICY.analysis, dailyBudget: used } } });
      expect(run).not.toHaveBeenCalled();
      run.mockRestore();
    });

    it('does not stop the pass when the request fails, and what it asked is not shown to her as a reason', async () => {
      const her = await woman();
      await optIn(her);
      const run = vi.spyOn(app.get(AnalysisRequestService), 'run').mockRejectedValue(new Error('intelligence service unavailable'));
      await expect(engine.runForWoman(her.userId, new Date(), ample)).resolves.toBeDefined();
      run.mockRestore();
      const why = (await http().get('/proactive/why').set(her.auth).expect(200)).body;
      expect(JSON.stringify(why)).not.toContain('ANALYSIS_REQUESTED');
      expect(JSON.stringify(why)).not.toContain('ANALYSIS_');
    });
  });

  describe('what staff see (D35, D36; the reminder-usefulness slot of M14.3)', () => {
    const security = () => staffBearer(staff.get('security')!.token);
    const kindStat = (userId: string, kind: string, over: Record<string, unknown> = {}) => db().proactiveKindStat.upsert({ where: { userId_kind: { userId, kind } }, create: { userId, kind, shown: 10, opened: 4, acted: 2, dismissed: 3, ...over }, update: { shown: 10, opened: 4, acted: 2, dismissed: 3, ...over } });

    it('needs a staff role with the intelligence permission', async () => {
      for (const path of ['/staff/proactive/usefulness', '/staff/proactive/decisions']) {
        await http().get(path).expect(401);
        await http().get(path).set(staffBearer(staff.get('support')!.token)).expect(403);
        await http().get(path).set(security()).expect(200);
      }
    });

    it('withholds a figure for fewer than five women, shows it from five, and never names one', async () => {
      const group = await Promise.all(Array.from({ length: 4 }, () => woman()));
      for (const her of group) await kindStat(her.userId, 'REVIEW_PATTERN');
      const scopeOf = async () => (await http().get('/staff/proactive/usefulness').set(security()).expect(200)).body.scopes.find((s: any) => s.scope === 'PROACTIVE:REVIEW_PATTERN');
      const small = await scopeOf();
      expect(small.metrics.PROACTIVE_OPENED_PCT.value === null || small.metrics.PROACTIVE_OPENED_PCT.women >= 5).toBe(true);
      const fifth = await woman();
      for (const her of [...group, fifth]) await kindStat(her.userId, 'REVIEW_PATTERN');
      const after = await scopeOf();
      expect(after.metrics.PROACTIVE_OPENED_PCT.women).toBeGreaterThanOrEqual(5);
      expect(after.metrics.PROACTIVE_OPENED_PCT.value).not.toBeNull();
      expect(after.metrics.PROACTIVE_OPENED_PCT.value).toBeGreaterThanOrEqual(0);
      const text = JSON.stringify((await http().get('/staff/proactive/usefulness').set(security()).expect(200)).body);
      for (const her of [...group, fifth]) expect(text).not.toContain(her.userId);
    });

    it('counts only women with the personalisation consent, and drops one the moment she withdraws it', async () => {
      const group = await Promise.all(Array.from({ length: 5 }, () => woman()));
      for (const her of group) await kindStat(her.userId, 'NOTICE_CHANGE');
      const women = async () => (await http().get('/staff/proactive/usefulness').set(security()).expect(200)).body.scopes.find((s: any) => s.scope === 'PROACTIVE:NOTICE_CHANGE').metrics.PROACTIVE_OPENED_PCT.women as number;
      const before = await women();
      decisions.set(`${group[0]!.userId}|PERSONALISATION`, false);
      expect(await women()).toBe(before - 1);
    });

    it('reports the decision log as counts by version, kind, outcome and reason, withholding a cell under five women', async () => {
      const her = await woman();
      await db().proactiveDecision.create({ data: { userId: her.userId, day: new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`), kind: 'DOCUMENT_REVIEW_PENDING', outcome: 'HELD', reasons: ['CAP_WEEK'], policyVersion: 'proactive-policy/1' } });
      const body = (await http().get('/staff/proactive/decisions?days=30').set(security()).expect(200)).body;
      expect(body.periodDays).toBe(30);
      const mine = body.rows.find((r: any) => r.kind === 'DOCUMENT_REVIEW_PENDING' && r.reason === 'CAP_WEEK');
      expect(mine === undefined || mine.withheld === true || mine.women >= 5).toBe(true);
      for (const row of body.rows) { expect(row.withheld ? row.times === null && row.women === null : row.women >= 5).toBe(true); }
      expect(JSON.stringify(body)).not.toContain(her.userId);
      expect((await http().get('/staff/proactive/decisions?days=9999').set(security()).expect(200)).body.periodDays).toBe(90);
    });

    it('keeps a daily history in the personalisation trend table, with no value under five women', async () => {
      const group = await Promise.all(Array.from({ length: 5 }, () => woman()));
      for (const her of group) await kindStat(her.userId, 'FOLLOW_UP_EPISODE');
      const { rows } = await insights.snapshot();
      expect(rows).toBeGreaterThan(0);
      const trend = (await http().get('/staff/personalisation/evaluation/trend?metric=PROACTIVE_OPENED_PCT&scope=PROACTIVE:ALL').set(security()).expect(200)).body;
      expect(trend.length).toBeGreaterThan(0);
      for (const point of trend) expect(point.value === null || point.women >= 5).toBe(true);
      expect(await db().personalisationMetricDay.count({ where: { scope: { startsWith: 'PROACTIVE:' }, value: { not: null }, women: { lt: 5 } } })).toBe(0);
      const evaluation = (await http().get('/staff/personalisation/evaluation').set(security()).expect(200)).body;
      expect(evaluation.reminderUsefulness).toMatchObject({ status: 'AVAILABLE', at: 'GET /staff/proactive/usefulness' });
    });
  });
});
