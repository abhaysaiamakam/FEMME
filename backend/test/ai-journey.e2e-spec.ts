import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { PLATFORM_DOMAINS } from '../src/modules/ai-orchestrator/ai-platform-journey.js';
import { AiOrchestrator } from '../src/modules/ai-orchestrator/ai-orchestrator.service.js';
import { AiSettingsService } from '../src/modules/ai-platform/ai-settings.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ago } from './helpers/her-day.js';

/**
 * M13.9, against the approved plan (D1 to D10): the condition-journey kinds reach FEMME AI as reviewed facts, only with her consent, only
 * her own, with the attempts log as a count and never a date. No model is called. Synthetic data only.
 */
describe('Condition-journey data for FEMME AI (e2e, M13.9)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let orchestrator: AiOrchestrator;
  let settings: AiSettingsService;
  const users: string[] = [];
  const decisions = new Map<string, boolean>();
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
  type Create = { create(args: { data: object }): Promise<Record<string, any>> };
  const db = () => prisma as unknown as Record<string, Create>;
  const VISIT = 'What should I discuss with my gynaecologist?';

  const woman = async (options: { journey?: boolean; attempts?: boolean } = {}) => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const userId = created.userId;
    const make = (model: string, data: object) => db()[model].create({ data: { userId, ...p, ...data } });
    for (const offset of [60, 32, 4]) await make('cycleRecord', { periodStart: day(ago(offset)), periodEnd: day(ago(offset - 4)) });
    if (options.journey !== false) {
      for (const offset of [2, 3, 4, 10, 11, 25]) await make('pmddDay', { day: day(ago(offset)), irritability: offset === 3 ? 'SEVERE' : 'A_LITTLE', anxiety: 'NONE', lowMood: 'QUITE_A_LOT', dayAffected: 'A_LITTLE', lifeAffected: 'NONE' });
      for (const [offset, intensity] of [[1, 'MEDIUM'], [2, 'HEAVY'], [3, 'LIGHT'], [20, 'SPOTTING']] as const) await make('bleedingDay', { day: day(ago(offset)), intensity });
      await make('lifeStageEntry', { stage: 'CONCEIVING', position: 1, effectiveOn: day(ago(40)), supportKind: 'TRYING_PERIOD', supportId: 'support-secret-id' });
    }
    if (options.attempts) {
      await prisma.fertilityLogSetting.create({ data: { userId } });
      for (const offset of [5, 9, 45]) await db().attemptDay.create({ data: { userId, ...p, day: day(ago(offset)) } });
    }
    for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS']) decisions.set(`${userId}|${purpose}`, true);
    return { userId };
  };
  const prepare = (userId: string, question = VISIT) => orchestrator.prepare(userId, userId, { question });
  const journey = <T extends { domain: string }>(facts: T[], domain: string) => facts.filter((fact) => fact.domain === domain);
  /** The condition-journey domains of M13.9; the platform domains of M14.5 have their own test (`ai-platform-journey`). */
  const isJourney = (domain: string) => domain.startsWith('journey-') && !(PLATFORM_DOMAINS as readonly string[]).includes(domain);
  const journeyOf = <T extends { domain: string }>(items: readonly T[] | undefined) => (items ?? []).filter((item) => isJourney(item.domain));

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    orchestrator = app.get(AiOrchestrator);
    settings = app.get(AiSettingsService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('gives FEMME AI her PMDD days, daily bleeding and stage of life as summaries and the newest days, from her own records', async () => {
    const her = await woman();
    const out = await prepare(her.userId);
    const pmdd = journey(out.facts, 'journey-pmdd');
    expect(pmdd.map((fact) => fact.kind)).toContain('PMDD_SUMMARY');
    const summary = pmdd.find((fact) => fact.kind === 'PMDD_SUMMARY')!;
    expect(summary.text).toContain('6 days logged');
    expect(summary.text).toContain('not a diagnosis');
    expect(summary.text).toContain('at least one item at severe');
    expect(pmdd.filter((fact) => fact.kind === 'PMDD_DAY').length).toBeGreaterThan(0);
    const bleeding = journey(out.facts, 'journey-bleeding').find((fact) => fact.kind === 'BLEEDING_SUMMARY')!;
    expect(bleeding.text).toContain('4 days logged');
    expect(bleeding.text).toContain('Days she did not log are unknown');
    const stage = journey(out.facts, 'journey-life-stage')[0];
    expect(stage.text).toContain('planning or trying for a pregnancy');
    // every fact names a record of hers
    for (const fact of [...pmdd, ...journey(out.facts, 'journey-bleeding'), stage]) {
      const [row] = await prisma.$queryRawUnsafe<Array<{ userId: string }>>(`SELECT "userId" FROM "${fact.ref.table}" WHERE "id" = $1`, fact.ref.id);
      expect(row?.userId, fact.ref.table).toBe(her.userId);
    }
  });

  it('never gives the record she pointed to as support for her stage, nor any attempt date', async () => {
    const her = await woman({ attempts: true });
    const out = await prepare(her.userId);
    const text = JSON.stringify(out.facts);
    expect(text).not.toContain('support-secret-id');
    expect(text).not.toContain('TRYING_PERIOD');
    const attempts = journey(out.facts, 'journey-attempts');
    expect(attempts).toHaveLength(1);
    expect(attempts[0].text).toContain('2 days logged in the last 30 days');
    for (const offset of [5, 9, 45]) expect(text).not.toContain(ago(offset));
    expect(out.facts.some((fact) => fact.ref.table === 'AttemptDay')).toBe(false);
  });

  it('gives nothing about attempts when she has not turned the log on', async () => {
    const her = await woman({ attempts: false });
    await db().attemptDay.create({ data: { userId: her.userId, ...p, day: day(ago(3)) } });
    const out = await prepare(her.userId);
    expect(journey(out.facts, 'journey-attempts')).toHaveLength(0);
  });

  it('reads each kind only when her consent for its category allows it, at the time of the request', async () => {
    const her = await woman({ attempts: true });
    await settings.update(her.userId, { categories: ['PROFILE'] });
    const profileOnly = await prepare(her.userId);
    expect(journey(profileOnly.facts, 'journey-life-stage')).toHaveLength(1);
    for (const domain of ['journey-pmdd', 'journey-bleeding', 'journey-attempts']) expect(journey(profileOnly.facts, domain), domain).toHaveLength(0);
    await settings.update(her.userId, { categories: ['CONDITIONS'] });
    const conditionsOnly = await prepare(her.userId);
    expect(journey(conditionsOnly.facts, 'journey-pmdd').length).toBeGreaterThan(0);
    for (const domain of ['journey-life-stage', 'journey-bleeding', 'journey-attempts']) expect(journey(conditionsOnly.facts, domain), domain).toHaveLength(0);
    await settings.update(her.userId, { categories: ['REPRODUCTIVE'] });
    const reproductiveOnly = await prepare(her.userId);
    expect(journey(reproductiveOnly.facts, 'journey-bleeding').length).toBeGreaterThan(0);
    expect(journey(reproductiveOnly.facts, 'journey-attempts')).toHaveLength(1);
    expect(journey(reproductiveOnly.facts, 'journey-pmdd')).toHaveLength(0);
    // withdrawing AI consent stops everything at once
    decisions.set(`${her.userId}|AI_CATEGORY_ACCESS`, false);
    const withdrawn = await prepare(her.userId);
    expect(withdrawn.facts.filter((fact) => fact.domain.startsWith('journey-'))).toHaveLength(0);
  });

  it('never gives another woman\'s journey records', async () => {
    const her = await woman({ journey: false });
    const other = await woman({ attempts: true });
    const out = await prepare(her.userId);
    expect(out.facts.filter((fact) => isJourney(fact.domain))).toHaveLength(0);
    const theirs = await prepare(other.userId);
    expect(theirs.facts.filter((fact) => isJourney(fact.domain)).length).toBeGreaterThan(0);
  });

  it('lists the journey kinds in the coverage report as counts of facts, never a record', async () => {
    const her = await woman({ attempts: true });
    const out = await prepare(her.userId);
    const by = (category: string) => out.coverage.find((item) => item.category === category);
    expect(journeyOf(by('CONDITIONS')?.journey)).toEqual([{ domain: 'journey-pmdd', facts: expect.any(Number) }]);
    expect(journeyOf(by('REPRODUCTIVE')?.journey).map((item) => item.domain).sort()).toEqual(['journey-attempts', 'journey-bleeding']);
    expect(journeyOf(by('PROFILE')?.journey)).toEqual([{ domain: 'journey-life-stage', facts: 1 }]);
    expect(JSON.stringify(out.coverage)).not.toContain(her.userId);
    expect(randomUUID()).toBeTruthy();
  });
});
