import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { DocumentExtractionProcessor } from '../src/modules/document-processing/document-extraction.processor.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M7.5 stage C, against plan section 7 (R1 to R8). Synthetic data only. */
describe('Fertility conception records and documents (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const saved = process.env.FEMME_CONDITION_MODULES;
  const users: string[] = [];
  const policies: string[] = [];
  const policy: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  const BASE = '/health/fertility';

  const account = async (enabled = true) => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    for (const purpose of Object.keys(policy)) await http().post('/consent/grant').set(auth).send({ policyId: policy[purpose], accepted: true }).expect(201);
    if (enabled) await http().put('/health/profile/me/modules/fertility').set(auth).send({ enabled: true }).expect(200);
    return { id: created.userId, auth };
  };
  type Account = Awaited<ReturnType<typeof account>>;
  const document = (her: Account, type: 'LAB_REPORT' | 'PRESCRIPTION' = 'LAB_REPORT', status: 'UPLOADED' | 'AWAITING_REVIEW' = 'UPLOADED') =>
    prisma.medicalDocument.create({ data: { userId: her.id, type, status, originalFilename: 'synthetic.pdf', mimeType: 'application/pdf', fileSize: 10, storageKey: `synthetic/${her.id}/${randomUUID()}`, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' } });
  const link = (her: Account, documentId: string, aboutPartner: boolean) => http().put(`${BASE}/documents/${documentId}`).set(her.auth).send({ aboutPartner });

  beforeAll(async () => {
    process.env.FEMME_CONDITION_MODULES = 'preview';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (const purposeKey of ['DOCUMENT_REVIEW', 'CONDITION_MENTIONS']) {
      const row = await prisma.consentPolicy.create({ data: { type: 'DOCUMENT_PROCESSING', purposeKey, version: `e2e-${randomUUID()}`, title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: 'ACTIVE', effectiveAt: new Date(Date.now() - 1000) } });
      policies.push(row.id);
      policy[purposeKey] = row.id;
    }
  }, 180_000);

  afterAll(async () => {
    if (saved === undefined) delete process.env.FEMME_CONDITION_MODULES;
    else process.env.FEMME_CONDITION_MODULES = saved;
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: { in: policies } } });
    await app.close();
  });

  it('keeps when she was trying, with history, and one open period at a time (R3)', async () => {
    const her = await account();
    const first = await http().post(`${BASE}/trying-periods`).set(her.auth).send({ startedOn: '2026-01-05' }).expect(201);
    await http().post(`${BASE}/trying-periods`).set(her.auth).send({ startedOn: '2026-02-05' }).expect(409);
    for (const body of [{ startedOn: '2099-01-01' }, { startedOn: '2026-03-01', endedOn: '2026-02-01' }, { startedOn: '2026-03-01', ending: 'PREGNANT' }, { startedOn: '2026-03-01', note: 'x' }]) {
      await http().post(`${BASE}/trying-periods`).set(her.auth).send(body).expect(400);
    }
    const path = `${BASE}/trying-periods/${first.body.id}`;
    await http().patch(path).set(her.auth).send({ endedOn: '2026-02-01', ending: 'PAUSED' }).expect(400);
    await http().patch(path).set(her.auth).send({ endedOn: '2026-02-01', ending: 'PAUSED', expectedRevision: 1 }).expect(200);
    await http().patch(path).set(her.auth).send({ ending: 'STOPPED', expectedRevision: 1 }).expect(409);
    const reopened = await http().patch(path).set(her.auth).send({ endedOn: null, expectedRevision: 2 }).expect(200);
    expect(reopened.body).toMatchObject({ endedOn: null, ending: null, revision: 3 });
    const history = await http().get(`/health/records/trying-periods/${first.body.id}/revisions`).set(her.auth).expect(200);
    expect(history.body.revisions).toHaveLength(2);
  });

  it('records a test result without changing or sending anything else (R2)', async () => {
    const her = await account();
    const before = [await prisma.pregnancy.count({ where: { userId: her.id } }), await prisma.notification.count({ where: { userId: her.id } }), await prisma.outboxEvent.count()];
    const key = randomUUID();
    const send = () => http().post(`${BASE}/pregnancy-tests`).set(her.auth).set('Idempotency-Key', key).send({ day: '2026-03-10', result: 'POSITIVE' });
    const one = await send().expect(201);
    expect((await send().expect(201)).body.id).toBe(one.body.id);
    await http().post(`${BASE}/pregnancy-tests`).set(her.auth).send({ day: '2026-03-10', result: 'NEGATIVE' }).expect(409);
    await http().post(`${BASE}/pregnancy-tests`).set(her.auth).send({ day: '2026-03-11', result: 'YES' }).expect(400);
    const tried = await http().post(`${BASE}/trying-periods`).set(her.auth).send({ startedOn: '2026-01-01', endedOn: '2026-03-10', ending: 'PREGNANT' }).expect(201);
    expect(tried.body.ending).toBe('PREGNANT');
    expect([await prisma.pregnancy.count({ where: { userId: her.id } }), await prisma.notification.count({ where: { userId: her.id } }), await prisma.outboxEvent.count()]).toEqual(before);
  });

  it('takes no attempt date until she turns the log on, holds only the date, and deletes it all at once (R6, R7, R8)', async () => {
    const her = await account();
    const add = (day: string, extra: object = {}) => http().post(`${BASE}/attempts`).set(her.auth).send({ day, ...extra });
    expect((await http().get(`${BASE}/attempts`).set(her.auth).expect(200)).body).toEqual({ enabled: false, data: [], nextBefore: null });
    await add('2026-03-01').expect(409);
    await http().put(`${BASE}/attempts/setting`).set(her.auth).send({ enabled: true }).expect(200);
    const one = await add('2026-03-01').expect(201);
    expect(Object.keys(one.body).sort()).toEqual(['day', 'id']);
    await add('2026-03-01').expect(409);
    for (const extra of [{ note: 'x' }, { time: '10:00' }, { protected: false }]) await add('2026-03-02', extra).expect(400);
    await add('2026-03-03').expect(201);
    await http().put(`${BASE}/attempts/setting`).set(her.auth).send({ enabled: false }).expect(200);
    await add('2026-03-04').expect(409);
    expect((await http().get(`${BASE}/attempts`).set(her.auth).expect(200)).body.data).toHaveLength(2);
    expect((await http().delete(`${BASE}/attempts`).set(her.auth).expect(200)).body).toEqual({ deleted: 2 });
    expect(await prisma.attemptDay.count({ where: { userId: her.id } })).toBe(0);

    // nothing but the conception service reads the log (R7)
    const root = join(process.cwd(), 'src');
    const readers = (readdirSync(root, { recursive: true }) as string[])
      .filter((file) => file.endsWith('.ts') && !file.includes('__tests__') && !file.startsWith('generated'))
      .filter((file) => /\.attemptDay\.|"AttemptDay"/.test(readFileSync(join(root, file), 'utf8')))
      .sort();
    expect(readers).toEqual(['modules/fertility/fertility-records.service.ts', 'modules/idempotency/idempotency.service.ts']);
  });

  it('is hers alone, even with a full share, on no timeline and without its values in audit (R1)', async () => {
    const her = await account();
    const other = await account();
    const period = await http().post(`${BASE}/trying-periods`).set(her.auth).send({ startedOn: '2026-01-05' }).expect(201);
    const test = await http().post(`${BASE}/pregnancy-tests`).set(her.auth).send({ day: '2026-03-10', result: 'POSITIVE' }).expect(201);
    await http().put(`${BASE}/attempts/setting`).set(her.auth).send({ enabled: true }).expect(200);
    const attempt = await http().post(`${BASE}/attempts`).set(her.auth).send({ day: '2026-03-01' }).expect(201);
    const now = new Date();
    await prisma.sharePermission.create({ data: { ownerId: her.id, recipientId: other.id, scopes: ['REPRODUCTIVE_HEALTH', 'WELLBEING', 'MEDICAL_DOCUMENTS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: now, acceptedAt: now } });
    await http().patch(`${BASE}/trying-periods/${period.body.id}`).set(other.auth).send({ endedOn: '2026-02-01', expectedRevision: 1 }).expect(404);
    await http().delete(`${BASE}/pregnancy-tests/${test.body.id}`).set(other.auth).expect(404);
    await http().delete(`${BASE}/attempts/${attempt.body.id}`).set(other.auth).expect(404);
    await http().get(`/health/records/pregnancy-tests/${test.body.id}/revisions`).set(other.auth).expect(404);
    for (const path of ['trying-periods', 'pregnancy-tests', 'attempts']) expect((await http().get(`${BASE}/${path}`).set(other.auth).expect(200)).body.data).toEqual([]);
    const timeline = JSON.stringify((await http().get('/health/timeline').set(her.auth).expect(200)).body);
    for (const id of [period.body.id, test.body.id, attempt.body.id]) expect(timeline).not.toContain(id);
    const audits = JSON.stringify(await prisma.auditEvent.findMany({ where: { subjectId: her.id, resourceType: 'FERTILITY_RECORD' } }));
    expect(audits).not.toMatch(/POSITIVE|2026-03-|2026-01-05/);
    // switched off, she still reads and deletes what she recorded
    await http().put('/health/profile/me/modules/fertility').set(her.auth).send({ enabled: false }).expect(200);
    await http().post(`${BASE}/pregnancy-tests`).set(her.auth).send({ day: '2026-03-11', result: 'NEGATIVE' }).expect(404);
    await http().delete(`${BASE}/pregnancy-tests/${test.body.id}`).set(her.auth).expect(200);
  });

  it('reads nothing from a partner\'s document into her records, by any route (R4)', async () => {
    const her = await account();
    const other = await account();
    const lab = await document(her);
    await link(other, lab.id, false).expect(404);
    await link(her, lab.id, true).expect(200);
    // asking for it to be read
    expect((await http().post(`/health/documents/${lab.id}/process`).set(her.auth).expect(409)).body.error).toBe('PARTNER_DOCUMENT');
    // confirming a value already read
    const reviewed = await document(her, 'LAB_REPORT', 'AWAITING_REVIEW');
    const extraction = await prisma.documentExtraction.create({ data: { documentId: reviewed.id, status: 'NEEDS_REVIEW' } });
    const observation = await prisma.documentObservation.create({ data: { extractionId: extraction.id, position: 0, originalTestName: 'Synthetic', originalValue: '1', originalEvidence: 'Synthetic 1', sourcePage: 1 } });
    await link(her, reviewed.id, true).expect(200);
    expect((await http().post(`/health/documents/${reviewed.id}/observations/${observation.id}/review`).set(her.auth).send({ action: 'REJECTED' }).expect(409)).body.error).toBe('PARTNER_DOCUMENT');
    // a condition it names
    const named = await document(her);
    const mention = await prisma.documentConditionMention.create({ data: { userId: her.id, documentId: named.id, extractionId: 'synthetic', conditionCode: 'PCOS', sentence: 'Diagnosis: PCOS', sourcePage: 1, rulesVersion: 'condition-mentions/1' } });
    await link(her, named.id, true).expect(200);
    expect(await prisma.documentConditionMention.count({ where: { id: mention.id } })).toBe(0);
    // a mention that appears afterwards cannot be accepted either
    const late = await prisma.documentConditionMention.create({ data: { userId: her.id, documentId: named.id, extractionId: 'synthetic-2', conditionCode: 'PMDD', sentence: 'Diagnosis: PMDD', sourcePage: 1, rulesVersion: 'condition-mentions/1' } });
    expect((await http().post(`/health/condition-mentions/${late.id}/answer`).set(her.auth).send({ answer: 'YES' }).expect(409)).body.error).toBe('PARTNER_DOCUMENT');
    // a prescription's source
    const prescription = await document(her, 'PRESCRIPTION');
    await link(her, prescription.id, true).expect(200);
    await http().post('/health/medications').set(her.auth).send({ name: 'Synthetic medicine', prescriptionDocumentId: prescription.id }).expect(409);
    expect([await prisma.laboratoryResult.count({ where: { userId: her.id } }), await prisma.medicalCondition.count({ where: { userId: her.id } }), await prisma.medication.count({ where: { userId: her.id } })]).toEqual([0, 0, 0]);

    // queued before she marked it, or marked while it was read
    const processor = app.get(DocumentExtractionProcessor) as unknown as {
      beginProcessing: (id: string) => Promise<unknown>;
      persistExtraction: (context: unknown, result: unknown) => Promise<boolean>;
    };
    const queued = await document(her);
    const pending = await prisma.documentExtraction.create({ data: { documentId: queued.id, status: 'PENDING' } });
    await link(her, queued.id, true).expect(200);
    expect(await processor.beginProcessing(pending.id)).toBeNull();
    const running = await prisma.documentExtraction.create({ data: { documentId: queued.id, status: 'PROCESSING' } });
    expect(await processor.persistExtraction({ extractionId: running.id, documentId: queued.id, ownerId: her.id }, { processingVersion: 'x', confidence: null, extractedData: {}, laboratoryResults: [], typeSuggestion: null, conditionMentions: [] })).toBe(false);
    expect((await prisma.documentExtraction.findMany({ where: { documentId: queued.id }, select: { failureReason: true } })).map((row) => row.failureReason)).toEqual(['PARTNER_DOCUMENT', 'PARTNER_DOCUMENT']);

    // her own again once she says it is not her partner's
    await link(her, lab.id, false).expect(200);
    expect((await http().get(`${BASE}/documents`).set(her.auth).expect(200)).body.data.find((item: { documentId: string }) => item.documentId === lab.id).aboutPartner).toBe(false);
  });

  it('refuses to mark as her partner\'s a document whose values are already hers', async () => {
    const her = await account();
    const lab = await document(her);
    await prisma.medicalCondition.create({ data: { userId: her.id, name: 'PCOS', sourceDocumentId: lab.id, source: 'AI_EXTRACTED', verification: 'USER_CONFIRMED', inputChannel: 'DOCUMENT' } });
    await link(her, lab.id, true).expect(409);
    await link(her, lab.id, false).expect(200);
    await http().delete(`${BASE}/documents/${lab.id}`).set(her.auth).expect(200);
    await http().delete(`${BASE}/documents/${lab.id}`).set(her.auth).expect(404);
  });
});
