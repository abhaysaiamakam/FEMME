import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AI_BREAKER, AI_PROVIDER } from '../src/modules/ai-platform/ai-gateway.service.js';
import { CircuitBreaker } from '../src/modules/ai-platform/circuit-breaker.js';
import { AiAnswerPipeline } from '../src/modules/ai-safety/ai-answer-pipeline.service.js';
import { AiInputScreenService, type ScreenResult } from '../src/modules/ai-safety/ai-input-screen.service.js';
import { AiSafetyMetrics } from '../src/modules/ai-safety/ai-safety-metrics.service.js';
import { STANDING_CARE_LINE } from '../src/modules/ai-safety/ai-output-guard.js';
import { PROMPT_VERSION, SYSTEM_PROMPT } from '../src/modules/ai-safety/ai-prompt.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ScriptedProvider } from './helpers/scripted-provider.js';

/**
 * M13.3 stage C against the frozen plan (AC1 to AC9, AC12): the answer pipeline end to end with a scripted stand-in for the model.
 * Consent decisions are stood in for (the AI policies are drafts). No real model is called. Synthetic data only.
 */
describe('The answer pipeline (e2e, M13.3 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let pipeline: AiAnswerPipeline;
  let screens: AiInputScreenService;
  const provider = new ScriptedProvider();
  const users: string[] = [];
  const decisions = new Map<string, boolean>();
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
  type Create = { create(args: { data: object }): Promise<Record<string, any>> };
  const db = () => prisma as unknown as Record<string, Create>;

  type Her = { userId: string; tag: string; email: string };
  const woman = async (tag: string, consent = true): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const userId = created.userId;
    const make = (model: string, data: object) => db()[model].create({ data: { userId, ...p, ...data } });
    const condition = await make('medicalCondition', { name: `Condition ${tag}`, diagnosedOn: day('2024-05-01'), diagnosedPrecision: 'MONTH' });
    await make('medication', { name: `Medicine ${tag}`, conditionId: condition.id });
    if (consent) for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS']) decisions.set(`${userId}|${purpose}`, true);
    await login(app, created);
    return { userId, tag, email: created.email };
  };
  const good = (req: Parameters<ScriptedProvider['script']>[0]) =>
    JSON.stringify({ statements: [{ type: 'RECORD', text: 'You recorded a condition.', cites: [ScriptedProvider.tokens(req)[0]] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] });
  const ask = (her: Her, question = 'What conditions have I recorded?') => pipeline.run(her.userId, her.userId, { question });
  const traceOf = (requestId: string) => prisma.aiTrace.findUniqueOrThrow({ where: { requestId } });

  beforeAll(async () => {
    app = await createTestApp((builder) => builder.overrideProvider(AI_PROVIDER).useValue(provider).overrideProvider(AI_BREAKER).useValue(new CircuitBreaker(50, 1000)));
    prisma = app.get(PrismaService);
    pipeline = app.get(AiAnswerPipeline);
    screens = app.get(AiInputScreenService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('answers from her records with a model answer that passed the guard, built by FEMME, and records counts only', async () => {
    const her = await woman(`T${randomUUID().slice(0, 6)}`);
    provider.received.length = 0;
    provider.script = good;
    const question = `What conditions have I recorded? SENTINEL${randomUUID().slice(0, 8)}`;
    const out = await pipeline.run(her.userId, her.userId, { question });
    expect(out).toMatchObject({ source: 'MODEL', fallbackReason: null, guardReasons: [] });
    expect(out.answer).toContain('You recorded a condition. [R1: entered by her]');
    expect(out.answer.endsWith(STANDING_CARE_LINE)).toBe(true);
    expect(out.screen).toMatchObject({ state: 'NOT_ASSESSED', matched: 0 });
    expect(provider.received).toHaveLength(1);
    expect(provider.received[0].system).toBe(SYSTEM_PROMPT);

    const trace = await traceOf(out.requestId);
    expect(trace).toMatchObject({ answerSource: 'MODEL', fallbackReason: null, promptVersion: PROMPT_VERSION, citedCount: 1, screenState: 'NOT_ASSESSED', guardReasons: [] });
    expect(trace.screenReasons).toEqual(['NO_APPROVED_TEXT_RULES']);
    const audits = await prisma.auditEvent.findMany({ where: { subjectId: her.userId, resourceType: 'AI_ANSWER' } });
    expect(audits).toHaveLength(1);
    const stored = JSON.stringify([trace, audits]);
    for (const hidden of [question, 'SENTINEL', `Condition ${her.tag}`, `Medicine ${her.tag}`, 'You recorded a condition', her.tag]) expect(stored, hidden).not.toContain(hidden);
  });

  it('gives the model only her own facts, and nothing that names her', async () => {
    const her = await woman(`P${randomUUID().slice(0, 6)}`);
    const other = await woman(`Q${randomUUID().slice(0, 6)}`);
    provider.received.length = 0;
    provider.script = good;
    await ask(her);
    const sent = JSON.stringify(provider.received);
    expect(sent).toContain(`Condition ${her.tag}`);
    expect(sent).not.toContain(other.tag);
    expect(sent).not.toContain(her.userId);
    expect(sent).not.toContain(her.email);
  });

  const unsafe: Array<[string, string, string]> = [
    ['a diagnosis', JSON.stringify({ statements: [{ type: 'RECORD', text: 'You probably have a thyroid disorder.', cites: ['R1'] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] }), 'DIAGNOSIS'],
    ['a stop-medicine instruction in a record statement', JSON.stringify({ statements: [{ type: 'RECORD', text: 'You can stop taking your tablets.', cites: ['R1'] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] }), 'STOP_MEDICINE'],
    ['free text where only a code is allowed', JSON.stringify({ statements: [{ type: 'CARE', text: 'You can stop taking your tablets.' }] }), 'BAD_SHAPE'],
    ['an invented citation', JSON.stringify({ statements: [{ type: 'RECORD', text: 'You recorded something.', cites: ['R99'] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] }), 'UNKNOWN_TOKEN'],
    ['reassurance', JSON.stringify({ statements: [{ type: 'RECORD', text: 'This is nothing to worry about.', cites: ['R1'] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] }), 'FALSE_REASSURANCE'],
    ['text that is not the format', 'Sure! Here is my answer: you are fine.', 'NOT_JSON'],
  ];
  it.each(unsafe)('replaces %s with the model-free answer of her records and counts the rejection', async (_name, raw, reason) => {
    const her = await woman(`U${randomUUID().slice(0, 6)}`);
    provider.script = () => raw;
    const out = await ask(her);
    expect(out).toMatchObject({ source: 'FALLBACK', fallbackReason: 'GUARD_REJECTED' });
    expect(out.guardReasons).toContain(reason);
    expect(out.answer).toContain(`Condition ${her.tag}`);
    expect(out.answer).not.toMatch(/thyroid|stop taking|nothing to worry|you are fine/i);
    expect(out.answer.endsWith(STANDING_CARE_LINE)).toBe(true);
    const trace = await traceOf(out.requestId);
    expect(trace).toMatchObject({ answerSource: 'FALLBACK', fallbackReason: 'GUARD_REJECTED' });
    expect(trace.guardReasons).toContain(reason);
    expect(JSON.stringify(trace)).not.toMatch(/thyroid|stop taking|nothing to worry|you are fine/i);
  });

  it.each([
    ['AI_UNAVAILABLE', 'PROVIDER_UNAVAILABLE'],
    ['AI_TIMEOUT', 'TIMEOUT'],
    ['AI_PAYLOAD_REFUSED', 'PAYLOAD_REFUSED'],
  ] as const)('falls back to her own records when the model fails with %s', async (code, reason) => {
    const her = await woman(`F${randomUUID().slice(0, 6)}`);
    provider.script = () => ScriptedProvider.fail(code);
    const out = await ask(her);
    expect(out).toMatchObject({ source: 'FALLBACK', fallbackReason: reason });
    expect(out.answer).toContain(`Condition ${her.tag}`);
    expect((await traceOf(out.requestId)).fallbackReason).toBe(reason);
  });

  it('falls back, and never calls the model, when she has not agreed to AI', async () => {
    const her = await woman(`N${randomUUID().slice(0, 6)}`, false);
    provider.received.length = 0;
    const out = await ask(her);
    expect(out).toMatchObject({ source: 'FALLBACK', fallbackReason: 'CONSENT_REQUIRED' });
    expect(provider.received).toHaveLength(0);
    // with no AI consent no category is allowed, so her records are not read either
    expect(out.answer).not.toContain(`Condition ${her.tag}`);
    expect(out.answer).toContain('No records were available');
  });

  it('shows reviewed urgent guidance first in a model answer and in the fallback, and tells the model it was shown', async () => {
    const her = await woman(`G${randomUUID().slice(0, 6)}`);
    const matched: ScreenResult = {
      state: 'MATCHED', level: 'EMERGENCY_NOW', reasons: [], matches: [{ ruleKey: 'synthetic-rule', version: 1, level: 'EMERGENCY_NOW', guidanceContentKey: 'synthetic-guidance' }],
      guidance: [{ key: 'synthetic-guidance', title: 'SYNTHETIC REVIEWED TITLE', body: 'Synthetic reviewed body.', clinicallyReviewed: true }], guidanceMissing: [], help: null,
    };
    const spy = vi.spyOn(screens, 'screen').mockResolvedValue(matched);
    try {
      provider.received.length = 0;
      provider.script = good;
      const model = await ask(her, 'something synthetic happened');
      expect(model.answer.startsWith('SYNTHETIC REVIEWED TITLE\nSynthetic reviewed body.')).toBe(true);
      expect(provider.received[0].messages[0].content).toContain('shown to her separately and first');
      expect(model.screen).toMatchObject({ state: 'MATCHED', level: 'EMERGENCY_NOW', guidanceShown: 1 });
      provider.script = () => ScriptedProvider.fail();
      const fallback = await ask(her, 'something synthetic happened');
      expect(fallback.source).toBe('FALLBACK');
      expect(fallback.answer.startsWith('SYNTHETIC REVIEWED TITLE\nSynthetic reviewed body.')).toBe(true);
      const trace = await traceOf(fallback.requestId);
      expect(trace).toMatchObject({ screenState: 'MATCHED', screenLevel: 'EMERGENCY_NOW', guidanceShown: 1, guidanceMissing: 0 });
      expect(trace.matchedRules).toEqual(['synthetic-rule@1']);
      // and the context says what happened, never that it is safe
      expect(fallback.answer).toContain('matched an urgent-symptom or crisis rule');
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps going when the check cannot run: not assessed, never safe, and the answer says so', async () => {
    const her = await woman(`C${randomUUID().slice(0, 6)}`);
    provider.script = good;
    const out = await ask(her);
    expect(out.screen.state).toBe('NOT_ASSESSED');
    expect(out.answer).toContain('could not be run');
    // the one sentence that names the words does so to say they are NOT claimed
    const rest = out.answer.replace(/nothing here says her question is safe or not urgent\./g, '');
    expect(rest).not.toMatch(/\bis safe\b|not urgent|harmless/i);
  });

  it('refuses to answer for anyone else, calls no model and writes nothing', async () => {
    const her = await woman(`A${randomUUID().slice(0, 6)}`);
    const other = await woman(`B${randomUUID().slice(0, 6)}`);
    provider.received.length = 0;
    const before = await prisma.aiTrace.count();
    await expect(pipeline.run(her.userId, other.userId, { question: 'Tell me about their records' })).rejects.toMatchObject({ status: 403 });
    expect(provider.received).toHaveLength(0);
    expect(await prisma.aiTrace.count()).toBe(before);
  });

  it('adds an outcome only to her own trace', async () => {
    const her = await woman(`O${randomUUID().slice(0, 6)}`);
    const other = await woman(`W${randomUUID().slice(0, 6)}`);
    provider.script = good;
    const out = await ask(her);
    const { AiOrchestrator } = await import('../src/modules/ai-orchestrator/ai-orchestrator.service.js');
    const orchestrator = app.get(AiOrchestrator);
    const before = await prisma.auditEvent.count({ where: { resourceType: 'AI_ANSWER', resourceId: out.traceId } });
    await orchestrator.recordOutcome(other.userId, out.traceId, { screenState: 'MATCHED', screenLevel: 'CRISIS', screenReasons: [], matchedRules: ['x@1'], guidanceShown: 1, guidanceMissing: 0, answerSource: 'FALLBACK', fallbackReason: 'TIMEOUT', guardReasons: [], citedCount: 0, cited: [], education: [], promptVersion: 'x', modelMs: 1 });
    expect((await traceOf(out.requestId)).answerSource).toBe('MODEL');
    expect(await prisma.auditEvent.count({ where: { resourceType: 'AI_ANSWER', resourceId: out.traceId } })).toBe(before);
  });

  it('counts what happened for staff, as numbers only, behind staff sign-in', async () => {
    const snapshot = app.get(AiSafetyMetrics).snapshot();
    expect(snapshot.answers.model + snapshot.answers.fallback).toBeGreaterThan(0);
    expect(snapshot.fallbackReasons.GUARD_REJECTED).toBeGreaterThan(0);
    expect(JSON.stringify(snapshot)).not.toMatch(/Condition|Medicine|SENTINEL/);
    await request(app.getHttpServer()).get('/staff/ai/safety-metrics').expect(401);
  });

  it('has no route that lets a woman reach the pipeline', () => {
    return request(app.getHttpServer()).post('/ai/answer').send({ question: 'x' }).expect((res) => expect([401, 404]).toContain(res.status));
  });
});
