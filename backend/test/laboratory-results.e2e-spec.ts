import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  AuditAction,
  DocumentObservationReviewAction,
  DocumentObservationStatus,
  DocumentStatus,
  DocumentType,
  ExtractionStatus,
  SharePermissionStatus,
} from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { expectDbError } from './helpers/db-error.js';

/**
 * Laboratory-result correction and deletion (M2.2, refinement F): a
 * correction changes only the result's own values and keeps the extracted
 * evidence, reviewed values, provenance, verification, document links and
 * ownership; a deletion removes the record and its revisions but never the
 * document evidence.
 */
describe('Laboratory results (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let owner: { id: string; token: string };
  let doctor: { id: string; token: string };
  const userIds: string[] = [];

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function verifiedUser() {
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    const session = await login(app, account);
    return { id: account.userId, token: session.accessToken };
  }

  /** A document awaiting review with one extracted value, promoted through the real review endpoint. */
  async function promotedResult(action: DocumentObservationReviewAction = DocumentObservationReviewAction.CONFIRMED) {
    const document = await prisma.medicalDocument.create({
      data: {
        userId: owner.id,
        type: DocumentType.LAB_REPORT,
        status: DocumentStatus.AWAITING_REVIEW,
        originalFilename: 'lab.pdf',
        mimeType: 'application/pdf',
        fileSize: 10,
        storageKey: `e2e/lab-results/${randomUUID()}.pdf`,
        ...WORKFLOW_PROVENANCE.documentUpload,
      },
    });
    const extraction = await prisma.documentExtraction.create({
      data: { documentId: document.id, status: ExtractionStatus.NEEDS_REVIEW, processingVersion: 'lab-results-e2e-v1' },
    });
    const observation = await prisma.documentObservation.create({
      data: {
        extractionId: extraction.id,
        position: 0,
        originalTestName: 'Hemoglobin',
        originalValue: '13.5',
        originalUnit: 'g/dL',
        originalReferenceRange: '12.0 - 16.0',
        originalEvidence: 'Hemoglobin 13.5 g/dL',
        sourcePage: 1,
      },
    });

    const review = await request(app.getHttpServer())
      .post(`/health/documents/${document.id}/observations/${observation.id}/review`)
      .set(bearer(owner.token))
      .send(
        action === DocumentObservationReviewAction.CORRECTED
          ? { action, value: '13.8' }
          : { action },
      )
      .expect(200);

    const resultId = review.body.laboratoryResultId as string;
    expect(resultId).toEqual(expect.any(String));

    return { documentId: document.id, observationId: observation.id, resultId };
  }

  async function evidenceOf(observationId: string) {
    return prisma.documentObservation.findUniqueOrThrow({
      where: { id: observationId },
      include: { reviews: true },
    });
  }

  async function shareLabResults() {
    await prisma.sharePermission.create({
      data: {
        ownerId: owner.id,
        recipientId: doctor.id,
        scopes: ['LAB_RESULTS'],
        purposeKey: 'CLINICAL_CARE',
        purposeDescription: 'Patient-authorized E2E clinical care',
        status: SharePermissionStatus.ACTIVE,
        grantedAt: new Date(),
        acceptedAt: new Date(),
      },
    });
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await verifiedUser();
    doctor = await verifiedUser();
  }, 60_000);

  beforeEach(async () => {
    await prisma.laboratoryResult.deleteMany({ where: { userId: owner.id } });
    await prisma.medicalDocument.deleteMany({ where: { userId: owner.id } });
    await prisma.sharePermission.deleteMany({ where: { ownerId: owner.id } });
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  it('lists and reads promoted results only for the owner or an authorised clinician', async () => {
    const { resultId } = await promotedResult();

    const list = await request(app.getHttpServer()).get('/health/laboratory-results').set(bearer(owner.token)).expect(200);
    expect(list.body.map((row: { id: string }) => row.id)).toEqual([resultId]);
    expect(list.body[0]).toMatchObject({
      revision: 1,
      provenance: { informationClass: 'USER_CONFIRMED', source: 'AI_EXTRACTED', inputChannel: 'DOCUMENT' },
    });

    const denied = await request(app.getHttpServer()).get(`/health/laboratory-results/${resultId}`).set(bearer(doctor.token)).expect(404);
    const unknown = await request(app.getHttpServer()).get('/health/laboratory-results/does-not-exist').set(bearer(owner.token)).expect(404);
    expect(denied.body.message).toBe(unknown.body.message);

    await shareLabResults();
    await request(app.getHttpServer()).get(`/health/laboratory-results/${resultId}`).set(bearer(doctor.token)).expect(200);

    // Shared access is read-only.
    await request(app.getHttpServer())
      .patch(`/health/laboratory-results/${resultId}`)
      .set(bearer(doctor.token))
      .send({ value: '20' })
      .expect(404);
    await request(app.getHttpServer()).delete(`/health/laboratory-results/${resultId}`).set(bearer(doctor.token)).expect(404);
  });

  it('corrects a result while keeping provenance, verification, links and the extracted evidence', async () => {
    const { documentId, observationId, resultId } = await promotedResult();
    const before = await prisma.laboratoryResult.findUniqueOrThrow({ where: { id: resultId } });
    const evidenceBefore = await evidenceOf(observationId);

    const response = await request(app.getHttpServer())
      .patch(`/health/laboratory-results/${resultId}`)
      .set(bearer(owner.token))
      .send({
        value: '14.1',
        referenceRange: '12 - 15.5',
        collectedAt: '2026-11-01T08:00:00.000Z',
        expectedRevision: 1,
        revisionReason: 'USER_CORRECTION',
        revisionNote: 'Typo in the report value',
      })
      .expect(200);

    expect(response.body).toMatchObject({
      id: resultId,
      revision: 2,
      testName: 'Hemoglobin',
      textValue: null,
      referenceRange: '12 - 15.5',
      collectedAt: '2026-11-01T08:00:00.000Z',
      // Never upgraded to clinical verification, never re-labelled.
      provenance: { informationClass: 'USER_CONFIRMED', source: 'AI_EXTRACTED', verification: 'USER_CONFIRMED', inputChannel: 'DOCUMENT' },
      sourceDocumentId: documentId,
      sourceObservationId: observationId,
    });
    expect(Number(response.body.value)).toBe(14.1);
    expect(response.body.lastCorrectedAt).toEqual(expect.any(String));

    const after = await prisma.laboratoryResult.findUniqueOrThrow({ where: { id: resultId } });
    expect(after.metadata).toEqual(before.metadata);
    expect(after.userId).toBe(owner.id);

    // The evidence is untouched: originals, reviewed values and review history.
    expect(await evidenceOf(observationId)).toEqual(evidenceBefore);

    const [revision] = await prisma.recordRevision.findMany({ where: { recordTable: 'LaboratoryResult', recordId: resultId } });
    expect(revision).toMatchObject({
      revision: 1,
      snapshotKind: 'PRIOR_STATE',
      actorKind: 'PATIENT',
      actorId: owner.id,
      workflow: 'PATIENT_API',
      reasonCode: 'USER_CORRECTION',
      note: 'Typo in the report value',
    });
    // The database lists the columns that changed; a collection date given for the first time also records its precision
    // and capture source (M2.8, as conditions and events have since M1.5).
    expect(revision.changedFields).toEqual(['collectedAt', 'collectedPrecision', 'collectedTimeZoneSource', 'referenceRange', 'value']);
    const snapshot = revision.snapshot as Record<string, unknown>;
    expect(Number(snapshot.value)).toBe(13.5);
    expect(snapshot.referenceRange).toBe('12.0 - 16.0');
    expect(snapshot.verification).toBe('USER_CONFIRMED');
  });

  it('stores a non-numeric correction as text and clears the numeric column', async () => {
    const { resultId } = await promotedResult(DocumentObservationReviewAction.CORRECTED);

    const response = await request(app.getHttpServer())
      .patch(`/health/laboratory-results/${resultId}`)
      .set(bearer(owner.token))
      .send({ value: '<5' })
      .expect(200);

    expect(response.body).toMatchObject({ value: null, textValue: '<5', revision: 2, lastCorrectedAt: null });
  });

  it('refuses provenance, ownership, link and metadata fields in a correction', async () => {
    const { resultId, documentId } = await promotedResult();

    for (const body of [
      { verification: 'CLINICIAN_CONFIRMED' },
      { source: 'USER_ENTERED' },
      { inputChannel: 'FORM' },
      { userId: doctor.id },
      { sourceDocumentId: null },
      { sourceObservationId: null },
      { metadata: { reportedFlag: 'HIGH' } },
      { revision: 7 },
    ]) {
      await request(app.getHttpServer())
        .patch(`/health/laboratory-results/${resultId}`)
        .set(bearer(owner.token))
        .send({ testName: 'Hb', ...body })
        .expect(400);
    }

    const stored = await prisma.laboratoryResult.findUniqueOrThrow({ where: { id: resultId } });
    expect(stored).toMatchObject({ testName: 'Hemoglobin', verification: 'USER_CONFIRMED', sourceDocumentId: documentId, revision: 1 });
  });

  it('refuses at the database a patient edit that confers clinician verification or changes evidence links', async () => {
    const { resultId } = await promotedResult();
    const patientEdit = (data: Record<string, unknown>) =>
      prisma.$transaction(async (tx) => {
        await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
        await tx.laboratoryResult.update({ where: { id: resultId }, data });
      });

    await expectDbError(patientEdit({ verification: 'CLINICIAN_CONFIRMED' }), /never confers clinician verification/);
    await expectDbError(patientEdit({ sourceDocumentId: null }), /evidence links cannot be changed/);
    await expectDbError(patientEdit({ sourceObservationId: null }), /evidence links cannot be changed/);

    expect(await prisma.recordRevision.count({ where: { recordId: resultId } })).toBe(0);
  });

  it('refuses inconsistent dates, empty corrections and stale revisions', async () => {
    const { resultId } = await promotedResult();
    const patch = (body: Record<string, unknown>) =>
      request(app.getHttpServer()).patch(`/health/laboratory-results/${resultId}`).set(bearer(owner.token)).send(body);

    await patch({ collectedAt: '2026-11-02T00:00:00.000Z', reportedAt: '2026-11-01T00:00:00.000Z' }).expect(400);
    await patch({}).expect(400);
    await patch({ testName: 'Hb', expectedRevision: 2 }).expect(409);
    await patch({ reportedAt: '2026-11-01T00:00:00.000Z' }).expect(200);
    // Collected after the stored report date.
    await patch({ collectedAt: '2026-11-03T00:00:00.000Z' }).expect(400);

    const stored = await prisma.laboratoryResult.findUniqueOrThrow({ where: { id: resultId } });
    expect(stored).toMatchObject({ testName: 'Hemoglobin', collectedAt: null, revision: 2 });
  });

  it('deletes the record and its revisions but keeps the document evidence, which reports the removal', async () => {
    const { documentId, observationId, resultId } = await promotedResult();

    await request(app.getHttpServer())
      .patch(`/health/laboratory-results/${resultId}`)
      .set(bearer(owner.token))
      .send({ value: '14.1' })
      .expect(200);
    expect(await prisma.recordRevision.count({ where: { recordId: resultId } })).toBe(1);

    const evidenceBefore = await evidenceOf(observationId);

    await request(app.getHttpServer())
      .delete(`/health/laboratory-results/${resultId}`)
      .set(bearer(owner.token))
      .expect(200, { id: resultId, deleted: true });

    expect(await prisma.laboratoryResult.findUnique({ where: { id: resultId } })).toBeNull();
    expect(await prisma.recordRevision.count({ where: { recordId: resultId } })).toBe(0);
    expect(await prisma.medicalDocument.findUnique({ where: { id: documentId } })).not.toBeNull();

    const evidenceAfter = await evidenceOf(observationId);
    expect(evidenceAfter).toEqual(evidenceBefore);
    expect(evidenceAfter.reviewStatus).toBe(DocumentObservationStatus.USER_CONFIRMED);

    const observations = await request(app.getHttpServer())
      .get(`/health/documents/${documentId}/observations`)
      .set(bearer(owner.token))
      .expect(200);
    expect(observations.body.observations[0]).toMatchObject({
      original: { testName: 'Hemoglobin', value: '13.5', evidence: 'Hemoglobin 13.5 g/dL' },
      laboratoryResult: { id: null, state: 'REMOVED' },
    });

    const events = await prisma.auditEvent.findMany({ where: { resourceId: resultId } });
    const deletion = events.find((event) => event.action === AuditAction.DELETE);
    expect(deletion?.metadata).toEqual({ operation: 'laboratory_result_deleted' });
    const serialized = JSON.stringify(events.map((event) => event.metadata));
    expect(serialized).not.toMatch(/13\.5|14\.1|Hemoglobin|g\/dL/);
  });

  it('reports PRESENT and NOT_PROMOTED evidence states', async () => {
    const { documentId, resultId } = await promotedResult();

    const extraction = await prisma.documentExtraction.findFirstOrThrow({ where: { documentId } });
    await prisma.documentObservation.create({
      data: {
        extractionId: extraction.id,
        position: 1,
        originalTestName: 'Ferritin',
        originalValue: '18',
        originalEvidence: 'Ferritin 18',
        sourcePage: 1,
      },
    });

    const observations = await request(app.getHttpServer())
      .get(`/health/documents/${documentId}/observations`)
      .set(bearer(owner.token))
      .expect(200);

    expect(observations.body.observations.map((item: { laboratoryResult: unknown }) => item.laboratoryResult)).toEqual([
      { id: resultId, state: 'PRESENT' },
      { id: null, state: 'NOT_PROMOTED' },
    ]);
  });
});
