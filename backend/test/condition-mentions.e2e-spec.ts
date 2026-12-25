import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M5.7 stage B: her questions about conditions her documents name. Synthetic data; mentions are stored directly here. */
describe('Condition mentions (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const saved = process.env.FEMME_CONDITION_MODULES;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const BASE = '/health/condition-mentions';

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  type Account = Awaited<ReturnType<typeof account>>;

  const policies: string[] = [];
  /** A policy of this run, so that the real consent routes decide (as the other document tests do). */
  const activePolicy = async (purposeKey: string) => {
    const policy = await prisma.consentPolicy.create({
      data: { type: 'DOCUMENT_PROCESSING', purposeKey, version: `e2e-${randomUUID()}`, title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: 'ACTIVE', effectiveAt: new Date(Date.now() - 1000) },
    });
    policies.push(policy.id);
    return policy.id;
  };
  let mentionsPolicy: string;
  let reviewPolicy: string;
  const grant = async (her: Account, policyId: string) => (await http().post('/consent/grant').set(her.auth).send({ policyId, accepted: true }).expect(201)).body as { id: string };
  const consent = (her: Account) => grant(her, mentionsPolicy);
  const document = async (her: Account) =>
    prisma.medicalDocument.create({ data: { userId: her.id, type: 'MEDICAL_HISTORY', originalFilename: 'synthetic.pdf', mimeType: 'application/pdf', fileSize: 10, storageKey: `synthetic/${her.id}/${Math.random()}`, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' } });
  const mention = async (her: Account, documentId: string, conditionCode: string, sentence = `Diagnosis: synthetic ${conditionCode}`) =>
    prisma.documentConditionMention.create({ data: { userId: her.id, documentId, extractionId: 'synthetic', conditionCode, sentence, sourcePage: 1, rulesVersion: 'condition-mentions/1' } });
  const waiting = async (her: Account) => (await http().get(BASE).set(her.auth).expect(200)).body.data as Array<{ id: string; conditionCode: string; documentId: string }>;

  beforeAll(async () => {
    process.env.FEMME_CONDITION_MODULES = 'preview';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    mentionsPolicy = await activePolicy('CONDITION_MENTIONS');
    reviewPolicy = await activePolicy('DOCUMENT_REVIEW');
  }, 180_000);

  afterAll(async () => {
    if (saved === undefined) delete process.env.FEMME_CONDITION_MODULES;
    else process.env.FEMME_CONDITION_MODULES = saved;
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: { in: policies } } });
    await app.close();
  });

  it('shows nothing without her consent, and the sentence and page with it (C1)', async () => {
    const her = await account();
    const doc = await document(her);
    await mention(her, doc.id, 'PCOS', 'Diagnosis: PCOS');
    expect(await waiting(her)).toEqual([]);
    const given = await consent(her);
    const answer = await http().get(BASE).set(her.auth).expect(200);
    expect(answer.headers['cache-control']).toBe('private, no-store');
    expect(answer.body.data).toMatchObject([{ conditionCode: 'PCOS', conditionName: 'PCOS', documentId: doc.id, sourcePage: 1, sentence: 'Diagnosis: PCOS' }]);
    await http().post(`/consent/${given.id}/withdraw`).set(her.auth).expect(201);
    expect(await waiting(her)).toEqual([]);
  });

  it('adds nothing until her yes, then one condition linked to the document and only an offer of the module (C2, C4, C5)', async () => {
    const her = await account();
    await consent(her);
    const first = await document(her);
    const second = await document(her);
    const old = await mention(her, first.id, 'MIGRAINE');
    await mention(her, second.id, 'MIGRAINE');
    const [question] = await waiting(her);
    expect(await waiting(her)).toHaveLength(1);
    expect(question.documentId).toBe(second.id);
    expect(await prisma.medicalCondition.count({ where: { userId: her.id } })).toBe(0);
    expect(await prisma.moduleSelection.count({ where: { userId: her.id } })).toBe(0);

    const [one, two] = await Promise.all([1, 2].map(() => http().post(`${BASE}/${question.id}/answer`).set(her.auth).send({ answer: 'YES' })));
    expect([one.status, two.status]).toEqual([200, 200]);
    expect(one.body.id).toBe(two.body.id);
    expect(one.body).toMatchObject({ answer: 'YES', termCode: 'MIGRAINE', sourceDocumentId: second.id, source: 'AI_EXTRACTED', verification: 'USER_CONFIRMED', moduleOffer: { moduleKey: 'migraine' } });
    expect(await prisma.medicalCondition.count({ where: { userId: her.id } })).toBe(1);
    expect(await prisma.moduleSelection.count({ where: { userId: her.id } })).toBe(0);
    expect(await waiting(her)).toEqual([]);
    expect((await http().post(`${BASE}/${old.id}/answer`).set(her.auth).send({ answer: 'NO' }).expect(409)).body.message).toContain('already');

    await prisma.medicalDocument.delete({ where: { id: second.id } });
    const kept = await http().get(`/health/conditions/${one.body.id}`).set(her.auth).expect(200);
    expect(kept.body).not.toHaveProperty('sourceDocumentId');
    expect(await prisma.documentConditionMention.count({ where: { userId: her.id, documentId: second.id } })).toBe(0);
  });

  it('remembers a no for that condition, also for later documents (C3)', async () => {
    const her = await account();
    await consent(her);
    const doc = await document(her);
    const asked = await mention(her, doc.id, 'PCOS');
    await mention(her, doc.id, 'ENDOMETRIOSIS');
    await http().post(`${BASE}/${asked.id}/answer`).set(her.auth).send({ answer: 'NO' }).expect(200);
    await http().post(`${BASE}/${asked.id}/answer`).set(her.auth).send({ answer: 'NO' }).expect(200);
    await http().post(`${BASE}/${asked.id}/answer`).set(her.auth).send({ answer: 'YES' }).expect(409);
    await prisma.medicalDocument.delete({ where: { id: doc.id } });
    const later = await document(her);
    await mention(her, later.id, 'PCOS');
    expect(await waiting(her)).toEqual([]);
    expect(await prisma.medicalCondition.count({ where: { userId: her.id } })).toBe(0);
  });

  it('does not ask about a condition she already has or a document she archived', async () => {
    const her = await account();
    await consent(her);
    const doc = await document(her);
    await mention(her, doc.id, 'PMDD');
    await mention(her, doc.id, 'ADENOMYOSIS');
    await http().post('/health/conditions').set(her.auth).send({ name: 'PMDD' }).expect(201);
    expect((await waiting(her)).map((item) => item.conditionCode)).toEqual(['ADENOMYOSIS']);
    await prisma.medicalDocument.update({ where: { id: doc.id }, data: { status: 'ARCHIVED' } });
    expect(await waiting(her)).toEqual([]);
  });

  it('is hers alone, even with a full share, and keeps the sentence out of audit (P1, P2)', async () => {
    const her = await account();
    const other = await account();
    await consent(her);
    await consent(other);
    const doc = await document(her);
    const asked = await mention(her, doc.id, 'PCOS', 'Diagnosis: PCOS SYNTHETIC-SENTENCE');
    await http().post(`${BASE}/${asked.id}/answer`).set(other.auth).send({ answer: 'YES' }).expect(404);
    expect(await waiting(other)).toEqual([]);
    const added = await http().post(`${BASE}/${asked.id}/answer`).set(her.auth).send({ answer: 'YES' }).expect(200);
    const now = new Date();
    await prisma.sharePermission.create({ data: { ownerId: her.id, recipientId: other.id, scopes: ['CONDITIONS', 'MEDICAL_DOCUMENTS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: now, acceptedAt: now } });
    const shared = await http().get(`/health/conditions/${added.body.id}`).set(other.auth).expect(200);
    expect(shared.body).not.toHaveProperty('sourceDocumentId');
    // nor can another account get it by answering her answered question again
    for (const answer of ['YES', 'NO']) await http().post(`${BASE}/${asked.id}/answer`).set(other.auth).send({ answer }).expect(404);
    expect(await waiting(other)).toEqual([]);
    const audits = JSON.stringify(await prisma.auditEvent.findMany({ where: { subjectId: her.id } }));
    expect(audits).not.toContain('SYNTHETIC-SENTENCE');
  });

  it('removes unanswered questions when she withdraws, and keeps her answers (stage C)', async () => {
    const her = await account();
    const given = await consent(her);
    const doc = await document(her);
    const yes = await mention(her, doc.id, 'PCOS');
    const no = await mention(her, doc.id, 'PMDD');
    await mention(her, doc.id, 'ADENOMYOSIS');
    await http().post(`${BASE}/${yes.id}/answer`).set(her.auth).send({ answer: 'YES' }).expect(200);
    await http().post(`${BASE}/${no.id}/answer`).set(her.auth).send({ answer: 'NO' }).expect(200);
    await http().post(`/consent/${given.id}/withdraw`).set(her.auth).expect(201);
    const left = await prisma.documentConditionMention.findMany({ where: { userId: her.id }, orderBy: { conditionCode: 'asc' } });
    expect(left.map((row) => [row.conditionCode, row.answer])).toEqual([['PCOS', 'ADDED'], ['PMDD', 'REFUSED']]);
    await consent(her);
    expect(await waiting(her)).toEqual([]);
    expect(await prisma.medicalCondition.count({ where: { userId: her.id } })).toBe(1);
  });

  it('loses the mentions, not the condition, when she deletes the document (stage C)', async () => {
    const her = await account();
    await consent(her);
    const doc = await document(her);
    const asked = await mention(her, doc.id, 'ENDOMETRIOSIS');
    await mention(her, doc.id, 'PCOS');
    const added = await http().post(`${BASE}/${asked.id}/answer`).set(her.auth).send({ answer: 'YES' }).expect(200);
    await http().delete(`/health/documents/${doc.id}`).set(her.auth).expect(200);
    expect(await prisma.documentConditionMention.count({ where: { userId: her.id } })).toBe(0);
    expect((await http().get(`/health/conditions/${added.body.id}`).set(her.auth).expect(200)).body).not.toHaveProperty('sourceDocumentId');
  });

  it('refuses what is wrong', async () => {
    const her = await account();
    await http().get(BASE).expect(401);
    await http().post(`${BASE}/missing/answer`).set(her.auth).send({ answer: 'YES' }).expect(404);
    for (const body of [{}, { answer: 'MAYBE' }, { answer: 'YES', code: 'PCOS' }]) await http().post(`${BASE}/missing/answer`).set(her.auth).send(body).expect(400);
  });

  it('keeps what the reader reports only when she had agreed (C1)', async () => {
    const { DocumentExtractionProcessor } = await import('../src/modules/document-processing/document-extraction.processor.js');
    const processor = app.get(DocumentExtractionProcessor) as unknown as {
      mayFindConditions: (tx: unknown, document: { id: string; userId: string }) => Promise<boolean>;
      persistExtraction: (context: unknown, result: unknown) => Promise<boolean>;
    };
    const run = async (her: Account, findConditions: boolean) => {
      const doc = await document(her);
      const extraction = await prisma.documentExtraction.create({ data: { documentId: doc.id, status: 'PROCESSING' } });
      await processor.persistExtraction(
        { extractionId: extraction.id, documentId: doc.id, ownerId: her.id, findConditions },
        { processingVersion: 'synthetic', confidence: null, extractedData: {}, laboratoryResults: [], typeSuggestion: null, conditionMentions: [{ conditionCode: 'PCOS', sentence: 'Diagnosis: PCOS', sourcePage: 1, rulesVersion: 'condition-mentions/1' }] },
      );
      return prisma.documentConditionMention.count({ where: { documentId: doc.id } });
    };
    const her = await account();
    await grant(her, reviewPolicy);
    expect(await run(her, false)).toBe(0);
    expect(await run(her, true)).toBe(0);
    await consent(her);
    expect(await run(her, true)).toBe(1);
    expect(await run(her, false)).toBe(0);
  });
});
