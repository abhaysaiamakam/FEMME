import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import {
  CyclePredictionType,
  DocumentStatus,
  DocumentType,
  ExtractionStatus,
  InputChannel,
  RecordSource,
  SharePermissionStatus,
  VerificationStatus,
} from '../src/generated/prisma/client.js';
import { CyclePredictionsService } from '../src/modules/cycle-predictions/cycle-predictions.service.js';
import { HEALTH_RECORD_TABLES, TABLE_REGISTRY } from '../src/modules/health-records/health-record-registry.js';
import { WORKFLOW_PROVENANCE, isValidProvenance, type ProvenanceKind } from '../src/modules/health-records/provenance.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { expectDbError } from './helpers/db-error.js';

const PDF = Buffer.from('%PDF-1.7\nFEMME provenance fixture\n%%EOF');
const FORM_PROVENANCE = { informationClass: 'USER_REPORTED', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' };

/**
 * M2.1 provenance and verification taxonomy (HDF-001..007, HDF-010,
 * HDF-060/062, FND-029; ADR-041/042) against PostgreSQL.
 */
describe('Provenance taxonomy (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: { userId: string; token: string };
  const userIds: string[] = [];

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function person() {
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    return { userId: account.userId, token: (await login(app, account)).accessToken };
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await person();
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  describe('schema conformance (registry vs live database)', () => {
    it('classifies every table in the database', async () => {
      const tables = await prisma.$queryRaw<Array<{ table_name: string }>>`
        SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'
      `;

      expect(tables.map((row) => row.table_name).sort()).toEqual(Object.keys(TABLE_REGISTRY).sort());
    });

    it('gives every health record owner, required provenance without defaults, the CHECK and the guard trigger', async () => {
      for (const { table, eventTime, recordedAtField, quantities } of HEALTH_RECORD_TABLES) {
        const columns = await prisma.$queryRaw<Array<{ column_name: string; is_nullable: string; column_default: string | null }>>`
          SELECT column_name, is_nullable, column_default FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = ${table}
        `;
        const column = (name: string) => columns.find((entry) => entry.column_name === name);

        expect(column('userId')?.is_nullable, `${table}.userId`).toBe('NO');
        for (const name of ['source', 'verification', 'inputChannel']) {
          expect(column(name), `${table}.${name}`).toMatchObject({ is_nullable: 'NO', column_default: null });
        }

        // HDF-003: the declared event time exists, with the declared presence; the recorded time is the fallback anchor.
        expect(column(eventTime.field), `${table}.${eventTime.field}`).toBeDefined();
        expect(column(eventTime.field)?.is_nullable, `${table}.${eventTime.field}`).toBe(eventTime.alwaysPresent ? 'NO' : 'YES');
        expect(column(recordedAtField)?.is_nullable, `${table}.${recordedAtField}`).toBe('NO');
        for (const quantity of quantities) {
          expect(column(quantity.value), `${table}.${quantity.value}`).toBeDefined();
          if (quantity.unit) expect(column(quantity.unit), `${table}.${quantity.unit}`).toBeDefined();
        }

        const guards = await prisma.$queryRaw<Array<{ name: string }>>`
          SELECT conname AS name FROM pg_constraint WHERE conrelid = ${`"${table}"`}::regclass AND conname = ${`${table}_provenance_valid`}
          UNION ALL
          SELECT tgname FROM pg_trigger WHERE tgrelid = ${`"${table}"`}::regclass AND tgname = ${`${table}_provenance_guard`}
        `;
        expect(guards.map((row) => row.name).sort(), table).toEqual([`${table}_provenance_guard`, `${table}_provenance_valid`]);
      }
    });

    it('enforces exactly the code mapping in the database for all 180 combinations of every kind', async () => {
      let compared = 0;

      for (const kind of ['RECORD', 'LAB_RESULT', 'DOCUMENT', 'PREDICTION'] as ProvenanceKind[]) {
        for (const source of Object.values(RecordSource)) {
          for (const verification of Object.values(VerificationStatus)) {
            for (const inputChannel of Object.values(InputChannel)) {
              const [row] = await prisma.$queryRaw<Array<{ valid: boolean }>>`
                SELECT "femme_provenance_valid"(${kind}, ${source}::"RecordSource", ${verification}::"VerificationStatus", ${inputChannel}::"InputChannel") AS valid
              `;
              expect(row.valid, `${kind} ${source}/${verification}/${inputChannel}`).toBe(
                isValidProvenance(kind, { source, verification, inputChannel }),
              );
              compared += 1;
            }
          }
        }
      }

      expect(compared).toBe(4 * 180);
    });
  });

  describe('every record type exposes server-set provenance', () => {
    it('labels every patient-entered record USER_REPORTED via FORM, on create and on read', async () => {
      const post = (path: string, body: Record<string, unknown>) =>
        http().post(path).set(bearer(owner.token)).send(body).expect(201);

      const condition = (await post('/health/conditions', { name: 'Provenance condition' })).body;
      const event = (await post('/health/events', { type: 'SYMPTOM', title: 'Provenance event', occurredAt: '2026-01-10T10:00:00.000Z' })).body;
      const symptom = (await post('/health/symptoms', { name: 'Headache', startedAt: '2026-01-10T10:00:00.000Z' })).body;
      const cycle = (await post('/health/cycles', { periodStart: '2026-01-01', periodEnd: '2026-01-05' })).body;
      const observation = (await post('/health/reproductive-observations', {
        type: 'BASAL_BODY_TEMPERATURE', observedOn: '2026-01-10', numericValue: 36.5, temperatureUnit: 'CELSIUS', measurementMethod: 'ORAL',
      })).body;
      const measurement = (await post('/health/measurements', { type: 'WEIGHT', value: 64.25, unit: 'kg', measuredAt: '2026-01-10T10:00:00.000Z' })).body;
      const medication = (await post('/health/medications', { name: 'Provenance medication' })).body;
      const schedule = (await post(`/health/medications/${medication.id}/schedules`, {
        frequencyType: 'DAILY', timesOfDay: ['08:00'], startsAt: '2026-01-01T00:00:00.000Z', timezone: 'Asia/Kolkata',
      })).body;
      const dose = (await post(`/health/medications/${medication.id}/doses`, { status: 'TAKEN', takenAt: '2026-01-10T08:00:00.000Z' })).body;
      const reaction = (await post(`/health/medications/${medication.id}/reactions`, { name: 'Nausea', startedAt: '2026-01-10T10:00:00.000Z' })).body;

      const created = { condition, event, symptom, cycle, observation, measurement, medication, schedule, dose, reaction };
      for (const [name, record] of Object.entries(created)) {
        expect(record.provenance, name).toEqual(FORM_PROVENANCE);
      }

      // Reads carry the same provenance.
      const reads = [
        `/health/conditions/${condition.id}`,
        `/health/events/${event.id}`,
        `/health/symptoms/${symptom.id}`,
        `/health/cycles/${cycle.id}`,
        `/health/reproductive-observations/${observation.id}`,
        `/health/measurements/${measurement.id}`,
        `/health/medications/${medication.id}`,
      ];
      for (const path of reads) {
        const read = await http().get(path).set(bearer(owner.token)).expect(200);
        expect(read.body.provenance, path).toEqual(FORM_PROVENANCE);
      }

      // The stored rows match what the API reports.
      const stored = await prisma.medicationSchedule.findUniqueOrThrow({ where: { id: schedule.id } });
      expect(stored).toMatchObject({ source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' });
    });

    it('labels uploaded documents USER_REPORTED via DOCUMENT', async () => {
      const uploaded = await http()
        .post('/health/documents')
        .set(bearer(owner.token))
        .field('type', DocumentType.LAB_REPORT)
        .attach('file', PDF, { filename: 'provenance.pdf', contentType: 'application/pdf' })
        .expect(201);

      expect(uploaded.body.provenance).toEqual({ ...FORM_PROVENANCE, inputChannel: 'DOCUMENT' });
      const listed = await http().get('/health/documents').set(bearer(owner.token)).expect(200);
      expect(listed.body.data.find((doc: { id: string }) => doc.id === uploaded.body.id).provenance.inputChannel).toBe('DOCUMENT');
    });

    it('labels predictions SYSTEM_CALCULATED via SYSTEM', async () => {
      const policy = await prisma.consentPolicy.create({
        data: {
          type: 'AI_PROCESSING', purposeKey: 'CYCLE_PREDICTION', version: `e2e-${randomUUID()}`,
          title: 'E2E prediction policy', summary: 'E2E', policyText: 'E2E prediction policy text.',
          status: 'ACTIVE', effectiveAt: new Date(Date.now() - 1_000),
        },
      });

      try {
        await http().post('/consent/grant').set(bearer(owner.token)).send({ policyId: policy.id, accepted: true }).expect(201);
        const prediction = await app.get(CyclePredictionsService).createPrediction(owner.userId, {
          type: CyclePredictionType.NEXT_PERIOD, predictedDate: '2026-12-01', confidence: 0.8, algorithmVersion: 'e2e-provenance',
        });

        const read = await http().get(`/health/cycle-predictions/${prediction.id}`).set(bearer(owner.token)).expect(200);
        expect(read.body.provenance).toEqual({
          informationClass: 'SYSTEM_CALCULATED', source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', inputChannel: 'SYSTEM',
        });
      } finally {
        await prisma.cyclePrediction.deleteMany({ where: { userId: owner.userId } });
        await prisma.healthConsent.deleteMany({ where: { policyId: policy.id } }).catch(() => undefined);
      }
    });

    it('keeps extracted evidence separate and labels the confirmed lab result USER_CONFIRMED via DOCUMENT with its links', async () => {
      const patient = await person();
      const document = await prisma.medicalDocument.create({
        data: {
          ...WORKFLOW_PROVENANCE.documentUpload,
          userId: patient.userId, type: DocumentType.LAB_REPORT, status: DocumentStatus.AWAITING_REVIEW,
          originalFilename: 'lab.pdf', mimeType: 'application/pdf', fileSize: BigInt(10), storageKey: `e2e-provenance/${randomUUID()}.pdf`,
        },
      });
      const extraction = await prisma.documentExtraction.create({
        data: { documentId: document.id, status: ExtractionStatus.NEEDS_REVIEW },
      });
      const observation = await prisma.documentObservation.create({
        data: {
          extractionId: extraction.id, position: 0, sourcePage: 1,
          originalTestName: 'Hemoglobin', originalValue: '13.5', originalUnit: 'g/dL', originalEvidence: 'Hemoglobin 13.5 g/dL',
        },
      });

      const before = await http().get(`/health/documents/${document.id}/observations`).set(bearer(patient.token)).expect(200);
      expect(before.body.observations[0].evidence).toEqual({ kind: 'EXTRACTED_EVIDENCE', informationClass: 'AI_EXTRACTED', reviewState: 'PENDING_REVIEW' });
      // Evidence is never given health-record provenance.
      expect(before.body.observations[0].provenance).toBeUndefined();

      await http()
        .post(`/health/documents/${document.id}/observations/${observation.id}/review`)
        .set(bearer(patient.token))
        .send({ action: 'CONFIRMED' })
        .expect(200);

      const after = await http().get(`/health/documents/${document.id}/observations`).set(bearer(patient.token)).expect(200);
      expect(after.body.observations[0].evidence).toMatchObject({ informationClass: 'USER_CONFIRMED', reviewState: 'USER_CONFIRMED' });

      const result = await prisma.laboratoryResult.findUniqueOrThrow({ where: { sourceObservationId: observation.id } });
      expect(result).toMatchObject({
        source: 'AI_EXTRACTED', verification: 'USER_CONFIRMED', inputChannel: 'DOCUMENT',
        sourceDocumentId: document.id, sourceObservationId: observation.id,
      });

      const timeline = await http().get('/health/timeline').set(bearer(patient.token)).expect(200);
      const lab = timeline.body.data.find((item: { provenance: { sourceId: string } }) => item.provenance.sourceId === result.id);
      expect(lab.provenance).toMatchObject({ informationClass: 'USER_CONFIRMED', inputChannel: 'DOCUMENT', source: 'AI_EXTRACTED' });
      expect(lab.relationships).toMatchObject({ documentId: document.id, observationId: observation.id });
    });

    it('shows provenance on shared reads and keeps share authorisation unchanged', async () => {
      const patient = await person();
      const clinician = await person();
      const measurement = (
        await http().post('/health/measurements').set(bearer(patient.token))
          .send({ type: 'WEIGHT', value: 60, unit: 'kg', measuredAt: '2026-01-10T10:00:00.000Z' }).expect(201)
      ).body;

      // Unchanged behaviour: no share, no access.
      await http().get(`/health/measurements/shared/${patient.userId}`).set(bearer(clinician.token)).expect(403);

      await prisma.sharePermission.create({
        data: {
          ownerId: patient.userId, recipientId: clinician.userId, scopes: ['MEASUREMENTS'], purposeKey: 'CLINICAL_CARE',
          status: SharePermissionStatus.ACTIVE, grantedAt: new Date(), acceptedAt: new Date(),
        },
      });

      const shared = await http().get(`/health/measurements/shared/${patient.userId}`).set(bearer(clinician.token)).expect(200);
      const row = (shared.body.data ?? shared.body).find((item: { id: string }) => item.id === measurement.id);
      expect(row.provenance).toEqual(FORM_PROVENANCE);
    });

    it('returns the derived class and channel in every timeline row with provenance', async () => {
      const timeline = await http().get('/health/timeline').set(bearer(owner.token)).expect(200);
      expect(timeline.body.data.length).toBeGreaterThan(5);

      for (const item of timeline.body.data as Array<{ type: string; provenance: Record<string, unknown> }>) {
        if (item.provenance.source) {
          expect(item.provenance.informationClass, item.type).toEqual(expect.any(String));
          expect(item.provenance.inputChannel, item.type).toEqual(expect.any(String));
        }
      }
    });
  });

  describe('provenance cannot be claimed or overwritten by clients', () => {
    const forged = { source: 'CLINICIAN_ENTERED', verification: 'CLINICIAN_CONFIRMED', inputChannel: 'CONNECTED_DATA' };

    it('rejects provenance fields on every create and update route', async () => {
      const event = (
        await http().post('/health/events').set(bearer(owner.token))
          .send({ type: 'SYMPTOM', title: 'Original', occurredAt: '2026-01-10T10:00:00.000Z' }).expect(201)
      ).body;

      const creates: Array<[string, Record<string, unknown>]> = [
        ['/health/conditions', { name: 'x' }],
        ['/health/events', { type: 'SYMPTOM', title: 'x', occurredAt: '2026-01-10T10:00:00.000Z' }],
        ['/health/symptoms', { name: 'x', startedAt: '2026-01-10T10:00:00.000Z' }],
        ['/health/cycles', { periodStart: '2026-02-01' }],
        ['/health/measurements', { type: 'WEIGHT', value: 1, unit: 'kg', measuredAt: '2026-01-10T10:00:00.000Z' }],
        ['/health/medications', { name: 'x' }],
      ];

      for (const [path, body] of creates) {
        for (const [field, value] of Object.entries(forged)) {
          const response = await http().post(path).set(bearer(owner.token)).send({ ...body, [field]: value });
          expect(response.status, `${path} with ${field}`).toBe(400);
        }
      }

      for (const [field, value] of Object.entries(forged)) {
        await http().patch(`/health/events/${event.id}`).set(bearer(owner.token)).send({ title: 'Edited', [field]: value }).expect(400);
      }

      const stored = await prisma.healthEvent.findUniqueOrThrow({ where: { id: event.id } });
      expect(stored).toMatchObject({ title: 'Original', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' });
    });

    it('keeps provenance immutable and well-formed in the database itself', async () => {
      const base = { userId: owner.userId, type: 'OTHER' as const, title: 'DB guard', occurredAt: new Date() };

      await expectDbError(prisma.healthEvent.create({ data: { ...base, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'UNRECORDED' } }), /reserved for records created before M2.1/);
      await expectDbError(prisma.healthEvent.create({ data: { ...base, source: 'USER_ENTERED', verification: 'USER_CONFIRMED', inputChannel: 'FORM' } }), /provenance_valid/);
      await expectDbError(prisma.healthEvent.create({ data: { ...base, source: 'AI_EXTRACTED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' } }), /provenance_valid/);
      await expectDbError(prisma.healthEvent.create({ data: { ...base, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' } }), /provenance_valid/);

      const event = await prisma.healthEvent.create({ data: { ...base, ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
      await expectDbError(prisma.healthEvent.update({ where: { id: event.id }, data: { inputChannel: 'VOICE' } }), /immutable/);
      await expectDbError(prisma.healthEvent.update({ where: { id: event.id }, data: { source: 'CLINICIAN_ENTERED' } }), /immutable/);

      // Verification only moves forward. A clinician-confirmed record is representable (ADR-041) but
      // no workflow confirms one yet (M9.2): a patient edit can never confer it (M2.2, refinement F).
      await expectDbError(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.userId, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
          await tx.healthEvent.update({ where: { id: event.id }, data: { verification: 'CLINICIAN_CONFIRMED' } });
        }),
      /never confers clinician verification/);
      const confirmed = await prisma.healthEvent.create({ data: { ...base, source: 'USER_ENTERED', verification: 'CLINICIAN_CONFIRMED', inputChannel: 'FORM' } });
      await expectDbError(prisma.healthEvent.update({ where: { id: confirmed.id }, data: { verification: 'UNVERIFIED' } }), /verification transition/);
      await expectDbError(prisma.healthEvent.update({ where: { id: event.id }, data: { title: 'Changed without context' } }), /Revision context required/);

      await expectDbError(prisma.cyclePrediction.create({
        data: {
          userId: owner.userId, type: 'NEXT_PERIOD', predictedDate: new Date('2026-12-01'),
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
        },
      }), /provenance_valid/);

      // AI-extracted lab results must link their evidence.
      await expectDbError(prisma.laboratoryResult.create({
        data: { userId: owner.userId, testName: 'Hb', ...WORKFLOW_PROVENANCE.documentReviewConfirmation },
      }), /must link their source document/);
    });
  });
});
