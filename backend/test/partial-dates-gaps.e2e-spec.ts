import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** Tests added after the M2.8 mutation run (stage E): each closes a survivor that showed a real gap. */
describe('Partial dates: gaps found by mutation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: { id: string; token: string };
  const userIds: string[] = [];

  const bearer = () => ({ Authorization: `Bearer ${owner.token}` });
  const http = () => request(app.getHttpServer());
  const day = (value: string) => ({ precision: 'DAY', value });
  const UNKNOWN = { precision: 'UNKNOWN', value: null };
  const medication = async (extra: object = {}) => (await http().post('/health/medications').set(bearer()).send({ name: 'M', ...extra }).expect(201)).body;
  const result = (extra: object = {}) =>
    prisma.laboratoryResult.create({ data: { userId: owner.id, testName: 'TSH', value: 2, ...WORKFLOW_PROVENANCE.patientStructuredEntry, ...extra } });
  const entriesOf = async (id: string) =>
    ((await http().get('/health/timeline?limit=100').set(bearer()).expect(200)).body.data as Array<{ type: string; dateBasis: string; provenance: { sourceId: string } }>)
      .filter((item) => item.provenance.sourceId === id)
      .map((item) => `${item.type}:${item.dateBasis}`)
      .sort();

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    owner = { id: account.userId, token: (await login(app, account)).accessToken };
  }, 60_000);

  beforeEach(async () => {
    await prisma.laboratoryResult.deleteMany({ where: { userId: owner.id } });
    await prisma.medication.deleteMany({ where: { userId: owner.id } });
    await prisma.medicalDocument.deleteMany({ where: { userId: owner.id } });
    await prisma.symptomEntry.deleteMany({ where: { userId: owner.id } });
    await prisma.measurement.deleteMany({ where: { userId: owner.id } });
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  it('refuses, never fails, a legacy value that passes ISO-8601 checking but cannot be read', async () => {
    const made = await medication();
    // Legacy values are accepted exactly as before M2.8, so what the runtime can read is kept; what it cannot is a 400.
    const unreadable = ['2026-W01', '2026-W01-1', '2026-13-01', '2026-01-01T99:00:00Z'].filter((value) => Number.isNaN(Date.parse(value)));
    expect(unreadable.length).toBeGreaterThan(1);
    for (const value of unreadable) {
      for (const send of [
        () => http().post('/health/symptoms').set(bearer()).send({ name: 'x', startedAt: value }),
        () => http().post('/health/measurements').set(bearer()).send({ type: 'WEIGHT', value: 1, unit: 'kg', measuredAt: value }),
        () => http().post('/health/measurements/blood-pressure').set(bearer()).send({ systolic: 120, diastolic: 80, unit: 'mmHg', measuredAt: value }),
        () => http().post('/health/medications').set(bearer()).send({ name: 'x', startedAt: value }),
        () => http().patch(`/health/medications/${made.id}`).set(bearer()).send({ prescribedAt: value }),
        () => http().post(`/health/medications/${made.id}/reactions`).set(bearer()).send({ name: 'x', startedAt: value }),
      ]) {
        const response = await send();
        expect(response.status, `${value} ${JSON.stringify(response.body)}`).toBe(400);
      }
    }
    expect(await prisma.symptomEntry.count({ where: { userId: owner.id } })).toBe(0);
    expect(await prisma.measurement.count({ where: { userId: owner.id } })).toBe(0);
  });

  it('corrects the prescription date, and an end given as a period is still a status change', async () => {
    const made = await medication({ prescribedAt: '2026-01-01T00:00:00.000Z', startedOn: day('2026-01-02') });
    const prescribed = (await http().patch(`/health/medications/${made.id}`).set(bearer()).send({ prescribedOn: day('2025-12-30') }).expect(200)).body;
    expect(prescribed.prescribedOn).toEqual(day('2025-12-30'));

    await http().patch(`/health/medications/${made.id}`).set(bearer()).send({ status: 'COMPLETED', endedOn: day('2026-02-01') }).expect(200);
    const revisions = await prisma.recordRevision.findMany({ where: { recordId: made.id }, orderBy: { revision: 'asc' } });
    expect(revisions.map((revision) => revision.reasonCode)).toEqual(['USER_EDIT', 'STATUS_CHANGE']);
  });

  it('lists results with no collection date newest saved first, and names only the date she sent in the audit', async () => {
    const older = await result({ createdAt: new Date('2026-01-01T00:00:00.000Z'), id: `z-${randomUUID()}` });
    const newer = await result({ createdAt: new Date('2026-02-01T00:00:00.000Z'), id: `a-${randomUUID()}` });
    const list = (await http().get('/health/laboratory-results').set(bearer()).expect(200)).body as Array<{ id: string }>;
    expect(list.map((row) => row.id)).toEqual([newer.id, older.id]);

    await http().patch(`/health/laboratory-results/${older.id}`).set(bearer()).send({ collectedOn: day('2025-11-11') }).expect(200);
    const audit = await prisma.auditEvent.findFirst({ where: { resourceId: older.id, action: 'UPDATE' } });
    expect((audit!.metadata as { changedFields: string[] }).changedFields).toEqual(['collectedOn']);
  });

  it('shows a report or document date on the timeline once when it is the same, and says what a date is based on', async () => {
    const same = await result({ collectedAt: new Date('2026-03-01T00:00:00.000Z'), reportedAt: new Date('2026-03-01T00:00:00.000Z') });
    expect(await entriesOf(same.id)).toEqual(['LABORATORY_RESULT:COLLECTED_AT']);
    const reportedOnly = await result({ reportedAt: new Date('2026-03-02T00:00:00.000Z') });
    expect(await entriesOf(reportedOnly.id)).toEqual(['LABORATORY_RESULT:REPORTED_AT']);

    const uploaded = new Date('2026-03-03T10:00:00.000Z');
    const document = await prisma.medicalDocument.create({
      data: {
        userId: owner.id, type: 'LAB_REPORT', originalFilename: 'a.pdf', mimeType: 'application/pdf', fileSize: 1,
        storageKey: `e2e/partial-gaps/${randomUUID()}.pdf`, uploadedAt: uploaded, documentDate: uploaded, ...WORKFLOW_PROVENANCE.documentUpload,
      },
    });
    expect(await entriesOf(document.id)).toEqual(['MEDICAL_DOCUMENT:UPLOADED_AT']);

    const unknownStart = await medication({ startedOn: UNKNOWN });
    expect(await entriesOf(unknownStart.id)).toEqual(['MEDICATION:RECORDED_AT']);
  });
});
