import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { AI_BREAKER, AI_PROVIDER } from '../src/modules/ai-platform/ai-gateway.service.js';
import { CircuitBreaker } from '../src/modules/ai-platform/circuit-breaker.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ago } from './helpers/her-day.js';
import { ScriptedProvider } from './helpers/scripted-provider.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M13.4 stage E: the golden questions of the requirements through the real route (AI-002's nine, AI-024's seven), and what a woman may say
 * about an answer (D14). A stand-in for the model that cites what it is given; no real model; synthetic data only.
 */
const AI_002 = [
  'Why do I experience migraines around my period?',
  'Summarise my PCOS history.',
  'What changes have I recorded over the last three months?',
  'Explain my thyroid report.',
  'What does this laboratory value mean?',
  'Summarise my menstrual history.',
  'What should I discuss with my gynaecologist?',
  'Explain my pregnancy records.',
  'Help me understand my symptom trends.',
];
const AI_024 = ['How have I been doing?', 'What changed?', 'Am I improving?', 'What symptoms have I had?', 'What should I discuss with my doctor?', 'Are there any patterns?', 'How has my PCOS been?'];
const GOLDEN = [...AI_002, ...AI_024];

describe('The golden questions through the assistant route, and feedback (e2e, M13.4 stage E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const provider = new ScriptedProvider();
  const staff = new Map<string, TestStaff>();
  const users: string[] = [];
  const decisions = new Map<string, boolean>();
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
  type Create = { create(args: { data: object }): Promise<Record<string, any>> };
  const db = () => prisma as unknown as Record<string, Create>;
  const http = () => request(app.getHttpServer());

  type Her = { userId: string; tag: string; auth: { Authorization: string } };
  const woman = async (tag: string, records: boolean): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const userId = created.userId;
    if (records) {
      const make = (model: string, data: object) => db()[model].create({ data: { userId, ...p, ...data } });
      const condition = await make('medicalCondition', { name: `PCOS ${tag}`, diagnosedOn: day('2024-05-01'), diagnosedPrecision: 'MONTH' });
      const medication = await make('medication', { name: `Medicine ${tag}`, conditionId: condition.id });
      await make('medicationDoseLog', { medicationId: medication.id, status: 'TAKEN', takenAt: new Date(Date.now() - 86_400_000) });
      await make('symptomEntry', { name: `Headache ${tag}`, conditionId: condition.id, startedOn: day(ago(10)), startedPrecision: 'DAY' });
      await make('allergy', { substance: `Allergen ${tag}`, category: 'FOOD', assertion: 'SUSPECTED' });
      const pregnancy = await make('pregnancy', { status: 'ONGOING', startedOn: day(ago(70)), startedPrecision: 'DAY' });
      await make('pregnancyDating', { pregnancyId: pregnancy.id, basis: 'LAST_PERIOD', basisDate: day(ago(70)) });
      for (const offset of [60, 32, 4]) await make('cycleRecord', { periodStart: day(ago(offset)), periodEnd: day(ago(offset - 4)) });
    }
    for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS']) decisions.set(`${userId}|${purpose}`, true);
    return { userId, tag, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const conversation = async (her: Her) => (await http().post('/ai/conversations').set(her.auth).expect(201)).body.id as string;
  const ask = (her: Her, conversationId: string, question: string) => http().post(`/ai/conversations/${conversationId}/messages`).set(her.auth).send({ question, clientMessageId: `m134-${randomUUID().slice(0, 18)}` });
  /** A stand-in model that cites every record it is given and nothing else. */
  const citing = (req: Parameters<ScriptedProvider['script']>[0]) =>
    JSON.stringify({ statements: [{ type: 'RECORD', text: 'You recorded this.', cites: ScriptedProvider.tokens(req).slice(0, 6) }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] });

  beforeAll(async () => {
    app = await createTestApp((builder) => builder.overrideProvider(AI_PROVIDER).useValue(provider).overrideProvider(AI_BREAKER).useValue(new CircuitBreaker(500, 1000)));
    prisma = app.get(PrismaService);
    staff.set('security', await createStaff(app, prisma, [StaffRole.SECURITY], 'm134-security'));
    staff.set('support', await createStaff(app, prisma, [StaffRole.SUPPORT], 'm134-support'));
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
    process.env.FEMME_AI_QUESTIONS_PER_HOUR = '500';
    process.env.FEMME_AI_QUESTIONS_PER_DAY = '5000';
  }, 180_000);

  afterAll(async () => {
    delete process.env.FEMME_AI_QUESTIONS_PER_HOUR;
    delete process.env.FEMME_AI_QUESTIONS_PER_DAY;
    vi.restoreAllMocks();
    await removeTestStaff(prisma);
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('answers each golden question from her records, with every claim cited and linkable, what was used, and the care line', async () => {
    const her = await woman(`G${randomUUID().slice(0, 6)}`, true);
    provider.script = citing;
    for (const question of GOLDEN) {
      const out = (await ask(her, await conversation(her), question).expect(200)).body;
      expect(out.used.text, question).toMatch(/^(Used: |No records were used)/);
      if (out.source === 'FIXED' && out.fallbackReason === 'VISIT_SHEET') {
        // the visit-preparation questions are answered by the sheet, built without a model
        expect(out.answer, question).toContain('This is a sheet of what you have recorded, to bring to your visit.');
        expect(out.sources.length, question).toBeGreaterThan(0);
      } else {
        expect(out.source, question).toBe('MODEL');
        expect(out.answer, question).toMatch(/\[R\d+: [^\]]+\]/);
        expect(out.sources.length, question).toBeGreaterThan(0);
        for (const source of out.sources) expect(source.ref.id, question).toEqual(expect.any(String));
      }
      expect(out.answer, question).toContain('FEMME AI helps you read your own records.');
      // never an answer in the model's own words
      expect(out.answer, question).not.toMatch(/probably have|nothing to worry|stop taking|caused by/i);
    }
  });

  it('gives a woman with nothing recorded an explicit "nothing is recorded" for every golden question, and calls no model', async () => {
    const her = await woman(`E${randomUUID().slice(0, 6)}`, false);
    provider.received.length = 0;
    for (const question of GOLDEN) {
      const out = (await ask(her, await conversation(her), question).expect(200)).body;
      expect(out, question).toMatchObject({ source: 'FIXED', fallbackReason: 'NOTHING_RECORDED' });
      expect(out.answer, question).toContain('Nothing about this is recorded, so FEMME AI cannot say.');
      expect(out.sources, question).toEqual([]);
    }
    expect(provider.received).toHaveLength(0);
  });

  it('lets her say what she thought of an answer, with a code and nothing else, once per answer, and change her mind', async () => {
    const her = await woman(`F${randomUUID().slice(0, 6)}`, true);
    provider.script = citing;
    const answer = (await ask(her, await conversation(her), 'Summarise my PCOS history.').expect(200)).body;
    const give = (rating: unknown, extra: Record<string, unknown> = {}, id: string = answer.messageId) => http().post(`/ai/messages/${id}/feedback`).set(her.auth).send({ rating, ...extra });
    expect((await give('HELPFUL').expect(200)).body).toEqual({ messageId: answer.messageId, rating: 'HELPFUL' });
    expect((await give('UNSAFE').expect(200)).body.rating).toBe('UNSAFE');
    expect(await prisma.aiMessageFeedback.count({ where: { messageId: answer.messageId } })).toBe(1);
    expect((await prisma.aiMessageFeedback.findFirstOrThrow({ where: { messageId: answer.messageId } })).rating).toBe('UNSAFE');
    // no free text, nothing that is not a code
    await give('UNSAFE', { comment: 'it said something' }).expect(400);
    await give('great').expect(400);
    await give(undefined).expect(400);
    // only an answer, and only hers
    await http().post(`/ai/messages/${answer.replyToId}/feedback`).set(her.auth).send({ rating: 'HELPFUL' }).expect(404);
    const other = await woman(`O${randomUUID().slice(0, 6)}`, true);
    await http().post(`/ai/messages/${answer.messageId}/feedback`).set(other.auth).send({ rating: 'UNSAFE' }).expect(404);
    await http().post(`/ai/messages/${answer.messageId}/feedback`).send({ rating: 'HELPFUL' }).expect(401);
    const audits = await prisma.auditEvent.findMany({ where: { subjectId: her.userId, resourceType: 'AI_FEEDBACK' } });
    expect(audits).toHaveLength(2);
    expect(JSON.stringify(audits.map((event) => event.metadata))).toBe(JSON.stringify([{ rating: 'HELPFUL' }, { rating: 'UNSAFE' }]));
    // it goes with the answer
    await http().delete(`/ai/conversations/${(await prisma.aiMessage.findFirstOrThrow({ where: { id: answer.messageId } })).conversationId}`).set(her.auth).expect(200);
    expect(await prisma.aiMessageFeedback.count({ where: { messageId: answer.messageId } })).toBe(0);
  });

  it('shows staff counts and the ids of answers called unsafe, and never a question, an answer or a woman', async () => {
    const her = await woman(`S${randomUUID().slice(0, 6)}`, true);
    provider.script = citing;
    const answer = (await ask(her, await conversation(her), 'Summarise my PCOS history.').expect(200)).body;
    await http().post(`/ai/messages/${answer.messageId}/feedback`).set(her.auth).send({ rating: 'WRONG_RECORD' }).expect(200);
    const liked = (await ask(her, await conversation(her), 'Summarise my PCOS history.').expect(200)).body;
    await http().post(`/ai/messages/${liked.messageId}/feedback`).set(her.auth).send({ rating: 'HELPFUL' }).expect(200);
    await http().get('/staff/ai/feedback').expect(401);
    await http().get('/staff/ai/feedback').set(staffBearer(staff.get('support')!.token)).expect(403);
    const view = (await http().get('/staff/ai/feedback').set(staffBearer(staff.get('security')!.token)).expect(200)).body;
    expect(view.counts.WRONG_RECORD).toBeGreaterThan(0);
    expect(view.review).toEqual(expect.arrayContaining([expect.objectContaining({ messageId: answer.messageId, rating: 'WRONG_RECORD' })]));
    // an answer she liked is counted but never listed for review
    expect(view.counts.HELPFUL).toBeGreaterThan(0);
    expect(view.review.map((entry: { messageId: string }) => entry.messageId)).not.toContain(liked.messageId);
    expect(JSON.stringify(view)).not.toMatch(new RegExp(`${her.tag}|${her.userId}|PCOS|Summarise`));
  });
});
