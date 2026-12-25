import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AiOrchestrator } from '../src/modules/ai-orchestrator/ai-orchestrator.service.js';
import { AiSettingsService } from '../src/modules/ai-platform/ai-settings.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ago } from './helpers/her-day.js';

/**
 * M14.5 (frozen plan D1 to D14): the parts of the platform FEMME AI did not read before (wellness, trying to conceive, pregnancy tools,
 * her enabled modules) now reach it as reviewed facts, only with her consent and only her own; and what she chooses for her experience is
 * the same in the AI request and on her screens, changes neither the records nor the facts, and never widens what FEMME AI may read.
 * It also holds that CyclePrediction rows are read only through the stored findings. No model is called. Synthetic data only.
 */
describe('Whole-platform AI and personalisation (e2e, M14.5)', () => {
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
  const http = () => request(app.getHttpServer());
  const SECRET = `private-note-${randomUUID().slice(0, 8)}`;

  const woman = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const userId = created.userId;
    const make = (model: string, data: object) => db()[model].create({ data: { userId, ...p, ...data } });
    for (const offset of [58, 30, 2]) await make('cycleRecord', { periodStart: day(ago(offset)), periodEnd: day(ago(offset - 4)) });
    for (const offset of [1, 2, 3, 6]) await make('sleepEntry', { startedOn: day(ago(offset)), startedPrecision: 'DAY', durationMinutes: 480, quality: offset === 2 ? 'POOR' : 'GOOD', note: SECRET });
    await make('wellbeingCheckIn', { kind: 'MOOD', rating: 3, note: SECRET, occurredOn: day(ago(1)), occurredPrecision: 'DAY' });
    await make('tryingPeriod', { startedOn: day(ago(20)) });
    await make('pregnancyTest', { day: day(ago(3)), result: 'NEGATIVE' });
    for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS']) decisions.set(`${userId}|${purpose}`, true);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    return { userId, auth };
  };
  const prepare = (userId: string, question: string) => orchestrator.prepare(userId, userId, { question });
  const owner = async (table: string, id: string) => (await prisma.$queryRawUnsafe<Array<{ userId: string }>>(`SELECT "userId" FROM "${table}" WHERE "id" = $1`, id))[0]?.userId;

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

  it('reads her sleep and check-ins as summaries only when she has allowed lifestyle records, and never her notes', async () => {
    const her = await woman();
    const off = await prepare(her.userId, 'How has my sleep been lately?');
    expect(off.categories.used).not.toContain('LIFESTYLE');
    expect(off.facts.filter((fact) => fact.domain === 'journey-wellness')).toHaveLength(0);
    await settings.update(her.userId, { categories: ['LIFESTYLE', 'REPRODUCTIVE'] });
    const on = await prepare(her.userId, 'How has my sleep been lately?');
    expect(on.categories.used).toContain('LIFESTYLE');
    const wellness = on.facts.filter((fact) => fact.domain === 'journey-wellness');
    expect(wellness.map((fact) => fact.kind)).toContain('SLEEP_SUMMARY');
    expect(JSON.stringify(on.facts)).not.toContain(SECRET);
    for (const fact of wellness) expect(await owner(fact.ref.table, fact.ref.id), fact.ref.table).toBe(her.userId);
    // a withdrawn category takes effect on the very next question
    await settings.update(her.userId, { categories: ['REPRODUCTIVE'] });
    expect((await prepare(her.userId, 'How has my sleep been lately?')).facts.filter((fact) => fact.domain === 'journey-wellness')).toHaveLength(0);
  });

  it('reads trying to conceive and pregnancy tests as summaries of her own records, and CyclePrediction only through the stored findings', async () => {
    const her = await woman();
    await settings.update(her.userId, { categories: ['REPRODUCTIVE'] });
    const out = await prepare(her.userId, 'Where am I in my fertility journey and when is my next period?');
    const fertility = out.facts.filter((fact) => fact.domain === 'journey-fertility');
    expect(fertility.map((fact) => fact.kind)).toEqual(expect.arrayContaining(['TRYING_TO_CONCEIVE', 'PREGNANCY_TESTS']));
    for (const fact of fertility) expect(await owner(fact.ref.table, fact.ref.id)).toBe(her.userId);
    // no fact names a CyclePrediction row: the estimate arrives as a stored finding or the cycle-position statement
    expect(out.facts.some((fact) => fact.ref.table === 'CyclePrediction')).toBe(false);
  });

  it('shows the same experience version to FEMME AI and to her screens, and a preference changes neither the records nor what may be read', async () => {
    const her = await woman();
    await settings.update(her.userId, { categories: ['REPRODUCTIVE'] });
    const question = 'Summarise my menstrual history.';
    const before = await prepare(her.userId, question);
    const screenBefore = (await http().get('/personalisation/experience').set(her.auth).expect(200)).body;
    expect(before.experience.version).toBe(screenBefore.version);
    expect(before.steps.find((step) => step.step === 'experience')?.ref).toBe(screenBefore.version);

    const rows = await prisma.cycleRecord.count({ where: { userId: her.userId } });
    await http().put('/personalisation/preferences/view.density').set(her.auth).send({ value: 'COMPACT' }).expect(200);
    await http().put('/personalisation/preferences/dashboard.layout').set(her.auth).send({ value: ['wellness', 'cycle'] }).expect(200);
    const after = await prepare(her.userId, question);
    const screenAfter = (await http().get('/personalisation/experience').set(her.auth).expect(200)).body;
    expect(after.experience.version).toBe(screenAfter.version);
    expect(after.experience.version).not.toBe(before.experience.version);
    expect(after.experience.style).not.toEqual(before.experience.style);

    // nothing about her records, her consent or what may be read moved
    expect(await prisma.cycleRecord.count({ where: { userId: her.userId } })).toBe(rows);
    const key = (fact: { origin: string; domain: string; ref: { table: string; id: string } }) => `${fact.origin}|${fact.domain}|${fact.ref.table}|${fact.ref.id}`;
    expect(after.facts.map(key).sort()).toEqual(before.facts.map(key).sort());
    expect(after.categories).toEqual(before.categories);
    expect(after.safety).toEqual(before.safety);
    expect(after.limits).toEqual(before.limits);
  });

  it('never lets a preference widen what FEMME AI may read', async () => {
    const her = await woman();
    await settings.update(her.userId, { categories: ['REPRODUCTIVE'] });
    for (const [key, value] of [['view.density', 'DETAILED'], ['adaptation.mode', 'AUTO'], ['dashboard.layout', ['wellness', 'labs']]] as const) {
      await http().put(`/personalisation/preferences/${key}`).set(her.auth).send({ value }).expect(200);
    }
    const out = await prepare(her.userId, 'How has my sleep been lately?');
    expect(out.categories.used).not.toContain('LIFESTYLE');
    expect(out.facts.filter((fact) => fact.domain === 'journey-wellness')).toHaveLength(0);
  });

  it('follows her enabled modules and confirmed stage in the AI request and on her screens at the next request, and loses no record', async () => {
    const her = await woman();
    await settings.update(her.userId, { categories: ['PROFILE', 'CONDITIONS', 'REPRODUCTIVE'] });
    const same = async (note: string) => {
      const ai = await prepare(her.userId, 'What have I set up in FEMME?');
      const screen = (await http().get('/personalisation/experience').set(her.auth).expect(200)).body;
      expect(ai.experience.version, note).toBe(screen.version);
      return { ai, screen };
    };
    const first = await same('at the start');
    await http().put('/health/profile/me/modules/cycle-tracking').set(her.auth).send({ enabled: true }).expect(200);
    const withModules = await same('after switching modules on');
    expect(withModules.ai.experience.version).not.toBe(first.ai.experience.version);
    expect(withModules.screen.template.contexts.map((context: { key: string }) => context.key)).toEqual(expect.arrayContaining(['cycle-tracking']));
    // FEMME AI is told which modules she has on, as a statement derived from her own selection row
    const statement = withModules.ai.facts.find((fact) => fact.kind === 'ENABLED_MODULES');
    expect(statement?.text).toMatch(/cycle/i);
    expect(['ModuleSelection', 'JourneySelection']).toContain(statement?.ref.table);
    expect(await owner(statement!.ref.table, statement!.ref.id)).toBe(her.userId);

    // a confirmed stage moves the experience; nothing she recorded is lost or hidden
    const cycles = await prisma.cycleRecord.count({ where: { userId: her.userId } });
    const sleeps = await prisma.sleepEntry.count({ where: { userId: her.userId } });
    await db().lifeStageEntry.create({ data: { userId: her.userId, ...p, stage: 'CONCEIVING', position: 1, effectiveOn: day(ago(10)) } });
    const trying = await same('after confirming a stage');
    expect(trying.ai.experience.version).not.toBe(withModules.ai.experience.version);
    await http().put('/health/profile/me/modules/cycle-tracking').set(her.auth).send({ enabled: false }).expect(200);
    const off = await same('after switching a module off');
    expect(off.screen.template.contexts.map((context: { key: string }) => context.key)).not.toContain('cycle-tracking');
    // switching a module off hides no record: her cycles are still read and still counted
    expect(await prisma.cycleRecord.count({ where: { userId: her.userId } })).toBe(cycles);
    expect(await prisma.sleepEntry.count({ where: { userId: her.userId } })).toBe(sleeps);
    expect(off.ai.facts.some((fact) => fact.ref.table === 'CycleRecord' || fact.domain.includes('cycle'))).toBe(true);
    // every section of her home is still listed, in her layout or under "more"
    expect([...off.screen.layout.sections, ...off.screen.layout.more].sort((a: string, b: string) => a.localeCompare(b))).toEqual(['ai', 'conditions', 'cycle', 'documents', 'insights', 'labs', 'pregnancy', 'timeline', 'today', 'wellness']);
  });
});
