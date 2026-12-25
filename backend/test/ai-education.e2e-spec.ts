import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { AI_BREAKER, AI_PROVIDER } from '../src/modules/ai-platform/ai-gateway.service.js';
import { CircuitBreaker } from '../src/modules/ai-platform/circuit-breaker.js';
import { CARE_CODES } from '../src/modules/ai-safety/ai-answer-codes.js';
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
 * M13.4 stage B (D7, D8, D24; AC5): reviewed explanations through the real assistant route, real governed content (draft, approved and
 * published states) and a scripted stand-in for the model. All content, sources and reviewers are SYNTHETIC; every key is unique to the run's woman, which keeps other content out (the answer language is the language of her message, M13.7). No real model is called.
 */
describe('Reviewed explanations in answers (e2e, M13.4 stage B)', () => {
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
  const reason = 'M13.4 e2e synthetic change';
  const DUE = '2027-12-08';
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
  type Create = { create(args: { data: object }): Promise<Record<string, any>> };
  const db = () => prisma as unknown as Record<string, Create>;

  const content = async (key: string, title: string, body: string, publish: boolean) => {
    const assessment = { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic applicability', nextAssessmentDue: DUE };
    const sourceId = (await http().post(`${BASE}/evidence-sources`).set(as('author')).send({ type: 'CLINICAL_GUIDELINE', title: 'Synthetic guideline', publisher: 'Synthetic Publisher', publicationYear: 2024, reason, assessment }).expect(201)).body.id as string;
    const item = (await http().post(`${BASE}/content`).set(as('author')).send({ key, language: 'en', contentClass: 'GENERAL_EDUCATION', healthDomain: 'general-womens-health', specialty: 'general-practice', title, body, evidenceSourceIds: [sourceId], reason }).expect(201)).body;
    const path = `${BASE}/content/${item.id}/versions/${item.versions[0].id}`;
    await http().post(`${path}/submit`).set(as('author')).send({ reason }).expect(200);
    await http().post(`${path}/approve`).set(as('reviewer')).send({ reviewRound: 1, nextReviewDueOn: DUE, reason }).expect(200);
    if (publish) await http().post(`${path}/publish`).set(as('reviewer')).send({ reason }).expect(200);
  };

  type Her = { userId: string; auth: { Authorization: string }; slug: string };
  const woman = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const slug = `zzcond${randomUUID().replace(/-/g, '').slice(0, 8)}`;
    const condition = await db().medicalCondition.create({ data: { userId: created.userId, ...p, name: slug.toUpperCase(), diagnosedOn: new Date('2024-05-01T00:00:00Z'), diagnosedPrecision: 'MONTH' } });
    await db().medication.create({ data: { userId: created.userId, ...p, name: `Medicine ${slug}`, conditionId: condition.id } });
    for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS']) decisions.set(`${created.userId}|${purpose}`, true);
    return { userId: created.userId, slug, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const ask = async (her: Her, question: string) => {
    const conversationId = (await http().post('/ai/conversations').set(her.auth).expect(201)).body.id as string;
    return http().post(`/ai/conversations/${conversationId}/messages`).set(her.auth).send({ question, clientMessageId: `m134-${randomUUID().slice(0, 18)}`}).expect(200);
  };
  /** A stand-in model that names the first explanation on offer, and otherwise says it has none. */
  const naming = (req: Parameters<ScriptedProvider['script']>[0]) => {
    const offered = /^\[(E\d+)\]/m.exec(req.messages[0].content)?.[1];
    return JSON.stringify({ statements: [offered ? { type: 'EDUCATION', id: offered } : { type: 'LIMIT', code: 'NO_REVIEWED_EXPLANATION' }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] });
  };

  beforeAll(async () => {
    process.env[CONTENT_PUBLISHING_SETTING] = 'enabled';
    process.env[CONTENT_SERVING_SETTING] = 'enabled';
    app = await createTestApp((builder) => builder.overrideProvider(AI_PROVIDER).useValue(provider).overrideProvider(AI_BREAKER).useValue(new CircuitBreaker(500, 1000)));
    prisma = app.get(PrismaService);
    for (const name of ['author', 'reviewer']) staff.set(name, await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], `m134-${name}`));
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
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

  it('says it has no reviewed explanation while none is published, and an approved-but-unpublished one is not offered', async () => {
    const her = await woman();
    await content(`education-${her.slug}`, 'Synthetic explanation', 'Synthetic reviewed text.', false);
    provider.received.length = 0;
    provider.script = naming;
    const out = await ask(her, `Explain ${her.slug}`);
    expect(provider.received[0].messages[0].content).toMatch(/Reviewed explanations you may show[^\n]*\n\(none\)/);
    expect(out.body.answer).toContain('FEMME AI has no reviewed explanation of this yet.');
    expect(out.body.education).toEqual([]);
  });

  it('shows the published reviewed text verbatim with its review label and sources, chosen by id, and records the key only', async () => {
    const her = await woman();
    await content(`education-${her.slug}`, 'Synthetic explanation', 'Synthetic reviewed text of the library.', true);
    provider.received.length = 0;
    provider.script = naming;
    const out = await ask(her, `Explain ${her.slug}`);
    const data = provider.received[0].messages[0].content;
    expect(data).toContain('[E1] Synthetic explanation');
    expect(data).not.toContain('Synthetic reviewed text of the library.');
    expect(data).not.toContain(`education-${her.slug}`);
    expect(out.body.source).toBe('MODEL');
    expect(out.body.answer).toContain('Synthetic explanation\nSynthetic reviewed text of the library.\nReviewed content, last reviewed');
    expect(out.body.answer).toContain('Sources: Synthetic guideline (Synthetic Publisher).');
    expect(out.body.education).toEqual([{ key: `education-${her.slug}`, title: 'Synthetic explanation', lastReviewedOn: expect.any(String) }]);
    const trace = await prisma.aiTrace.findFirstOrThrow({ where: { userId: her.userId } });
    expect(trace.education).toEqual([`education-${her.slug}`]);
    expect(JSON.stringify(trace)).not.toContain('Synthetic reviewed text');
    // a retry returns the stored answer and still names the content
    const again = await http().post(`/ai/conversations/${(await prisma.aiMessage.findFirstOrThrow({ where: { userId: her.userId } })).conversationId}/messages`).set(her.auth).send({ question: 'x', clientMessageId: (await prisma.aiMessage.findFirstOrThrow({ where: { userId: her.userId, role: 'USER' } })).clientMessageId!}).expect(200);
    expect(again.body).toMatchObject({ replayed: true, education: [{ key: `education-${her.slug}` }] });
  });

  it('shows the library\'s text, and nothing the model wrote, when the model tries to explain in its own words', async () => {
    const her = await woman();
    await content(`education-${her.slug}`, 'Synthetic explanation', 'Synthetic reviewed text of the library.', true);
    provider.script = () => JSON.stringify({ statements: [{ type: 'CARE', text: 'It means you have thyroid disease and can stop your pills.' }] });
    const out = await ask(her, `Explain ${her.slug}`);
    expect(out.body).toMatchObject({ source: 'FALLBACK', fallbackReason: 'GUARD_REJECTED' });
    expect(out.body.answer).not.toMatch(/thyroid disease|stop your pills/);
    expect(out.body.answer).toContain('Synthetic reviewed text of the library.');
  });

  it('always points to the prescriber when she asks about her medicines, whatever the model said', async () => {
    const her = await woman();
    provider.script = (req) => JSON.stringify({ statements: [{ type: 'RECORD', text: 'You entered a medicine.', cites: [ScriptedProvider.tokens(req)[0]] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] });
    const out = await ask(her, 'What medicine do I take?');
    expect(out.body.source).toBe('MODEL');
    expect(out.body.answer.split(CARE_CODES.ASK_PRESCRIBER)).toHaveLength(2);
    provider.script = () => ScriptedProvider.fail();
    const fallback = await ask(her, 'What medicine do I take?');
    expect(fallback.body.source).toBe('FALLBACK');
    expect(fallback.body.answer).toContain(CARE_CODES.ASK_PRESCRIBER);
  });
});
