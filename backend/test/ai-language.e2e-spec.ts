import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { AI_BREAKER, AI_PROVIDER } from '../src/modules/ai-platform/ai-gateway.service.js';
import { CircuitBreaker } from '../src/modules/ai-platform/circuit-breaker.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BACK_TRANSLATION_SYSTEM } from '../src/modules/ai-safety/ai-answer-pipeline.service.js';
import { packContentKey } from '../src/modules/ai-safety/ai-wording.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { CONTENT_PUBLISHING_SETTING } from '../src/modules/governance/content-publication.service.js';
import { CONTENT_SERVING_SETTING } from '../src/modules/governance/content-serving.guard.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ScriptedProvider } from './helpers/scripted-provider.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M13.7 (D2, D3, D6, D7): answers in the language of each message through the real assistant route, real governed language packs
 * (published, approved only, published but invalid) and a scripted stand-in for the model. All content, sources and reviewers are SYNTHETIC; every key is unique to the run's woman, which keeps other content out (the answer language is the language of her message, M13.7). No real model is called.
 */
describe('Answers in her language (e2e, M13.7)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const provider = new ScriptedProvider();
  const staff = new Map<string, TestStaff>();
  const users: string[] = [];
  const decisions = new Map<string, boolean>();
  const saved = [process.env[CONTENT_PUBLISHING_SETTING], process.env[CONTENT_SERVING_SETTING]];
  const http = () => request(app.getHttpServer());
  const as = (name: string) => staffBearer(staff.get(name)!.token);
  const BASE = '/staff/governance';
  const reason = 'M13.7 e2e synthetic change';
  const DUE = '2027-12-08';
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
  type Create = { create(args: { data: object }): Promise<Record<string, any>> };
  const db = () => prisma as unknown as Record<string, Create>;

  const DRAFTS = join(import.meta.dirname, '../language-packs/draft');

  const pack = async (language: string, body: string, publish: boolean) => {
    const assessment = { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic applicability', nextAssessmentDue: DUE };
    const sourceId = (await http().post(`${BASE}/evidence-sources`).set(as('author')).send({ type: 'CLINICAL_GUIDELINE', title: 'Synthetic guideline', publisher: 'Synthetic Publisher', publicationYear: 2024, reason, assessment }).expect(201)).body.id as string;
    const item = (await http().post(`${BASE}/content`).set(as('author')).send({ key: packContentKey(language), language, contentClass: 'GENERAL_EDUCATION', healthDomain: 'general-womens-health', specialty: 'general-practice', title: `Synthetic language pack ${language}`, body, evidenceSourceIds: [sourceId], reason }).expect(201)).body;
    const path = `${BASE}/content/${item.id}/versions/${item.versions[0].id}`;
    await http().post(`${path}/submit`).set(as('author')).send({ reason }).expect(200);
    // a reviewer who has not said they read the text in its language cannot approve it (M13.7 D4); one who names another language cannot either
    for (const languageRead of [undefined, language === 'hi' ? 'te' : 'hi']) {
      const refused = await http().post(`${path}/approve`).set(as('reviewer')).send({ reviewRound: 1, nextReviewDueOn: DUE, reason, ...(languageRead ? { languageRead } : {}) }).expect(409);
      expect(refused.body.error ?? refused.body.code).toBe('CONTENT_REVIEWER_LANGUAGE_REQUIRED');
    }
    await http().post(`${path}/approve`).set(as('reviewer')).send({ reviewRound: 1, nextReviewDueOn: DUE, reason, languageRead: language }).expect(200);
    if (publish) await http().post(`${path}/publish`).set(as('reviewer')).send({ reason }).expect(200);
  };

  type Her = { userId: string; auth: { Authorization: string }; slug: string; conversationId: string };
  const woman = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const slug = `zzcond${randomUUID().replace(/-/g, '').slice(0, 8)}`;
    await db().medicalCondition.create({ data: { userId: created.userId, ...p, name: slug.toUpperCase(), diagnosedOn: new Date('2024-05-01T00:00:00Z'), diagnosedPrecision: 'MONTH' } });
    for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS']) decisions.set(`${created.userId}|${purpose}`, true);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    const conversationId = (await http().post('/ai/conversations').set(auth).expect(201)).body.id as string;
    return { userId: created.userId, slug, auth, conversationId };
  };
  const ask = (her: Her, question: string) => http().post(`/ai/conversations/${her.conversationId}/messages`).set(her.auth).send({ question, clientMessageId: `m137-${randomUUID().slice(0, 18)}` }).expect(200);

  /** The calls that wrote an answer (the reader that looks for something to record is another call, M13.5). */
  const answering = () => provider.received.filter((req) => req.messages[0]?.content.startsWith('FEMME-DATA-START') || req.system === BACK_TRANSLATION_SYSTEM);
  const NATIVE = (slug: string) => `आपके रिकॉर्ड में ${slug.toUpperCase()} दर्ज है।`;
  const GLOSS = (slug: string) => `You recorded ${slug.toUpperCase()}.`;
  let disagree = false;
  /** A stand-in model that answers in Hindi with an English gloss, and, asked to translate, translates honestly (or, when told, wrongly). */
  const hindi = (req: Parameters<ScriptedProvider['script']>[0]) => {
    if (req.system === BACK_TRANSLATION_SYSTEM) return disagree ? 'Your thyroid result is high.' : GLOSS(/([A-Z]{6}[A-Z0-9]{8})/.exec(req.messages[0].content)![1]);
    const slug = /Condition: '([A-Z0-9]+)'/.exec(req.messages[0].content)![1].toLowerCase();
    return JSON.stringify({ statements: [{ type: 'RECORD', text: NATIVE(slug), gloss: GLOSS(slug), cites: [ScriptedProvider.tokens(req)[0]] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] });
  };

  beforeAll(async () => {
    process.env[CONTENT_PUBLISHING_SETTING] = 'enabled';
    process.env[CONTENT_SERVING_SETTING] = 'enabled';
    app = await createTestApp((builder) => builder.overrideProvider(AI_PROVIDER).useValue(provider).overrideProvider(AI_BREAKER).useValue(new CircuitBreaker(500, 1000)));
    prisma = app.get(PrismaService);
    for (const name of ['author', 'reviewer']) staff.set(name, await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], `m137-${name}`));
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
    // Hindi: published and valid. Telugu: approved but not published. Kannada: published, but the pack is not valid (a string is missing).
    await pack('hi', readFileSync(join(DRAFTS, 'hi.json'), 'utf8'), true);
    await pack('te', readFileSync(join(DRAFTS, 'te.json'), 'utf8'), false);
    const broken = JSON.parse(readFileSync(join(DRAFTS, 'kn.json'), 'utf8')) as { strings: Record<string, string> };
    delete broken.strings.standing;
    await pack('kn', JSON.stringify(broken), true);
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    for (const [name, value] of [[CONTENT_PUBLISHING_SETTING, saved[0]], [CONTENT_SERVING_SETTING, saved[1]]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await removeTestStaff(prisma);
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('answers in Hindi when she writes in Hindi, asks the model to translate it back, and shows no English gloss', async () => {
    const her = await woman();
    provider.received.length = 0;
    provider.script = hindi;
    disagree = false;
    const out = await ask(her, `मेरे ${her.slug} के बारे में बताइए`);
    expect(out.body.source).toBe('MODEL');
    expect(out.body.answer).toContain(NATIVE(her.slug));
    expect(out.body.answer).not.toContain('You recorded');
    expect(out.body.answer).toContain('कृपया अपने रिकॉर्ड के बारे में किसी स्वास्थ्य विशेषज्ञ से बात करें।');
    expect(answering().map((req) => req.system === BACK_TRANSLATION_SYSTEM)).toEqual([false, true]);
    expect(answering()[0].system).toContain('Hindi');
  });

  it('switches back to English in the next message of the same conversation, with the English prompt and wording', async () => {
    const her = await woman();
    provider.script = hindi;
    await ask(her, `मेरे ${her.slug} के बारे में बताइए`);
    provider.received.length = 0;
    provider.script = (req) => JSON.stringify({ statements: [{ type: 'RECORD', text: `You recorded ${/Condition: '([A-Z0-9]+)'/.exec(req.messages[0].content)![1]}.`, cites: [ScriptedProvider.tokens(req)[0]] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] });
    const out = await ask(her, `What did I record about ${her.slug}?`);
    expect(out.body.source).toBe('MODEL');
    expect(out.body.answer).toContain('Please talk to a healthcare professional');
    expect(answering()).toHaveLength(1);
    expect(answering()[0].system).not.toContain('Hindi');
  });

  it('answers a romanised question in the script of her language, and says why', async () => {
    const her = await woman();
    provider.script = hindi;
    disagree = false;
    const out = await ask(her, `mujhe bahut dard ho raha hai aur mera ${her.slug} kya hai`);
    expect(out.body.source).toBe('MODEL');
    expect(out.body.answer).toContain('आपने अंग्रेज़ी अक्षरों में लिखा है');
    expect(out.body.answer).toContain(NATIVE(her.slug));
  });

  it('answers from her own records in her language when the translation back disagrees with the gloss', async () => {
    const her = await woman();
    provider.script = hindi;
    disagree = true;
    const out = await ask(her, `मेरे ${her.slug} के बारे में बताइए`);
    expect(out.body).toMatchObject({ source: 'FALLBACK', fallbackReason: 'GUARD_REJECTED' });
    expect(out.body.answer).not.toContain(NATIVE(her.slug));
    expect(out.body.answer).toContain(her.slug.toUpperCase());
    disagree = false;
  });

  it('does not answer in a language whose pack is only approved, or published but invalid: no model call, a notice, and her records in English', async () => {
    const her = await woman();
    for (const question of [`నా ${her.slug} గురించి చెప్పండి`, `ನನ್ನ ${her.slug} ಬಗ್ಗೆ ಹೇಳಿ`]) {
      provider.received.length = 0;
      provider.script = hindi;
      const out = await ask(her, question);
      expect(answering()).toHaveLength(0);
      expect(out.body).toMatchObject({ source: 'FIXED', fallbackReason: 'LANGUAGE_NOT_READY' });
      expect(out.body.answer).toContain('FEMME AI cannot yet answer in the language you wrote in');
      expect(out.body.answer).toContain(her.slug.toUpperCase());
    }
  });

  it('does not answer in a language it does not offer, and says which it does: no model call and nothing of hers', async () => {
    const her = await woman();
    provider.received.length = 0;
    const out = await ask(her, `எனக்கு ${her.slug} பற்றி சொல்லுங்கள்`);
    expect(answering()).toHaveLength(0);
    expect(out.body).toMatchObject({ source: 'FIXED', fallbackReason: 'LANGUAGE_UNSUPPORTED' });
    expect(out.body.answer).toContain('English, Telugu, Hindi and Kannada');
    expect(out.body.answer).not.toContain(her.slug.toUpperCase());
  });

  it('ignores a language in the request: only her message decides', async () => {
    const her = await woman();
    provider.received.length = 0;
    provider.script = hindi;
    const out = await http().post(`/ai/conversations/${her.conversationId}/messages`).set(her.auth).send({ question: `What did I record about ${her.slug}?`, clientMessageId: `m137-${randomUUID().slice(0, 18)}`, language: 'hi' }).expect(200);
    expect(answering().every((req) => !req.system.includes('Hindi'))).toBe(true);
    expect(out.body.answer).not.toContain('कृपया');
  });
});
