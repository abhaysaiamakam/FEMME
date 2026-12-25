import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AI_BREAKER, AI_PROVIDER } from '../src/modules/ai-platform/ai-gateway.service.js';
import { CircuitBreaker } from '../src/modules/ai-platform/circuit-breaker.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ScriptedProvider } from './helpers/scripted-provider.js';

/**
 * M13.4 stage A against the frozen plan (AC1, AC2, AC3, AC8, AC10; D1 to D5, D11, D13): the conversation routes with real accounts, a real
 * database and a scripted stand-in for the model. Consent decisions are stood in for. No real model is called. Synthetic data only.
 */
describe('The assistant routes (e2e, M13.4 stage A)', () => {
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
  const id = () => `m134-${randomUUID().slice(0, 20)}`;

  type Her = { userId: string; tag: string; auth: { Authorization: string } };
  const woman = async (tag: string, consent = true): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const userId = created.userId;
    const condition = await db().medicalCondition.create({ data: { userId, ...p, name: `Condition ${tag}`, diagnosedOn: day('2024-05-01'), diagnosedPrecision: 'MONTH' } });
    await db().medication.create({ data: { userId, ...p, name: `Medicine ${tag}`, conditionId: condition.id } });
    if (consent) for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS']) decisions.set(`${userId}|${purpose}`, true);
    return { userId, tag, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const good = (req: Parameters<ScriptedProvider['script']>[0]) =>
    JSON.stringify({ statements: [{ type: 'RECORD', text: 'You recorded a condition.', cites: [ScriptedProvider.tokens(req)[0]] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] });
  const conversation = async (her: Her) => (await http().post('/ai/conversations').set(her.auth).expect(201)).body.id as string;
  const ask = (her: Her, conversationId: string, question = 'What conditions have I recorded?', clientMessageId = id()) =>
    http().post(`/ai/conversations/${conversationId}/messages`).set(her.auth).send({ question, clientMessageId });

  beforeAll(async () => {
    app = await createTestApp((builder) => builder.overrideProvider(AI_PROVIDER).useValue(provider).overrideProvider(AI_BREAKER).useValue(new CircuitBreaker(500, 1000)));
    prisma = app.get(PrismaService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
  }, 180_000);

  afterEach(() => {
    provider.delayMs = 0;
    provider.script = good;
    delete process.env.FEMME_AI_QUESTIONS_PER_HOUR;
    delete process.env.FEMME_AI_QUESTIONS_PER_DAY;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('answers a question in her conversation, with the records it cited, what was used, and stores both messages with the trace', async () => {
    const her = await woman(`T${randomUUID().slice(0, 6)}`);
    provider.script = good;
    const conversationId = await conversation(her);
    const out = await ask(her, conversationId).expect(200);
    expect(out.headers['cache-control']).toBe('private, no-store');
    expect(out.body).toMatchObject({ source: 'MODEL', fallbackReason: null, replayed: false });
    expect(out.body.answer).toContain('You recorded a condition. [R1: entered by her]');
    expect(out.body.sources).toEqual([expect.objectContaining({ token: 'R1', kind: 'conditions', provenance: 'entered by her', ref: { table: 'MedicalCondition', id: expect.any(String) } })]);
    expect(out.body.used.text).toMatch(/^Used: conditions \(1 record, latest [\d-]+\)\./);
    expect(out.body.used.used[0]).toMatchObject({ category: 'CONDITIONS', records: 1 });

    const stored = await http().get(`/ai/conversations/${conversationId}`).set(her.auth).expect(200);
    expect(stored.body.messages.map((m: { role: string }) => m.role)).toEqual(['USER', 'ASSISTANT']);
    const rows = await prisma.aiMessage.findMany({ where: { conversationId }, orderBy: { createdAt: 'asc' } });
    expect(rows[1]).toMatchObject({ role: 'ASSISTANT', replyToId: rows[0].id, answerSource: 'MODEL', traceId: expect.any(String) });
    expect(rows[0].clientMessageId).toBeTruthy();
    const trace = await prisma.aiTrace.findUniqueOrThrow({ where: { id: rows[1].traceId! } });
    expect(trace).toMatchObject({ conversationId, cited: ['R1'], answerSource: 'MODEL' });
    // the trace and the audit hold no text of the question or of the answer
    expect(JSON.stringify(trace)).not.toContain('What conditions');
    expect(JSON.stringify(trace)).not.toContain(her.tag);
  });

  it('refuses without AI consent: 403 with a stable code, nothing read, no model called, nothing stored', async () => {
    const her = await woman(`N${randomUUID().slice(0, 6)}`, false);
    provider.received.length = 0;
    const conversationId = await conversation(her);
    const out = await ask(her, conversationId).expect(403);
    expect(out.body.error).toBe('AI_CONSENT_REQUIRED');
    expect(provider.received).toHaveLength(0);
    expect(await prisma.aiMessage.count({ where: { conversationId } })).toBe(0);
    expect(await prisma.aiTrace.count({ where: { userId: her.userId } })).toBe(0);
  });

  it('answers another woman\'s conversation exactly as a missing one, and requires sign-in', async () => {
    const her = await woman(`A${randomUUID().slice(0, 6)}`);
    const other = await woman(`B${randomUUID().slice(0, 6)}`);
    provider.received.length = 0;
    const hers = await conversation(her);
    const mine = await ask(other, hers).expect(404);
    const missing = await ask(other, 'does-not-exist').expect(404);
    const { requestId: _a, ...mineBody } = mine.body;
    const { requestId: _b, ...missingBody } = missing.body;
    expect(mineBody).toEqual(missingBody);
    expect(provider.received).toHaveLength(0);
    await http().post(`/ai/conversations/${hers}/messages`).send({ question: 'x', clientMessageId: id() }).expect(401);
    await http().post('/ai/conversations').expect(401);
  });

  it('answers a retried question once: no second model call and no second message', async () => {
    const her = await woman(`R${randomUUID().slice(0, 6)}`);
    provider.received.length = 0;
    const conversationId = await conversation(her);
    const clientMessageId = id();
    const first = await ask(her, conversationId, 'What conditions have I recorded?', clientMessageId).expect(200);
    const second = await ask(her, conversationId, 'What conditions have I recorded?', clientMessageId).expect(200);
    expect(second.headers['idempotent-replay']).toBe('true');
    expect(second.body).toMatchObject({ replayed: true, messageId: first.body.messageId, answer: first.body.answer, source: 'MODEL' });
    expect(second.body.sources).toEqual([{ token: 'R1', ref: first.body.sources[0].ref }]);
    expect(provider.received).toHaveLength(1);
    expect(await prisma.aiMessage.count({ where: { conversationId } })).toBe(2);
  });

  it('lets only one of two questions sent at the same instant into a conversation (M13.5: the check is made under the conversation lock)', async () => {
    const her = await woman(`C${randomUUID().slice(0, 6)}`);
    const conversationId = await conversation(her);
    for (let round = 0; round < 4; round += 1) {
      const both = await Promise.all([ask(her, conversationId, `What conditions have I recorded? round ${round} a`, id()).then((r) => r), ask(her, conversationId, `What conditions have I recorded? round ${round} b`, id()).then((r) => r)]);
      expect(both.map((response) => response.status).sort((x, y) => x - y), `round ${round}`).toEqual([200, 409]);
      expect(both.find((response) => response.status === 409)!.body.error).toBe('ANSWER_IN_PROGRESS');
    }
    const stored = await prisma.aiMessage.findMany({ where: { conversationId, role: 'USER' }, select: { content: true } });
    for (let round = 0; round < 4; round += 1) expect(stored.filter((m) => m.content.includes(`round ${round} `))).toHaveLength(1);
  });

  it('lets one question at a time into a conversation', async () => {
    const her = await woman(`C${randomUUID().slice(0, 6)}`);
    provider.delayMs = 600;
    const conversationId = await conversation(her);
    const [a, b] = await Promise.all([ask(her, conversationId, 'First question about my conditions', id()), (async () => { await new Promise((r) => setTimeout(r, 150)); return ask(her, conversationId, 'Second question about my conditions', id()); })()]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 409]);
    const refused = a.status === 409 ? a : b;
    expect(refused.body.error).toBe('ANSWER_IN_PROGRESS');
    expect(await prisma.aiMessage.count({ where: { conversationId } })).toBe(2);
    // and the same client id arriving twice at once is answered once
    const same = id();
    const [c, d] = await Promise.all([ask(her, conversationId, 'Third', same), ask(her, conversationId, 'Third', same)]);
    expect([c.status, d.status].sort((x, y) => x - y)).toEqual([200, 409]);
  });

  it('keeps the thread: an earlier question and answer are the context of the next, and the new question is not its own earlier turn', async () => {
    const her = await woman(`M${randomUUID().slice(0, 6)}`);
    const conversationId = await conversation(her);
    await ask(her, conversationId, 'What conditions have I recorded?').expect(200);
    provider.received.length = 0;
    await ask(her, conversationId, 'And the medicines?').expect(200);
    const data = provider.received[0].messages[0].content;
    expect(data).toContain('Earlier in this conversation');
    expect(data).toContain('She: What conditions have I recorded?');
    expect(data).toContain('FEMME AI: You recorded a condition.');
    expect(data).not.toContain('She: And the medicines?');
    expect(provider.received[0].messages[1].content).toContain('And the medicines?');
  });

  it('limits the questions she may ask, says when she may ask again, and counts answers that her retention choice would remove', async () => {
    const her = await woman(`Q${randomUUID().slice(0, 6)}`);
    process.env.FEMME_AI_QUESTIONS_PER_HOUR = '2';
    const conversationId = await conversation(her);
    await ask(her, conversationId).expect(200);
    await ask(her, conversationId).expect(200);
    const refused = await ask(her, conversationId).expect(429);
    expect(refused.body.error).toBe('AI_QUESTION_LIMIT_HOUR');
    const wait = Number(refused.headers['retry-after']);
    expect(wait).toBeGreaterThan(3500);
    expect(wait).toBeLessThanOrEqual(3600);
    expect(refused.body.message).toContain(`${wait} seconds`);
    // refused before anything was stored for the third
    expect(await prisma.aiMessage.count({ where: { conversationId } })).toBe(4);
    // and a different woman is not limited by hers
    const other = await woman(`P${randomUUID().slice(0, 6)}`);
    await ask(other, await conversation(other)).expect(200);
    delete process.env.FEMME_AI_QUESTIONS_PER_HOUR;
    process.env.FEMME_AI_QUESTIONS_PER_DAY = '2';
    expect((await ask(her, conversationId).expect(429)).body.error).toBe('AI_QUESTION_LIMIT_DAY');
  });

  it.each([
    ['an empty question', { question: '', clientMessageId: 'abcdefgh1234' }],
    ['a question that is too long', { question: 'x'.repeat(2001), clientMessageId: 'abcdefgh1234' }],
    ['no client message id', { question: 'What conditions have I recorded?' }],
    ['a client message id that is too short', { question: 'x', clientMessageId: 'abc' }],
    ['a client message id with odd characters', { question: 'x', clientMessageId: 'abcdefgh 1234;' }],
    ['a language that is not a code', { question: 'x', clientMessageId: 'abcdefgh1234', language: 'English' }],
  ])('refuses %s', async (_name, body) => {
    const her = await woman(`V${randomUUID().slice(0, 6)}`);
    const conversationId = await conversation(her);
    await http().post(`/ai/conversations/${conversationId}/messages`).set(her.auth).send(body).expect(400);
    expect(await prisma.aiMessage.count({ where: { conversationId } })).toBe(0);
  });

  it('falls back to her own records and still stores the answer when the model fails', async () => {
    const her = await woman(`F${randomUUID().slice(0, 6)}`);
    provider.script = () => ScriptedProvider.fail('AI_TIMEOUT');
    const conversationId = await conversation(her);
    const out = await ask(her, conversationId).expect(200);
    expect(out.body).toMatchObject({ source: 'FALLBACK', fallbackReason: 'TIMEOUT' });
    expect(out.body.answer).toContain(`Condition ${her.tag}`);
    const rows = await prisma.aiMessage.findMany({ where: { conversationId, role: 'ASSISTANT' } });
    expect(rows[0].answerSource).toBe('FALLBACK');
  });

  it('removes the messages, their links and the trace with the conversation', async () => {
    const her = await woman(`D${randomUUID().slice(0, 6)}`);
    const conversationId = await conversation(her);
    await ask(her, conversationId).expect(200);
    await http().delete(`/ai/conversations/${conversationId}`).set(her.auth).expect(200);
    expect(await prisma.aiMessage.count({ where: { conversationId } })).toBe(0);
    expect(await prisma.aiTrace.count({ where: { conversationId } })).toBe(0);
  });
});
