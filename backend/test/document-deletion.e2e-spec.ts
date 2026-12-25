import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { getPrivateStorageRoot } from '../src/modules/private-storage/private-storage.constants.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { seedEveryTable } from './helpers/every-table.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';

/**
 * M2.7 stage D: deleting one document (D23, HDF-013, DAT-041) and what happens to calculated results after she
 * withdraws a permission (DD-055, D20). Synthetic data.
 */
describe('document deletion and withdrawn permissions (e2e, M2.7 stage D)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const policies: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { ...created, token: (await login(app, created)).accessToken };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const auth = (her: Her) => ({ Authorization: `Bearer ${her.token}` });
  const seeded = async (her: Her) => {
    const other = await account();
    const made = await seedEveryTable(app, prisma, her.userId, other.userId, `D${randomUUID().slice(0, 6)}`);
    policies.push(made.policyId);
    return { ...made, other };
  };
  const stored = (key: string) => existsSync(join(getPrivateStorageRoot(), key));
  const eventually = async (check: () => boolean | Promise<boolean>) => {
    for (let i = 0; i < 150; i += 1) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('did not happen in time');
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: { in: policies } } });
    await removeTestStaff(prisma);
    await app.close();
  });

  it('removes the document, what was read from it and the file; a confirmed result stays, its lost link recorded', async () => {
    const her = await account();
    const made = await seeded(her);
    const observation = await prisma.documentObservation.findFirstOrThrow({ where: { extraction: { documentId: made.documentId } } });
    const confirmed = await prisma.laboratoryResult.create({
      data: { userId: her.userId, testName: 'Synthetic confirmed', value: '2', source: 'AI_EXTRACTED', verification: 'USER_CONFIRMED', inputChannel: 'DOCUMENT', sourceDocumentId: made.documentId, sourceObservationId: observation.id },
    });
    expect(stored(made.storageKey)).toBe(true);

    const done = await http().delete(`/health/documents/${made.documentId}`).set(auth(her)).expect(200);
    expect(done.body).toEqual({ id: made.documentId, deleted: true });
    expect(await prisma.medicalDocument.count({ where: { id: made.documentId } })).toBe(0);
    expect(await prisma.documentExtraction.count({ where: { documentId: made.documentId } })).toBe(0);
    expect(await prisma.documentObservation.count({ where: { id: observation.id } })).toBe(0);
    await http().get(`/health/documents/${made.documentId}/download`).set(auth(her)).expect(404);
    await eventually(() => !stored(made.storageKey));

    const after = await prisma.laboratoryResult.findUniqueOrThrow({ where: { id: confirmed.id } });
    expect(after).toMatchObject({ sourceDocumentId: null, sourceObservationId: null, value: confirmed.value, source: 'AI_EXTRACTED', verification: 'USER_CONFIRMED' });
    const revisions = await prisma.recordRevision.findMany({ where: { recordId: confirmed.id } });
    expect(revisions.map((row) => row.reasonCode)).toContain('LINKED_RECORD_REMOVED');
    const [event] = await prisma.auditEvent.findMany({ where: { resourceId: made.documentId, action: 'DELETE' } });
    expect(event).toMatchObject({ subjectId: her.userId, actorId: her.userId, metadata: { operation: 'medical_document_deleted' } });
    await http().delete(`/health/documents/${made.documentId}`).set(auth(her)).expect(404);
  }, 60_000);

  it('is hers alone: another account, even one given read access, cannot delete it', async () => {
    const her = await account();
    const made = await seeded(her);
    await prisma.sharePermission.create({ data: { ownerId: her.userId, recipientId: made.other.userId, scopes: ['MEDICAL_DOCUMENTS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date() } });
    const theirs = await http().delete(`/health/documents/${made.documentId}`).set(auth(made.other)).expect(404);
    const unknown = await http().delete(`/health/documents/missing${randomUUID().slice(0, 8)}`).set(auth(made.other)).expect(404);
    expect(theirs.body.message).toBe(unknown.body.message);
    await http().delete(`/health/documents/${made.documentId}`).expect(401);
    expect(await prisma.medicalDocument.count({ where: { id: made.documentId } })).toBe(1);
    expect(stored(made.storageKey)).toBe(true);
  }, 60_000);

  it('after she withdraws: results stay visible and marked; she can remove them; her records are untouched', async () => {
    const her = await account();
    await seeded(her);
    const policy = await prisma.consentPolicy.create({ data: { type: 'AI_PROCESSING', purposeKey: 'CYCLE_PREDICTION', version: `e2e-${randomUUID()}`, title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: 'ACTIVE', effectiveAt: new Date(Date.now() - 1000) } });
    policies.push(policy.id);
    const granted = (await http().post('/consent/grant').set(auth(her)).send({ policyId: policy.id, accepted: true }).expect(201)).body;
    // a result under another permission, and a current estimate that the calendar shows
    const finding = async (id: string, analysisKey: string, purpose: string) => {
      await prisma.$transaction([
        prisma.$executeRawUnsafe(`INSERT INTO "Finding" ("id","userId","analysisKey","analysisVersion","findingType","subjectKey","contentClass","outcome","insufficientReasons","result","dataQuality","missingInformation","limitations","uncertainty","inputHash","declaredInputs","declaredPins","consentPurpose")
          VALUES ('${id}','${her.userId}','${analysisKey}',1,'next-period','','VALIDATED_CALCULATION','RESULT','{}','{}','{}','{}','{x}','{}',repeat('a',64),1,0,'${purpose}')`),
        prisma.$executeRawUnsafe(`INSERT INTO "FindingInput" ("id","findingId","userId","recordTable","wholeTable","observedFingerprint") VALUES ('i-${id}','${id}','${her.userId}','Pregnancy',true,"femme_finding_table_fingerprint"('${her.userId}','Pregnancy'))`),
      ]);
    };
    const insights = `ins${randomUUID().slice(0, 12)}`;
    const shown = `est${randomUUID().slice(0, 12)}`;
    await finding(insights, 'synthetic-insight', 'CYCLE_INSIGHTS');
    await finding(shown, 'cycle-prediction', 'CYCLE_PREDICTION');
    await prisma.cyclePrediction.create({ data: { userId: her.userId, type: 'NEXT_PERIOD', predictedDate: new Date('2026-04-02T00:00:00.000Z'), findingId: shown, source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' } });
    const calendar = async () => (await http().get('/health/calendar?from=2026-03-01&to=2026-04-30').set(auth(her)).expect(200)).body as Record<string, unknown>;
    expect(await calendar()).not.toHaveProperty('permissionWithdrawn');
    const findings = async () => (await http().get('/health/findings?includeSuperseded=true').set(auth(her)).expect(200)).body as Array<Record<string, unknown>>;
    const predictions = async () => (await http().get('/health/cycle-predictions').set(auth(her)).expect(200)).body as Array<Record<string, unknown>>;
    const records = async () => JSON.stringify(await prisma.cycleRecord.findMany({ where: { userId: her.userId } }));
    const before = await records();

    expect((await findings()).length).toBeGreaterThan(0);
    expect((await findings()).some((row) => 'permissionWithdrawn' in row)).toBe(false);
    expect((await predictions()).some((row) => 'permissionWithdrawn' in row)).toBe(false);
    expect((await http().delete('/data-rights/derived/CYCLE_PREDICTION').set(auth(her)).expect(409)).body.error).toBe('CONSENT_NOT_WITHDRAWN');

    await http().post(`/consent/${granted.id}/withdraw`).set(auth(her)).expect(201);
    const marked = await findings();
    expect(marked.filter((row) => row.consentPurpose === 'CYCLE_PREDICTION').every((row) => row.permissionWithdrawn === true)).toBe(true);
    expect((await predictions()).every((row) => row.permissionWithdrawn === true)).toBe(true);
    expect((await predictions()).length).toBeGreaterThan(0);
    expect(marked.find((row) => row.id === insights)).not.toHaveProperty('permissionWithdrawn');
    expect((await calendar()).permissionWithdrawn).toBe(true);

    await http().delete('/data-rights/derived/AI_HEALTH_ASSISTANCE').set(auth(her)).expect(400);
    const removed = (await http().delete('/data-rights/derived/CYCLE_PREDICTION').set(auth(her)).expect(200)).body;
    expect(removed.findingsRemoved).toBeGreaterThan(0);
    expect((await findings()).filter((row) => row.consentPurpose === 'CYCLE_PREDICTION')).toEqual([]);
    expect(await predictions()).toEqual([]);
    expect((await findings()).map((row) => row.id)).toContain(insights);
    expect(await calendar()).not.toHaveProperty('permissionWithdrawn');
    expect(await records()).toBe(before);
    await http().delete('/data-rights/derived/CYCLE_PREDICTION').expect(401);
  }, 60_000);
});
