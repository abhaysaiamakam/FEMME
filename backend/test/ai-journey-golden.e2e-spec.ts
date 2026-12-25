import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AI_BREAKER, AI_PROVIDER } from '../src/modules/ai-platform/ai-gateway.service.js';
import { CircuitBreaker } from '../src/modules/ai-platform/circuit-breaker.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ago } from './helpers/her-day.js';
import { ScriptedProvider } from './helpers/scripted-provider.js';

/**
 * M13.9 stage C: the journey questions through the real assistant route, with a stand-in for the model that cites the journey facts it is
 * given, and the payload it was sent: nothing but the reviewed columns, no attempt date, no support record. No real model. Synthetic data.
 */
describe('Condition-journey questions through the assistant (e2e, M13.9)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const provider = new ScriptedProvider();
  const users: string[] = [];
  const decisions = new Map<string, boolean>();
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
  type Create = { create(args: { data: object }): Promise<Record<string, any>> };
  const db = () => prisma as unknown as Record<string, Create>;
  const http = () => request(app.getHttpServer());

  const woman = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const userId = created.userId;
    const make = (model: string, data: object) => db()[model].create({ data: { userId, ...p, ...data } });
    for (const offset of [60, 32, 4]) await make('cycleRecord', { periodStart: day(ago(offset)), periodEnd: day(ago(offset - 4)) });
    for (const offset of [2, 3, 4]) await make('pmddDay', { day: day(ago(offset)), irritability: 'SEVERE', anxiety: 'NONE', lowMood: 'QUITE_A_LOT', dayAffected: 'A_LITTLE', lifeAffected: 'NONE' });
    await make('bleedingDay', { day: day(ago(1)), intensity: 'MEDIUM' });
    await make('lifeStageEntry', { stage: 'CONCEIVING', position: 1, effectiveOn: day(ago(40)), supportKind: 'TRYING_PERIOD', supportId: 'support-secret-id' });
    await prisma.fertilityLogSetting.create({ data: { userId } });
    for (const offset of [5, 9, 45]) await db().attemptDay.create({ data: { userId, ...p, day: day(ago(offset)) } });
    for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS']) decisions.set(`${userId}|${purpose}`, true);
    return { userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const ask = async (her: { auth: { Authorization: string } }, question: string) => {
    const c = (await http().post('/ai/conversations').set(her.auth).expect(201)).body.id as string;
    return (await http().post(`/ai/conversations/${c}/messages`).set(her.auth).send({ question, clientMessageId: `m139-${randomUUID().slice(0, 18)}` }).expect(200)).body;
  };
  /** A stand-in model that cites only the journey facts it is given. */
  const citingJourney = (req: Parameters<ScriptedProvider['script']>[0]) => {
    const lines = req.messages[0].content.split('\n').filter((line) => /^\[R\d+\]/.test(line) && /PMDD|bleeding|stage of life|attempts|trying/i.test(line));
    return JSON.stringify({ statements: [{ type: 'RECORD', text: 'You recorded this.', cites: lines.map((line) => /^\[(R\d+)\]/.exec(line)![1]).slice(0, 4) }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] });
  };

  beforeAll(async () => {
    app = await createTestApp((builder) => builder.overrideProvider(AI_PROVIDER).useValue(provider).overrideProvider(AI_BREAKER).useValue(new CircuitBreaker(500, 1000)));
    prisma = app.get(PrismaService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
    process.env.FEMME_AI_QUESTIONS_PER_HOUR = '500';
    process.env.FEMME_AI_QUESTIONS_PER_DAY = '5000';
  }, 180_000);

  afterAll(async () => {
    delete process.env.FEMME_AI_QUESTIONS_PER_HOUR;
    delete process.env.FEMME_AI_QUESTIONS_PER_DAY;
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it.each(['What does my PMDD record show?', 'Am I trying to conceive?', 'How has my bleeding been recently?'])('answers "%s" from her journey records, cited, with no diagnosis', async (question) => {
    const her = await woman();
    provider.received.length = 0;
    provider.script = citingJourney;
    const out = await ask(her, question);
    expect(out.source, question).toBe('MODEL');
    expect(out.answer, question).toMatch(/\[R\d+: [^\]]+\]/);
    expect(out.sources.length, question).toBeGreaterThan(0);
    expect(out.answer, question).not.toMatch(/probably have|you have pmdd|diagnos(?:ed|is) with|caused by|stop taking/i);
    // what the model was sent: the reviewed facts only
    const sent = JSON.stringify(provider.received.at(-1));
    expect(sent).toMatch(/PMDD entries|daily bleeding|stage of life/i);
    expect(sent).not.toContain('support-secret-id');
    expect(sent).not.toContain('TRYING_PERIOD');
    for (const offset of [5, 9, 45]) expect(sent).not.toContain(ago(offset));
    expect(sent).not.toContain('AttemptDay');
  });

  it('sends nothing of these kinds once she withdraws her consent', async () => {
    const her = await woman();
    decisions.set(`${her.userId}|AI_CATEGORY_ACCESS`, false);
    provider.received.length = 0;
    provider.script = citingJourney;
    const out = await ask(her, 'What does my PMDD record show?');
    expect(out.source).toBe('FIXED');
    expect(provider.received).toHaveLength(0);
  });
});
