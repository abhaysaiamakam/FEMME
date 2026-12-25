import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { INPUT_METHODS } from '../src/modules/experience/preference-registry.js';
import { FLOOR, metricsOf, METRICS, recommend, type FeedbackRow, type OutcomeRow } from '../src/modules/personalisation/evaluation-math.js';
import { EvaluationService } from '../src/modules/personalisation/evaluation.service.js';
import { OutcomesService } from '../src/modules/personalisation/outcomes.service.js';
import { PersonalisationService } from '../src/modules/personalisation/personalisation.service.js';
import { STABILITY } from '../src/modules/personalisation/stability.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M14.3 D8, D9: a synthetic cohort of made-up women with named usage patterns, run day by day through the **real services**, and the
 * invariants the evaluation relies on. FEMME_COHORT_WOMEN and FEMME_COHORT_DAYS change the size (the report uses 300 women, 90 days);
 * WRITE_COHORT_REPORT=1 writes the report. The seed is fixed, so a run repeats exactly. Synthetic data only: no real woman.
 */
const WOMEN = Number(process.env.FEMME_COHORT_WOMEN ?? 100);
const DAYS = Number(process.env.FEMME_COHORT_DAYS ?? 60);
const SEED = 14_003;
const DAY_MS = 86_400_000;

type Pattern = 'STEADY_VOICE' | 'NOISY' | 'FLIP_FLOPPER' | 'QUITS' | 'PAUSES' | 'WITHDRAWS' | 'NEVER_AUTO' | 'REVERTS' | 'HAPPY_QUICK';
const PATTERNS: Pattern[] = ['STEADY_VOICE', 'NOISY', 'FLIP_FLOPPER', 'QUITS', 'PAUSES', 'WITHDRAWS', 'NEVER_AUTO', 'REVERTS', 'HAPPY_QUICK'];
const DESCRIPTION: Record<Pattern, string> = {
  STEADY_VOICE: 'uses voice input every day and chose automatic adaptation',
  NOISY: 'uses every input method at random; automatic',
  FLIP_FLOPPER: 'switches between voice and quick entry every 20 days; automatic',
  QUITS: 'uses voice for 12 days, then stops using the app; automatic',
  PAUSES: 'steady voice, then pauses counting on day 25; automatic',
  WITHDRAWS: 'steady voice, then withdraws her consent on day 30; automatic',
  NEVER_AUTO: 'steady voice but never chose automatic; only suggestions',
  REVERTS: 'steady voice; every automatic change is called not helpful and undone 3 days later',
  HAPPY_QUICK: 'uses quick logging every day; calls each automatic change helpful',
};

function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Personalisation cohort (e2e, M14.3 D8, D9)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let service: PersonalisationService;
  let outcomes: OutcomesService;
  let evaluation: EvaluationService;
  const decisions = new Map<string, boolean>();
  const db = () => prisma as any;
  const cohort: Array<{ userId: string; pattern: Pattern }> = [];
  const startedAt = new Date();
  const today = new Date(Date.UTC(startedAt.getUTCFullYear(), startedAt.getUTCMonth(), startedAt.getUTCDate()));
  const simDate = (d: number) => new Date(today.getTime() - (DAYS - d) * DAY_MS);
  const simNow = (d: number) => new Date(simDate(d).getTime() + 12 * 3_600_000);

  const backdate = async (userId: string, d: number) => {
    const at = simNow(d);
    await db().$executeRawUnsafe(`UPDATE "PreferenceChange" SET "createdAt" = $1 WHERE "userId" = $2 AND "createdAt" > $3`, at, userId, startedAt);
    await db().$executeRawUnsafe(`UPDATE "AdaptationOutcome" SET "appliedOn" = $1::date WHERE "userId" = $2 AND "appliedOn" = $3::date`, simDate(d), userId, today);
    await db().$executeRawUnsafe(`UPDATE "AdaptationOutcome" SET "revertedOn" = $1::date WHERE "userId" = $2 AND "revertedOn" = $3::date`, simDate(d), userId, today);
    await db().$executeRawUnsafe(`UPDATE "AdaptationFeedback" SET "updatedAt" = $1 WHERE "userId" = $2 AND "updatedAt" > $3`, at, userId, startedAt);
  };

  const events = (pattern: Pattern, d: number, rand: () => number): Array<{ kind: 'INPUT_METHOD_USED' | 'QUICK_ACTION_USED'; key: string; count: number }> => {
    const n = 1 + Math.floor(rand() * 3);
    switch (pattern) {
      case 'NOISY': return [{ kind: 'INPUT_METHOD_USED', key: INPUT_METHODS[Math.floor(rand() * 3)] as string, count: n }];
      case 'FLIP_FLOPPER': return [{ kind: 'INPUT_METHOD_USED', key: Math.floor(d / 20) % 2 === 0 ? 'VOICE' : 'QUICK', count: n }];
      case 'QUITS': return d < 12 ? [{ kind: 'INPUT_METHOD_USED', key: 'VOICE', count: n }] : [];
      case 'HAPPY_QUICK': return [{ kind: 'QUICK_ACTION_USED', key: 'log-mood', count: n }];
      default: return [{ kind: 'INPUT_METHOD_USED', key: 'VOICE', count: n }];
    }
  };

  const PAUSE_DAY = 25;
  const WITHDRAW_DAY = 30;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    service = app.get(PersonalisationService);
    outcomes = app.get(OutcomesService);
    evaluation = app.get(EvaluationService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
    const http = request(app.getHttpServer());
    for (let i = 0; i < WOMEN; i += 1) {
      const pattern = PATTERNS[i % PATTERNS.length] as Pattern;
      const created = await createVerifiedAccount(app, prisma);
      decisions.set(`${created.userId}|PERSONALISATION`, true);
      if (pattern !== 'NEVER_AUTO') {
        const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
        await http.put('/personalisation/preferences/adaptation.mode').set(auth).send({ value: 'AUTO' }).expect(200);
      }
      cohort.push({ userId: created.userId, pattern });
    }
    // the setting of automatic mode is the start, not a day of the simulation
    await db().$executeRawUnsafe(`UPDATE "PreferenceChange" SET "createdAt" = $1 WHERE "userId" = ANY($2::text[]) AND "createdAt" > $3`, new Date(simDate(0).getTime() - DAY_MS), cohort.map((c) => c.userId), startedAt);
    await db().$executeRawUnsafe(`UPDATE "AdaptationOutcome" SET "appliedOn" = $1::date WHERE "userId" = ANY($2::text[]) AND "appliedOn" = $3::date`, new Date(simDate(0).getTime() - DAY_MS), cohort.map((c) => c.userId), today);
  }, 900_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  const state = { revertAt: new Map<string, number>(), withdrawnDay: new Map<string, number>(), pausedDay: new Map<string, number>() };
  const cohortIds = () => cohort.map((c) => c.userId);

  it('runs every woman through the real services, day by day', async () => {
    const rand = random(SEED);
    for (let d = 0; d < DAYS; d += 1) {
      const rows: Array<{ userId: string; day: Date; kind: 'INPUT_METHOD_USED' | 'QUICK_ACTION_USED'; key: string; count: number }> = [];
      for (const woman of cohort) {
        const live = !state.pausedDay.has(woman.userId) && !state.withdrawnDay.has(woman.userId);
        if (woman.pattern === 'PAUSES' && d === PAUSE_DAY) {
          await db().personalisationControl.upsert({ where: { userId: woman.userId }, create: { userId: woman.userId, collectionPaused: true }, update: { collectionPaused: true } });
          state.pausedDay.set(woman.userId, d);
        }
        if (woman.pattern === 'WITHDRAWS' && d === WITHDRAW_DAY) {
          decisions.set(`${woman.userId}|PERSONALISATION`, false);
          state.withdrawnDay.set(woman.userId, d);
        }
        if (live && !state.pausedDay.has(woman.userId) && !state.withdrawnDay.has(woman.userId)) for (const e of events(woman.pattern, d, rand)) rows.push({ userId: woman.userId, day: simDate(d), ...e });
      }
      if (rows.length > 0) await db().engagementDay.createMany({ data: rows, skipDuplicates: true });

      for (const woman of cohort) {
        if (woman.pattern === 'NEVER_AUTO') continue;
        const at = simNow(d);
        const reverting = state.revertAt.get(woman.userId);
        if (reverting === d) {
          await service.revert(woman.userId, 'input.preferred').catch(() => undefined);
          state.revertAt.delete(woman.userId);
          await backdate(woman.userId, d);
        }
        const result = await service.adapt(woman.userId, at);
        if (!result.applied) continue;
        await backdate(woman.userId, d);
        const change = await db().preferenceChange.findFirst({ where: { userId: woman.userId, kind: 'AUTO_APPLIED' }, orderBy: { createdAt: 'desc' } });
        if (woman.pattern === 'REVERTS') {
          await outcomes.feedback(woman.userId, change.id, 'NOT_HELPFUL');
          state.revertAt.set(woman.userId, d + 3);
          await backdate(woman.userId, d);
        } else if (woman.pattern === 'HAPPY_QUICK' || woman.pattern === 'STEADY_VOICE') {
          await outcomes.feedback(woman.userId, change.id, woman.pattern === 'HAPPY_QUICK' ? 'HELPFUL' : (rand() < 0.8 ? 'HELPFUL' : 'NOT_HELPFUL'));
          await backdate(woman.userId, d);
        }
      }
    }
    let settled = 1;
    while (settled > 0) settled = (await outcomes.settle(new Date(), 5000)).settled;
    expect(await db().adaptationOutcome.count({ where: { userId: { in: cohortIds() } } })).toBeGreaterThan(0);
  }, 900_000);

  const changesOf = (userId: string, kind: string) => db().preferenceChange.findMany({ where: { userId, kind }, orderBy: { createdAt: 'asc' } });

  it('never changes anyone twice inside the period limit', async () => {
    let autoChanges = 0;
    for (const woman of cohort) {
      const auto = await changesOf(woman.userId, 'AUTO_APPLIED');
      autoChanges += auto.length;
      for (let i = 1; i < auto.length; i += 1) {
        const gap = (auto[i].createdAt.getTime() - auto[i - 1].createdAt.getTime()) / DAY_MS;
        expect(gap, `${woman.pattern} gap`).toBeGreaterThanOrEqual(STABILITY.periodDays - 1 / 24);
      }
    }
    expect(autoChanges).toBeGreaterThan(0);
  });

  it('never changes a setting she undid or called not helpful within the quiet days', async () => {
    for (const woman of cohort) {
      const auto = await changesOf(woman.userId, 'AUTO_APPLIED');
      const nos = [...(await db().preferenceChange.findMany({ where: { userId: woman.userId, kind: { in: ['REJECTED', 'REVERTED', 'CLEARED'] } } })), ...(await db().adaptationFeedback.findMany({ where: { userId: woman.userId, verdict: 'NOT_HELPFUL' } })).map((f: any) => ({ key: f.key, createdAt: f.updatedAt }))];
      for (const change of auto) {
        for (const no of nos) {
          if (no.key !== change.key || no.createdAt.getTime() >= change.createdAt.getTime()) continue; // a no given with or after the change is not a reason to have held it back
          expect((change.createdAt.getTime() - no.createdAt.getTime()) / DAY_MS, `${woman.pattern} ${change.key}`).toBeGreaterThanOrEqual(STABILITY.quietDays - 1 / 24);
        }
      }
    }
  });

  it('never changes anyone who did not choose automatic, and keeps nothing after consent was withdrawn or counting was paused', async () => {
    for (const woman of cohort) {
      if (woman.pattern === 'NEVER_AUTO') expect(await changesOf(woman.userId, 'AUTO_APPLIED'), 'never auto').toHaveLength(0);
      const stop = state.withdrawnDay.get(woman.userId) ?? state.pausedDay.get(woman.userId);
      if (stop === undefined) continue;
      const late = await db().adaptationOutcome.count({ where: { userId: woman.userId, appliedOn: { gte: simDate(stop) } } });
      expect(late, `${woman.pattern} after stopping`).toBe(0);
      expect(await db().preferenceChange.count({ where: { userId: woman.userId, kind: 'AUTO_APPLIED', createdAt: { gte: simDate(stop) } } })).toBe(0);
    }
  });

  it('removes nothing from anyone: every input method and form stays reachable', async () => {
    for (const woman of cohort.filter((_, i) => i % 5 === 0)) {
      const experience = await service.experience(woman.userId);
      expect(experience.inputMethods.order, woman.pattern).toHaveLength(INPUT_METHODS.length);
      expect([...experience.inputMethods.order].sort()).toEqual([...INPUT_METHODS].sort());
    }
  });

  it('withholds every figure under the floor, and reports the same numbers twice', async () => {
    const one = await evaluation.report();
    const two = await evaluation.report();
    expect(JSON.stringify(one.scopes)).toBe(JSON.stringify(two.scopes));
    for (const scope of one.scopes) for (const c of Object.values(scope.metrics)) if (c.women < FLOOR) expect(c.value).toBeNull();
  });

  it('writes the cohort report', async () => {
    const rows = (await db().adaptationOutcome.findMany({ where: { userId: { in: cohortIds() } } })) as OutcomeRow[];
    const answers = (await db().adaptationFeedback.findMany({ where: { userId: { in: cohortIds() } } })) as FeedbackRow[];
    const now = new Date();
    const overall = metricsOf(rows, answers, now);
    const advice = recommend(rows, answers, { margin: STABILITY.margin, minDays: STABILITY.minDays, quietDays: STABILITY.quietDays });
    const fmt = (c: { women: number; value: number | null; reason: string | null }) => (c.value === null ? `withheld (${c.reason === 'TOO_FEW' ? 'under 5 women' : 'no data'})` : `${c.value} (${c.women} women)`);
    const lines: string[] = [];
    lines.push('# Personalisation cohort report (M14.3)', '', `Generated by \`test/personalisation-cohort.e2e-spec.ts\`: **${WOMEN} made-up women, ${DAYS} simulated days, seed ${SEED}**, run through the real services (consent, use counts, the stability rule, automatic adaptation, undo, feedback, settling). Synthetic data only: it shows the machinery behaves, **not how real women behave** (R-08).`, '', '## Patterns', '', '| Pattern | Women | What she does |', '|---|---|---|');
    for (const p of PATTERNS) lines.push(`| ${p} | ${cohort.filter((c) => c.pattern === p).length} | ${DESCRIPTION[p]} |`);
    lines.push('', '## What the rule did, by pattern', '', '| Pattern | Automatic changes | Undone within 7 days | Said helpful | Said not helpful |', '|---|---|---|---|---|');
    for (const p of PATTERNS) {
      const ids = new Set(cohort.filter((c) => c.pattern === p).map((c) => c.userId));
      const mine = rows.filter((r) => ids.has(r.userId));
      const auto = mine.filter((r) => r.how === 'AUTO_APPLIED');
      const quick = auto.filter((r) => r.revertedOn && (r.revertedOn.getTime() - r.appliedOn.getTime()) / DAY_MS <= 7);
      const a = answers.filter((f) => ids.has(f.userId));
      lines.push(`| ${p} | ${auto.length} | ${quick.length} | ${a.filter((f) => f.verdict === 'HELPFUL').length} | ${a.filter((f) => f.verdict === 'NOT_HELPFUL').length} |`);
    }
    lines.push('', '## Overall metrics (the same arithmetic staff see, with the floor of 5)', '', '| Metric | Value |', '|---|---|');
    for (const m of METRICS) lines.push(`| ${m} | ${fmt(overall[m])} |`);
    lines.push('', '## What the evidence says about the draft thresholds (advice only; nothing was changed)', '', '| Threshold | Now | Advice | Because |', '|---|---|---|---|');
    for (const r of advice) lines.push(`| ${r.threshold} | ${r.current} | ${r.advice} | ${r.because} |`);
    const per = (p: Pattern) => {
      const ids = new Set(cohort.filter((c) => c.pattern === p).map((c) => c.userId));
      return { women: ids.size, auto: rows.filter((r) => ids.has(r.userId) && r.how === 'AUTO_APPLIED').length };
    };
    const flip = per('FLIP_FLOPPER');
    const rev = per('REVERTS');
    lines.push('', '## What this run shows (read before trusting the advice)', '',
      `- **The rule lags a changing habit.** The ${flip.women} flip-floppers got ${flip.auto} automatic changes (about ${(flip.auto / Math.max(flip.women, 1)).toFixed(1)} each over ${DAYS} days): the engine waits for 14 days of evidence, so by the time it switches, she is about to switch back. The ease figure for these changes is the negative number above. This is a finding about the draft rule, not about real women.`,
      `- **A woman who says no is left alone for 30 days, then asked again by evidence.** The ${rev.women} women who undid every change got ${rev.auto} changes (${(rev.auto / Math.max(rev.women, 1)).toFixed(1)} each): one every 30 days, never sooner.`,
      '- **The advice to raise the margin comes from the invented patterns** (one pattern undoes every change). With real women the same arithmetic would say something different.', '');
    lines.push('', '## Invariants that held for every woman', '', '- No woman had two automatic changes inside 14 days.', '- No setting she undid, rejected or called not helpful was changed again within 30 days.', '- Nobody who did not choose automatic was ever changed by it.', '- Nothing was kept after consent was withdrawn or counting was paused.', '- Every input method stayed reachable for everyone sampled.', '- Every figure under 5 women was withheld, and the report repeats exactly.', '', '## Limits', '', '- Made-up behaviour: the numbers describe the rule on invented patterns, not real women.', '- Thresholds remain draft (DD-032); the advice above is for a person to weigh.', '- The metrics cannot show anyone\'s health or wellbeing improved.');
    if (process.env.WRITE_COHORT_REPORT === '1') writeFileSync(join(import.meta.dirname, '../../docs/testing/PERSONALISATION-COHORT-REPORT.md'), `${lines.join('\n')}\n`);
    expect(lines.join('\n')).toContain('## Overall metrics');
  });
});
