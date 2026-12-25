import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, ConsentType, StaffRole } from '../src/generated/prisma/client.js';
import { CheckInFollowUpsService } from '../src/modules/check-ins/check-in-follow-ups.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createTextPdf } from './helpers/lab-report-pdf.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough } from './helpers/scratch-database.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer } from './helpers/staff-flow.js';

const REPORT = ['LABORATORY REPORT', 'Reference Range', 'Hemoglobin 13.5 g/dL 12.0 - 16.0', 'Ferritin 18 ng/mL 15 - 150', 'Vitamin B12 450 pg/mL 200 - 900'];

/** M5.5 stage C: each document's history, the evidence beside each value, correction counts and the profile summary. Synthetic data. */
describe('document history (e2e, M5.5 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let policyId: string;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const her = { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
    await http().post('/consent/grant').set(her.auth).send({ policyId, accepted: true }).expect(201);
    return her;
  };
  type Her = Awaited<ReturnType<typeof account>>;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    policyId = (
      await prisma.consentPolicy.create({
        data: { type: ConsentType.DOCUMENT_PROCESSING, purposeKey: 'DOCUMENT_REVIEW', version: `e2e-${randomUUID()}`, title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1000) },
      })
    ).id;
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    await removeTestStaff(prisma);
    await app.close();
  });

  const read = async (her: Her) => {
    const id = (await http().post('/health/documents').set(her.auth).field('type', 'LAB_REPORT').attach('file', createTextPdf([...REPORT, randomUUID()]), { filename: 'a.pdf', contentType: 'application/pdf' }).expect(201)).body.id as string;
    await http().post(`/health/documents/${id}/process`).set(her.auth).expect(202);
    for (let i = 0; i < 600 && (await prisma.medicalDocument.findUniqueOrThrow({ where: { id } })).status !== 'AWAITING_REVIEW'; i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    const view = (await http().get(`/health/documents/${id}/observations`).set(her.auth).expect(200)).body;
    return { id, view, observations: view.observations as Array<{ id: string; original: { testName: string } }> };
  };
  const events = async (her: Her, id: string) => (await http().get(`/health/documents/${id}/events`).set(her.auth).expect(200)).body.events as Array<{ kind: string; reconstructed: boolean; detail: Record<string, string> | null; occurredAt: string }>;
  const review = (her: Her, id: string, observationId: string, body: Record<string, unknown>) => http().post(`/health/documents/${id}/observations/${observationId}/review`).set(her.auth).send(body);

  describe('the history of a document (DOC-008)', () => {
    it('records each step when it happens, in order, with ids only', async () => {
      const her = await account();
      const { id, observations } = await read(her);
      const [a, b, c] = observations;
      await review(her, id, a.id, { action: 'CONFIRMED' }).expect((r) => expect(r.status).toBeLessThan(300));
      await review(her, id, b.id, { action: 'CORRECTED', value: '19' }).expect((r) => expect(r.status).toBeLessThan(300));
      await review(her, id, c.id, { action: 'REJECTED' }).expect((r) => expect(r.status).toBeLessThan(300));
      await http().patch(`/health/documents/${id}/type`).set(her.auth).send({ type: 'OTHER', expectedType: 'LAB_REPORT' }).expect(200);
      const tag = (await http().post(`/health/documents/${id}/tags`).set(her.auth).send({ kind: 'CUSTOM', label: 'Synthetic label' }).expect((r) => expect(r.status).toBeLessThan(300))).body;
      await http().delete(`/health/documents/${id}/tags/${tag.tags[0].id}`).set(her.auth).expect((r) => expect(r.status).toBeLessThan(300));
      await http().patch(`/health/documents/${id}/archive`).set(her.auth).expect(200);
      const history = await events(her, id);
      expect(history.map((event) => event.kind)).toEqual(['UPLOADED', 'PROCESSING_REQUESTED', 'READ', 'VALUE_CONFIRMED', 'VALUE_CORRECTED', 'VALUE_REJECTED', 'REVIEW_FINISHED', 'TYPE_CHANGED', 'TAG_ADDED', 'TAG_REMOVED', 'ARCHIVED']);
      expect(history.every((event) => !event.reconstructed)).toBe(true);
      expect(history[3].detail).toEqual({ observationId: a.id });
      expect(history[7].detail).toEqual({ previousType: 'LAB_REPORT', newType: 'OTHER' });
      expect(history[8].detail).toEqual({ tagKind: 'CUSTOM' });
      // never a value, a name she wrote or text from the document
      const details = history.map((event) => event.detail).filter(Boolean) as Array<Record<string, string>>;
      expect(JSON.stringify(details)).not.toMatch(/hemoglobin|ferritin|vitamin|13\.5|synthetic label|a\.pdf/i);
      for (const detail of details) for (const value of Object.values(detail)) expect(value, JSON.stringify(detail)).toMatch(/^[a-z0-9]{20,}$|^[A-Z][A-Z_]+$|^[a-z0-9.-]+\/\d+\.\d+\.\d+$/);
    });

    it('records nothing for an action that was refused', async () => {
      const her = await account();
      const { id, observations } = await read(her);
      const before = (await events(her, id)).length;
      await review(her, id, observations[0].id, { action: 'NOT_AN_ACTION' }).expect(400);
      await http().patch(`/health/documents/${id}/type`).set(her.auth).send({ type: 'OTHER', expectedType: 'PRESCRIPTION' }).expect(409);
      expect(await events(her, id)).toHaveLength(before);
    });

    it('is hers alone, and cannot be changed or removed except with the document', async () => {
      const her = await account();
      const other = await account();
      const { id } = await read(her);
      await http().get(`/health/documents/${id}/events`).set(other.auth).expect(404);
      await http().get(`/health/documents/${randomUUID()}/events`).set(her.auth).expect(404);
      await http().get(`/health/documents/${id}/events`).expect(401);
      const [first] = await prisma.documentEvent.findMany({ where: { documentId: id } });
      await expect(prisma.documentEvent.update({ where: { id: first.id }, data: { kind: 'ARCHIVED' } })).rejects.toThrow(/never changed/);
      await expect(prisma.documentEvent.delete({ where: { id: first.id } })).rejects.toThrow(/only with their document/);
      await prisma.medicalDocument.delete({ where: { id } });
      expect(await prisma.documentEvent.count({ where: { documentId: id } })).toBe(0);
    });

    it('includes the reminder she asked for after reviewing it', async () => {
      const her = await account();
      const { id, observations } = await read(her);
      await http().put('/check-in-schedules/preferences').set(her.auth).send({ inactivityPrompts: true, labFollowUpEnabled: true, labFollowUpDays: 1 }).expect(200);
      for (const observation of observations) await review(her, id, observation.id, { action: 'CONFIRMED' }).expect((r) => expect(r.status).toBeLessThan(300));
      const followUps = app.get(CheckInFollowUpsService);
      await followUps.planAll();
      const reminder = await prisma.labFollowUpReminder.findUniqueOrThrow({ where: { documentId: id } });
      await followUps.sendDue(reminder.dueAt);
      expect((await events(her, id)).at(-1)!.kind).toBe('FOLLOW_UP_SENT');
    });
  });

  describe('evidence beside each value (DOC-029)', () => {
    it('says how many pages were read and where the original is', async () => {
      const her = await account();
      const { id, view } = await read(her);
      expect(view).toMatchObject({ pageCount: 1, original: { url: `/health/documents/${id}/download` } });
      expect(view.observations[0].original).toMatchObject({ sourcePage: 1, evidence: expect.stringContaining('Hemoglobin') });
    });
  });

  describe('correction counts (DOC-062)', () => {
    it('counts each review by day and pipeline version, with no person, document or value', async () => {
      const her = await account();
      const { id, observations } = await read(her);
      const version = (await prisma.documentExtraction.findFirstOrThrow({ where: { documentId: id } })).processingVersion!;
      const day = new Date(new Date().toISOString().slice(0, 10));
      const before = (await prisma.extractionCorrectionCount.findUnique({ where: { day_processingVersion: { day, processingVersion: version } } })) ?? { confirmed: 0, corrected: 0, rejected: 0 };
      await review(her, id, observations[0].id, { action: 'CONFIRMED' }).expect((r) => expect(r.status).toBeLessThan(300));
      await review(her, id, observations[1].id, { action: 'CORRECTED', value: '20' }).expect((r) => expect(r.status).toBeLessThan(300));
      await review(her, id, observations[2].id, { action: 'CORRECTED', value: '400' }).expect((r) => expect(r.status).toBeLessThan(300));
      const after = await prisma.extractionCorrectionCount.findUniqueOrThrow({ where: { day_processingVersion: { day, processingVersion: version } } });
      // uneven on purpose, so that a count in the wrong column shows
      expect([after.confirmed - before.confirmed, after.corrected - before.corrected, after.rejected - before.rejected]).toEqual([1, 2, 0]);
      expect(Object.keys(after).sort()).toEqual(['confirmed', 'corrected', 'day', 'id', 'processingVersion', 'rejected', 'updatedAt']);
    });

    it('are shown to staff who monitor the service, suppressed below five, and to no one else', async () => {
      const her = await account();
      const monitor = await createStaff(app, prisma, [StaffRole.SECURITY], 'ecc-monitor');
      const support = await createStaff(app, prisma, [StaffRole.SUPPORT], 'ecc-support');
      await prisma.extractionCorrectionCount.upsert({ where: { day_processingVersion: { day: new Date('2026-01-05'), processingVersion: 'e2e-small' } }, create: { day: new Date('2026-01-05'), processingVersion: 'e2e-small', confirmed: 2, corrected: 1, rejected: 0 }, update: {} });
      await prisma.extractionCorrectionCount.upsert({ where: { day_processingVersion: { day: new Date('2026-01-05'), processingVersion: 'e2e-big' } }, create: { day: new Date('2026-01-05'), processingVersion: 'e2e-big', confirmed: 8, corrected: 1, rejected: 1 }, update: {} });
      const body = (await http().get('/staff/intelligence/extraction-corrections?from=2026-01-01&to=2026-01-31').set(staffBearer(monitor.token)).expect(200)).body;
      expect(body.minimumShown).toBe(5);
      expect(body.days.find((d: { processingVersion: string }) => d.processingVersion === 'e2e-small')).toEqual({ day: '2026-01-05', processingVersion: 'e2e-small', suppressed: true });
      expect(body.days.find((d: { processingVersion: string }) => d.processingVersion === 'e2e-big')).toMatchObject({ suppressed: false, confirmed: 8, total: 10, correctedOrRejectedShare: 0.2 });
      await http().get('/staff/intelligence/extraction-corrections?from=2026-01-01&to=2026-12-31').set(staffBearer(monitor.token)).expect(400);
      await http().get('/staff/intelligence/extraction-corrections?from=2026-02-01&to=2026-01-01').set(staffBearer(monitor.token)).expect(400);
      await http().get('/staff/intelligence/extraction-corrections?from=2026-01-01&to=2026-01-31').set(staffBearer(support.token)).expect(403);
      await http().get('/staff/intelligence/extraction-corrections?from=2026-01-01&to=2026-01-31').set(her.auth).expect(401);
    });
  });

  describe('her records on her profile (IDN-010, IDN-011)', () => {
    it('counts her documents by type, lists the five latest, leaves archived ones out, and groups her results', async () => {
      const her = await account();
      const { id, observations } = await read(her);
      for (const observation of observations) await review(her, id, observation.id, { action: 'CONFIRMED' }).expect((r) => expect(r.status).toBeLessThan(300));
      const archived = (await http().post('/health/documents').set(her.auth).field('type', 'PRESCRIPTION').attach('file', createTextPdf(['Synthetic', randomUUID()]), { filename: 'b.pdf', contentType: 'application/pdf' }).expect(201)).body.id as string;
      await http().patch(`/health/documents/${archived}/archive`).set(her.auth).expect(200);
      const summary = (await http().get('/health/profile/me/records-summary').set(her.auth).expect(200)).body;
      expect(summary.documents).toMatchObject({ total: 1, byType: { LAB_REPORT: 1 } });
      expect(summary.documents.recent.map((d: { id: string }) => d.id)).toEqual([id]);
      expect(summary.laboratoryResults.total).toBe(3);
      expect(summary.laboratoryResults.panels.map((p: { panel: string }) => p.panel)).toEqual(['IRON', 'BLOOD_COUNT', 'VITAMINS']);
      const other = await account();
      expect((await http().get('/health/profile/me/records-summary').set(other.auth).expect(200)).body.documents.total).toBe(0);
      await http().get('/health/profile/me/records-summary').expect(401);
    });
  });

  it('the migration reconstructs the history of existing documents and their counts, marked so', async () => {
    const db = await createScratchDatabase('femme_m55c_migration');
    try {
      expect(migrateDeploy(db.url).ok).toBe(true);
      await rollbackThrough(db, '20261211020000_document_events');
      await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@synthetic.test','x','ACTIVE',NOW())`);
      await db.exec(`INSERT INTO "MedicalDocument" ("id","userId","type","status","originalFilename","mimeType","fileSize","storageKey","source","verification","inputChannel","uploadedAt","updatedAt") VALUES ('d1','u1','LAB_REPORT','CONFIRMED','a.pdf','application/pdf',10,'k1','USER_ENTERED','UNVERIFIED','DOCUMENT','2026-01-01T08:00:00Z',NOW())`);
      await db.exec(`INSERT INTO "DocumentExtraction" ("id","documentId","status","processingVersion","reviewedAt","createdAt","updatedAt") VALUES ('e1','d1','COMPLETED','v-test','2026-01-03T08:00:00Z','2026-01-01T09:00:00Z','2026-01-03T08:00:00Z')`);
      await db.exec(`INSERT INTO "DocumentObservation" ("id","extractionId","position","originalTestName","originalValue","originalEvidence","sourcePage","reviewStatus","createdAt","updatedAt") VALUES ('o1','e1',0,'X','1','X 1',1,'USER_CONFIRMED','2026-01-01T09:05:00Z',NOW())`);
      await db.exec(`INSERT INTO "DocumentObservationReview" ("id","observationId","actorId","reviewerRole","action","createdAt") VALUES ('r1','o1','u1','PATIENT','CONFIRMED','2026-01-02T08:00:00Z')`);
      expect(migrateDeploy(db.url).ok).toBe(true);
      const rows = await db.query<{ kind: string; reconstructed: boolean; approximate: boolean; at: string }>(`SELECT "kind"::text, "reconstructed", "approximate", to_char("occurredAt", 'YYYY-MM-DD HH24:MI') AS "at" FROM "DocumentEvent" ORDER BY "occurredAt"`);
      expect(rows.map((r) => [r.kind, r.reconstructed, r.approximate, r.at])).toEqual([
        ['UPLOADED', true, false, '2026-01-01 08:00'],
        ['PROCESSING_REQUESTED', true, false, '2026-01-01 09:00'],
        ['READ', true, false, '2026-01-01 09:05'],
        ['VALUE_CONFIRMED', true, false, '2026-01-02 08:00'],
        ['REVIEW_FINISHED', true, false, '2026-01-03 08:00'],
      ]);
      expect(await db.query(`SELECT "confirmed","corrected","rejected" FROM "ExtractionCorrectionCount" WHERE "processingVersion" = 'v-test'`)).toEqual([{ confirmed: 1, corrected: 0, rejected: 0 }]);
      await expect(db.exec(`UPDATE "DocumentEvent" SET "kind" = 'ARCHIVED' WHERE "kind" = 'UPLOADED'`)).rejects.toThrow(/never changed/);
      await expect(db.exec(`DELETE FROM "DocumentEvent" WHERE "kind" = 'UPLOADED'`)).rejects.toThrow(/only with their document/);
      await db.exec(`INSERT INTO "DocumentEvent" ("id","userId","documentId","kind","occurredAt") VALUES ('live','u1','d1','ARCHIVED',NOW())`);
      await expect(rollbackThrough(db, '20261211020000_document_events')).rejects.toThrow(/recorded since the migration/);
    } finally {
      await db.drop();
    }
  }, 240_000);
});
