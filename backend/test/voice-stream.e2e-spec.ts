import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AI_BREAKER, AI_PROVIDER } from '../src/modules/ai-platform/ai-gateway.service.js';
import { CircuitBreaker } from '../src/modules/ai-platform/circuit-breaker.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { FakeSpeechEngine, type Transcription } from '../src/modules/voice/speech-engine.js';
import { SPEECH_ENGINE } from '../src/modules/voice/voice.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ScriptedProvider } from './helpers/scripted-provider.js';

/**
 * S1b against the frozen plan (B1 to B7): the answer as Server-Sent Events, and a spoken turn, with real accounts, a real database, a
 * scripted stand-in for the model and a scripted speech engine. Consent decisions are stood in for. Synthetic data only.
 */
const wav = (seconds: number) => {
  const samples = 16_000 * seconds;
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16_000, 24); b.writeUInt32LE(32_000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  return b;
};
type Ev = { event: string; data: Record<string, any> };
const parse = (raw: string): Ev[] =>
  raw.split('\n\n').filter(Boolean).map((block) => ({ event: /^event: (.*)$/m.exec(block)![1], data: JSON.parse(/^data: (.*)$/m.exec(block)![1]) }));
const collect = (res: any, cb: (e: Error | null, body?: string) => void) => {
  let text = '';
  res.setEncoding('utf8');
  res.on('data', (c: string) => (text += c));
  res.on('end', () => cb(null, text));
};

describe('Streamed answers and spoken turns (e2e, S1b)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const provider = new ScriptedProvider();
  let heard: Transcription = { text: 'what conditions have I recorded', language: 'en', confidence: 0.95 };
  const engine = new FakeSpeechEngine(async () => heard);
  const decisions = new Map<string, boolean>();
  const users: string[] = [];
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
  const db = () => prisma as unknown as Record<string, { create(args: { data: object }): Promise<Record<string, any>> }>;
  const id = () => `s1b-${randomUUID().slice(0, 20)}`;
  const net = () => request(app.getHttpServer());

  const good = (req: Parameters<ScriptedProvider['script']>[0]) =>
    JSON.stringify({ statements: [{ type: 'RECORD', text: 'You recorded a condition.', cites: [ScriptedProvider.tokens(req)[0]] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] });

  const woman = async (purposes = ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS', 'AI_VOICE_INPUT']) => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    await db().medicalCondition.create({ data: { userId: created.userId, ...p, name: 'Condition S1b', diagnosedOn: day('2024-05-01'), diagnosedPrecision: 'MONTH' } });
    for (const purpose of purposes) decisions.set(`${created.userId}|${purpose}`, true);
    return { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const conversation = async (her: { auth: { Authorization: string } }) => (await net().post('/ai/conversations').set(her.auth).expect(201)).body.id as string;
  const streamText = (her: { auth: { Authorization: string } }, conversationId: string, question = 'What conditions have I recorded?', clientMessageId = id()) =>
    net().post(`/ai/conversations/${conversationId}/messages/stream`).set(her.auth).send({ question, clientMessageId }).buffer(true).parse(collect as never);
  const speak = (her: { auth: { Authorization: string } }, conversationId: string, clientMessageId = id(), audio = wav(2)) =>
    net().post(`/ai/voice/conversations/${conversationId}/turns`).set(her.auth).field('clientMessageId', clientMessageId).attach('file', audio, { filename: 'a.wav', contentType: 'audio/wav' }).buffer(true).parse(collect as never);

  beforeAll(async () => {
    app = await createTestApp((builder) => builder.overrideProvider(AI_PROVIDER).useValue(provider).overrideProvider(AI_BREAKER).useValue(new CircuitBreaker(500, 1000)).overrideProvider(SPEECH_ENGINE).useValue(engine));
    prisma = app.get(PrismaService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _t: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
  }, 180_000);
  afterEach(() => {
    provider.delayMs = 0;
    provider.script = good;
    heard = { text: 'what conditions have I recorded', language: 'en', confidence: 0.95 };
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('streams a typed answer: working, then the checked answer in sentences, then done; the pieces are the stored answer exactly', async () => {
    await net().post('/ai/conversations/x/messages/stream').send({ question: 'q', clientMessageId: id() }).expect(401);
    const her = await woman();
    provider.script = good;
    const conversationId = await conversation(her);
    const clientMessageId = id();
    const res = await streamText(her, conversationId, 'What conditions have I recorded?', clientMessageId).expect(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.headers['cache-control']).toContain('no-store');
    const events = parse(res.body as string);
    expect(events[0].event).toBe('working');
    expect(events.at(-1)!.event).toBe('done');
    const sentences = events.filter((e) => e.event === 'sentence');
    expect(sentences.length).toBeGreaterThanOrEqual(1);
    const stored = (await net().post(`/ai/conversations/${conversationId}/messages`).set(her.auth).send({ question: 'What conditions have I recorded?', clientMessageId }).expect(200)).body;
    expect(stored.replayed).toBe(true); // the same question is answered once
    expect(sentences.map((e) => e.data.text).join('')).toBe(stored.answer);
    expect(events.at(-1)!.data.answer).toBe(stored.answer);
    expect(events.at(-1)!.data.messageId).toBe(stored.messageId);
    expect(provider.received.length).toBeGreaterThan(0);
  });

  it('says why in an error event when it cannot answer, and sends no sentence', async () => {
    const without = await woman([]);
    const conversationId = await conversation(without);
    const refused = parse((await streamText(without, conversationId).expect(200)).body as string);
    expect(refused.at(-1)).toMatchObject({ event: 'error', data: { statusCode: 403, error: 'AI_CONSENT_REQUIRED' } });
    expect(refused.some((e) => e.event === 'sentence')).toBe(false);
    const her = await woman();
    const stranger = parse((await streamText(her, '00000000-0000-4000-8000-000000000000').expect(200)).body as string);
    expect(stranger.at(-1)).toMatchObject({ event: 'error', data: { statusCode: 404 } });
    await net().post(`/ai/conversations/${await conversation(her)}/messages/stream`).set(her.auth).send({ question: '', clientMessageId: 'short' }).expect(400);
  });

  it('a spoken turn with clear speech: transcript, then the answer in sentences, and both messages are stored in her conversation', async () => {
    const her = await woman();
    provider.script = good;
    const conversationId = await conversation(her);
    const res = await speak(her, conversationId).expect(200);
    const events = parse(res.body as string).filter((e) => e.event !== 'working');
    expect(events[0]).toMatchObject({ event: 'transcript', data: { transcript: 'what conditions have I recorded', language: 'en', repeat: null } });
    expect(events.at(-1)!.event).toBe('done');
    expect(events.filter((e) => e.event === 'sentence').length).toBeGreaterThanOrEqual(1);
    const rows = await prisma.aiMessage.findMany({ where: { conversationId }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => r.role)).toEqual(['USER', 'ASSISTANT']);
    expect(rows[0].content).toBe('what conditions have I recorded');
  });

  it('a spoken turn with a dose stops at confirm and asks nothing; one that was not understood asks her to say it again', async () => {
    const her = await woman();
    const conversationId = await conversation(her);
    const before = provider.received.length;
    heard = { text: 'I took thyroxine 50 mcg this morning', language: 'en', confidence: 0.95 };
    const events = parse((await speak(her, conversationId).expect(200)).body as string).filter((e) => e.event !== 'working');
    expect(events.map((e) => e.event)).toEqual(['transcript', 'confirm']);
    expect(events[1].data.review.some((f: { kind: string }) => f.kind === 'DOSE')).toBe(true);
    heard = { text: '  ', language: null, confidence: null };
    const again = parse((await speak(her, conversationId).expect(200)).body as string).map((e) => e.event);
    expect(again).toContain('repeat');
    expect(provider.received.length).toBe(before);
    expect(await prisma.aiMessage.count({ where: { conversationId } })).toBe(0);
  });

  it('turns spoken number words into digits before they are read, keeping the words as heard', async () => {
    const her = await woman();
    const conversationId = await conversation(her);
    heard = { text: 'నేను ఈ ఉదయం థైరాసిన్ యాభై ఎంసిజి వేసుకున్నాను', language: 'te', confidence: 0.9 };
    const events = parse((await speak(her, conversationId).expect(200)).body as string);
    const transcript = events.find((e) => e.event === 'transcript')!.data;
    expect(transcript.transcript).toContain('50 ఎంసిజి');
    expect(transcript.heardAs).toContain('యాభై');
    expect(events.at(-1)!.event).toBe('confirm'); // a dose is shown to her first
  });

  it('is refused without the voice consent, as an error event, before anything is heard', async () => {
    const her = await woman(['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS']);
    const conversationId = await conversation(her);
    const asked = engine.seen.length;
    const events = parse((await speak(her, conversationId).expect(200)).body as string);
    expect(events.at(-1)).toMatchObject({ event: 'error', data: { statusCode: 403, error: 'AI_VOICE_CONSENT_REQUIRED' } });
    expect(engine.seen.length).toBe(asked);
    await net().post(`/ai/voice/conversations/${conversationId}/turns`).set(her.auth).field('clientMessageId', id()).expect(400);
  });

  it('a spoken turn made while the last answer is still being worked on waits for it instead of failing', async () => {
    const her = await woman();
    const conversationId = await conversation(her);
    provider.script = good;
    provider.delayMs = 700;
    const first = streamText(her, conversationId, 'What conditions have I recorded?').then((r) => r);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const second = parse((await speak(her, conversationId).expect(200)).body as string);
    await first;
    expect(second.at(-1)!.event).toBe('done');
    expect(second.some((e) => e.event === 'error')).toBe(false);
  }, 60_000);

  it('when she cuts in, nothing more is sent, the answer is kept, and a number-only record says how far it got', async () => {
    const her = await woman();
    const conversationId = await conversation(her);
    provider.script = good;
    provider.delayMs = 600;
    const server = app.getHttpServer() as http.Server;
    if (!server.listening) await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as AddressInfo).port;
    const clientMessageId = id();
    const seen: string[] = [];
    await new Promise<void>((resolve) => {
      const req = http.request({ port, method: 'POST', path: `/ai/conversations/${conversationId}/messages/stream`, headers: { ...her.auth, 'Content-Type': 'application/json' } }, (res) => {
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          seen.push(chunk);
          req.destroy(); // she cut in at the first sign of life
          resolve();
        });
      });
      req.on('error', () => undefined);
      req.end(JSON.stringify({ question: 'What conditions have I recorded?', clientMessageId }));
    });
    expect(seen.join('')).toContain('event: working');
    expect(seen.join('')).not.toContain('event: sentence');
    // the answer was still finished and stored: asking again with the same id returns it
    let stored: any = null;
    for (let i = 0; i < 40 && !stored?.replayed; i++) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      stored = (await net().post(`/ai/conversations/${conversationId}/messages`).set(her.auth).send({ question: 'What conditions have I recorded?', clientMessageId })).body;
    }
    expect(stored.replayed).toBe(true);
    const rows = await (prisma as any).auditEvent.findMany({ where: { subjectId: her.userId, resourceType: 'AI_ANSWER_STREAM' } });
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows[0].metadata).toMatchObject({ interrupted: true, released: 0, voice: false });
    expect(JSON.stringify(rows)).not.toContain('conditions');
  }, 60_000);
});
