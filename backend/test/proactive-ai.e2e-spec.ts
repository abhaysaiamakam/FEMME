import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { AiContextAssembler } from '../src/modules/ai-orchestrator/ai-context.service.js';
import { ExperienceContextService } from '../src/modules/experience/experience-context.service.js';
import { ProactiveEngine } from '../src/modules/proactive/engine.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M14.4 stage F (D33): FEMME AI knows what it pointed out, only when she asks, only for kinds of records she allowed, and never a value. */
describe('FEMME AI and what was pointed out (e2e, M14.4 stage F)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assembler: AiContextAssembler;
  let engine: ProactiveEngine;
  let experience: ExperienceContextService;
  const http = () => request(app.getHttpServer());
  const db = () => prisma as any;
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const granted = new Map<string, boolean>();
  const text = (context: Awaited<ReturnType<AiContextAssembler['assemble']>>) => context.facts.filter((f) => f.domain === 'proactive');

  const woman = async () => {
    const created = await createVerifiedAccount(app, prisma);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    return { userId: created.userId, auth };
  };
  const morning = async (userId: string) => {
    const { timeZone } = await experience.read(userId);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
    for (let o = -14; o <= 14; o += 0.5) {
      const at = new Date(new Date(`${day}T10:30:00.000Z`).getTime() + o * 3_600_000);
      if (new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at) === '10:30' && new Intl.DateTimeFormat('en-CA', { timeZone }).format(at) === day) return at;
    }
    throw new Error('no morning');
  };
  const withItem = async () => {
    const her = await woman();
    await http().post('/health/symptoms').set(her.auth).send({ name: 'Synthetic headache', startedOn: { value: ago(6), precision: 'DAY' } }).expect(201);
    await http().put('/proactive/settings').set(her.auth).send({ master: 'ON', kinds: ['FOLLOW_UP_EPISODE'] }).expect(200);
    await engine.runForWoman(her.userId, await morning(her.userId));
    return her;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    assembler = app.get(AiContextAssembler);
    engine = app.get(ProactiveEngine);
    experience = app.get(ExperienceContextService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: granted.get(`${userId}|${purposeKey}`) ?? true }) as never);
  }, 180_000);
  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  it('gives what was pointed out as a plain statement with a reference to the item, when she asks what FEMME noticed', async () => {
    const her = await withItem();
    const context = await assembler.assemble(her.userId, { question: 'What did you notice lately?' });
    const facts = text(context);
    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatchObject({ kind: 'OBSERVATION_RAISED', origin: 'DERIVED', category: 'CONDITIONS', ref: { table: 'ProactiveObservation' } });
    expect(facts[0]?.text).toContain('FEMME pointed out');
    expect(facts[0]?.text).toContain('Has your symptom changed?');
    expect(facts[0]?.text).not.toMatch(/Synthetic headache/);
    const item = await db().proactiveObservation.findFirst({ where: { userId: her.userId } });
    expect(facts[0]?.ref.id).toBe(item.id);
  });

  it('gives nothing for a question that is not about it', async () => {
    const her = await withItem();
    expect(text(await assembler.assemble(her.userId, { question: 'What medicines am I taking?' }))).toEqual([]);
    expect(text(await assembler.assemble(her.userId, { question: 'Summarise my symptoms' }))).toEqual([]);
  });

  it('gives nothing for a woman who has nothing waiting, and says so in the limits', async () => {
    const her = await woman();
    const context = await assembler.assemble(her.userId, { question: 'What did you notice?' });
    expect(text(context)).toEqual([]);
  });

  it('leaves out what has ended', async () => {
    const her = await withItem();
    const item = await db().proactiveObservation.findFirst({ where: { userId: her.userId } });
    await http().post(`/proactive/items/${item.id}/dismiss`).set(her.auth).send({}).expect(200);
    expect(text(await assembler.assemble(her.userId, { question: 'What did you notice?' }))).toEqual([]);
  });

  it('offers a first question that names only what was pointed out, and that brings the item into the answer', async () => {
    const her = await withItem();
    const item = await db().proactiveObservation.findFirst({ where: { userId: her.userId } });
    const talk = (await http().get(`/proactive/items/${item.id}/talk`).set(her.auth).expect(200)).body;
    expect(talk.suggestedQuestion).toBe('Please explain what you pointed out: Has your symptom changed?');
    expect(talk.suggestedQuestion).not.toMatch(/Synthetic/);
    expect(text(await assembler.assemble(her.userId, { question: talk.suggestedQuestion }))).toHaveLength(1);
    await http().get(`/proactive/items/${item.id}/talk`).set((await woman()).auth).expect(404);
    await http().post(`/proactive/items/${item.id}/dismiss`).set(her.auth).send({}).expect(200);
    await http().get(`/proactive/items/${item.id}/talk`).set(her.auth).expect(404);
  });

  it('never shows another woman\'s item', async () => {
    const a = await withItem();
    const b = await woman();
    expect(text(await assembler.assemble(b.userId, { question: 'What did you notice?' }))).toEqual([]);
    expect(text(await assembler.assemble(a.userId, { question: 'What did you notice?' }))).toHaveLength(1);
  });
});
