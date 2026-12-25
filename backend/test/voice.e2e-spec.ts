import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AiInputScreenService } from '../src/modules/ai-safety/ai-input-screen.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { FakeSpeechEngine, type Transcription } from '../src/modules/voice/speech-engine.js';
import { SPEECH_ENGINE } from '../src/modules/voice/voice.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * S1 against the frozen plan (D1 to D10): the voice routes with real accounts and a real database. The speech engine is a scripted stand-in
 * (no model, no download); the audio is a real, tiny wav made here, converted by the real ffmpeg on this machine. Consent decisions are
 * stood in for. Synthetic data only.
 */
const wav = (seconds: number) => {
  const samples = 16_000 * seconds;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + samples * 2, 4); buffer.write('WAVE', 8); buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22); buffer.writeUInt32LE(16_000, 24); buffer.writeUInt32LE(32_000, 28);
  buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34); buffer.write('data', 36); buffer.writeUInt32LE(samples * 2, 40);
  return buffer;
};
const leftovers = () => readdirSync(tmpdir()).filter((name) => name.startsWith('femme-voice-'));

describe('Voice routes (e2e, S1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let heard: Transcription | (() => Promise<Transcription>) = { text: 'my period started today', language: 'en', confidence: 0.95 };
  const engine = new FakeSpeechEngine(async () => (typeof heard === 'function' ? heard() : heard));
  const decisions = new Map<string, boolean>();
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const woman = async (consent: Array<'AI_VOICE_INPUT' | 'AI_HEALTH_ASSISTANCE'> = ['AI_VOICE_INPUT', 'AI_HEALTH_ASSISTANCE']) => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    for (const purpose of consent) decisions.set(`${created.userId}|${purpose}`, true);
    return { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const send = (auth: { Authorization: string }, body: Buffer, filename = 'speech.wav') => http().post('/ai/voice/transcriptions').set(auth).attach('file', body, { filename, contentType: 'application/octet-stream' });

  beforeAll(async () => {
    app = await createTestApp((builder) => builder.overrideProvider(SPEECH_ENGINE).useValue(engine));
    prisma = app.get(PrismaService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
  }, 180_000);
  afterAll(async () => {
    await app?.close();
  });

  it('says whether a voice engine is connected, to a signed-in woman only', async () => {
    await http().get('/ai/voice/status').expect(401);
    const her = await woman([]);
    expect((await http().get('/ai/voice/status').set(her.auth).expect(200)).body).toEqual({ available: true, maxSeconds: 60 });
  });

  it('needs a login, and answers a signed-in woman with a transcript she can check, saving nothing', async () => {
    await http().post('/ai/voice/transcriptions').attach('file', wav(1), 'a.wav').expect(401);
    const her = await woman();
    const before = leftovers().length;
    heard = { text: 'I took thyroxine 50 mcg this morning and my period started on 3 March', language: 'en', confidence: 0.93 };
    const res = await send(her.auth, wav(2)).expect(200);
    expect(res.body).toMatchObject({ transcript: heard.text, language: 'en', repeat: null, seconds: 2, urgent: { matched: false } });
    expect(res.body.review.map((f: { kind: string }) => f.kind)).toEqual(expect.arrayContaining(['DOSE', 'DATE']));
    expect(leftovers().length).toBe(before); // the recording and its converted copy are gone
    expect(await (prisma as any).aiMessage.count({ where: { conversation: { userId: her.userId } } })).toBe(0);
  });

  it('is refused without the voice consent, or without text assistance consent, and the engine is never asked', async () => {
    const asked = engine.seen.length;
    for (const consent of [[], ['AI_HEALTH_ASSISTANCE'], ['AI_VOICE_INPUT']] as const) {
      const her = await woman([...consent]);
      const res = await send(her.auth, wav(1)).expect(403);
      expect(res.body.error).toBe('AI_VOICE_CONSENT_REQUIRED');
    }
    expect(engine.seen.length).toBe(asked);
  });

  it('runs the urgent-symptom check on what was heard, in the language heard, and returns the urgent guidance with the transcript', async () => {
    const her = await woman();
    const screen = vi.spyOn(app.get(AiInputScreenService), 'screen').mockResolvedValueOnce({ state: 'MATCHED', level: 'URGENT', matches: [], reasons: [], guidance: [{ key: 'g', language: 'en', title: 'Get help now', body: 'Call your local emergency number.' }], guidanceMissing: [], help: null } as never);
    heard = { text: 'I am bleeding very heavily and I feel faint', language: 'en', confidence: 0.9 };
    const res = await send(her.auth, wav(2)).expect(200);
    expect(screen).toHaveBeenCalledWith('I am bleeding very heavily and I feel faint', { language: 'en' });
    expect(res.body.urgent).toMatchObject({ matched: true, level: 'URGENT', guidance: [{ title: 'Get help now' }] });
    heard = { text: 'నాకు చాలా రక్తస్రావం అవుతోంది', language: 'te', confidence: 0.9 };
    await send(her.auth, wav(2)).expect(200);
    expect(screen).toHaveBeenLastCalledWith('నాకు చాలా రక్తస్రావం అవుతోంది', { language: 'te' });
    screen.mockRestore();
  });

  it('reads the language of what was said, including a mix and romanised speech, and asks her to repeat a quiet or empty recording', async () => {
    const her = await woman();
    heard = { text: 'मुझे 3 दिन से period आ रहे हैं and headache भी है', language: 'hi', confidence: 0.9 };
    expect(await send(her.auth, wav(2)).expect(200).then((r) => r.body)).toMatchObject({ language: 'hi', mixed: true });
    heard = { text: 'kal raat sirf 5 ghante soyi, bahut thaki hui hoon', language: 'hi', confidence: 0.9 };
    expect(await send(her.auth, wav(2)).expect(200).then((r) => r.body)).toMatchObject({ language: 'hi', romanised: true });
    heard = { text: 'mm', language: 'en', confidence: 0.2 };
    expect((await send(her.auth, wav(2)).expect(200)).body.repeat).toBe('LOW_CONFIDENCE');
    heard = { text: '  ', language: null, confidence: null };
    const empty = (await send(her.auth, wav(2)).expect(200)).body;
    expect(empty.repeat).toBe('NOTHING_HEARD');
    expect(empty.urgent.matched).toBe(false);
  });

  it('refuses what is not a recording, an empty or oversized upload and one that is too long, with plain messages and nothing left behind', async () => {
    const her = await woman();
    const before = leftovers().length;
    expect((await send(her.auth, Buffer.from('#!/bin/sh\nrm -rf /\n'.padEnd(64, ' ')), 'evil.wav').expect(422)).body.error).toBe('VOICE_AUDIO_NOT_AUDIO');
    expect((await send(her.auth, Buffer.alloc(0)).expect(422)).body.error).toMatch(/VOICE_AUDIO_|BAD/);
    await send(her.auth, Buffer.alloc(11 * 1024 * 1024, 1)).expect(413);
    expect((await send(her.auth, wav(62)).expect(422)).body.error).toBe('VOICE_AUDIO_TOO_LONG');
    await http().post('/ai/voice/transcriptions').set(her.auth).expect(400);
    expect(leftovers().length).toBe(before);
  });

  it('answers 503 and leaves no file behind when the speech engine fails or is switched off', async () => {
    const her = await woman();
    const before = leftovers().length;
    heard = async () => { throw new Error('boom'); };
    expect((await send(her.auth, wav(2)).expect(503)).body.error).toBe('VOICE_UNAVAILABLE');
    expect(leftovers().length).toBe(before);
    heard = { text: 'ok', language: 'en', confidence: 0.9 };
  });

  it('limits one account to ten recordings a minute', async () => {
    const her = await woman();
    heard = { text: 'my period started today', language: 'en', confidence: 0.9 };
    for (let i = 0; i < 10; i += 1) await send(her.auth, wav(1)).expect(200);
    const res = await send(her.auth, wav(1)).expect(429);
    expect(res.body.error).toBe('VOICE_RATE_LIMITED');
  });

  it('writes numbers only to the audit record, never audio or words', async () => {
    const her = await woman();
    heard = { text: 'secret words SENTINEL-VOICE-7731', language: 'en', confidence: 0.9 };
    await send(her.auth, wav(2)).expect(200);
    const rows = await (prisma as any).auditEvent.findMany({ where: { subjectId: her.userId, resourceType: 'VOICE_TRANSCRIPTION' } });
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain('SENTINEL');
    expect(rows[0].metadata).toMatchObject({ engine: 'fake', outcome: 'OK' });
  });

  it('turns an answer into words a phone can read aloud', async () => {
    const her = await woman();
    const res = await http().post('/ai/voice/speakable').set(her.auth).send({ text: '**You recorded** a 50 mg dose.\n- Take care' }).expect(200);
    expect(res.body).toEqual({ text: 'You recorded a 50 milligrams dose. Take care', language: 'en' });
    await http().post('/ai/voice/speakable').send({ text: 'x' }).expect(401);
    await http().post('/ai/voice/speakable').set(her.auth).send({ text: '' }).expect(400);
  });
});
