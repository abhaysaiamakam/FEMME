import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { DocumentType } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M2.8 stage B: partial dates on medications, laboratory results and documents, through the real application. */
describe('Partial dates on medications, laboratory results and documents (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: { id: string; token: string };
  const userIds: string[] = [];

  const bearer = () => ({ Authorization: `Bearer ${owner.token}` });
  const http = () => request(app.getHttpServer());
  const create = (body: object) => http().post('/health/medications').set(bearer()).send({ name: 'Course', ...body });
  const patch = (id: string, body: object) => http().patch(`/health/medications/${id}`).set(bearer()).send(body);
  const read = async (id: string) => (await http().get(`/health/medications/${id}`).set(bearer()).expect(200)).body;
  const day = (value: string) => ({ precision: 'DAY', value });
  const NOT_CAPTURED = { value: null, precision: 'UNKNOWN', basis: 'NOT_CAPTURED' };
  const STATED = { value: null, precision: 'UNKNOWN', basis: 'USER_REPORTED' };

  const timeline = async (query = '') => (await http().get(`/health/timeline?limit=100${query}`).set(bearer()).expect(200)).body;
  const undated = async () => (await http().get('/health/timeline/undated?limit=100').set(bearer()).expect(200)).body;
  type Item = { type: string; sourceId: string; dateBasis: string; dateMatch?: string; occurredAt: string | null; date: { precision: string; value: string | null } | null };
  const items = (body: { data: Array<Item & { provenance: { sourceId: string } }> }): Item[] => body.data.map((item) => ({ ...item, sourceId: item.provenance.sourceId }));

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
    await prisma.userPreferences.deleteMany({ where: { userId: owner.id } });
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  describe('medications', () => {
    it.each([
      [{ precision: 'YEAR', value: '2019' }],
      [{ precision: 'MONTH', value: '2021-07' }],
      [{ precision: 'DAY', value: '2024-02-29' }],
    ])('keeps a start of %j exactly as precise as given', async (startedOn) => {
      const created = (await create({ startedOn }).expect(201)).body;
      expect(created.startedOn).toEqual(startedOn);
      expect(created.startedAt).toBeNull();
      expect((await read(created.id)).startedOn).toEqual(startedOn);
      const stored = await prisma.medication.findUniqueOrThrow({ where: { id: created.id } });
      expect(stored.startedAt).toBeNull();
      expect(stored.startedPrecision).toBe(startedOn.precision);
    });

    it('keeps the legacy instant as before and shows it as a partial date with the zone it was captured in', async () => {
      const plain = (await create({ startedAt: '2026-01-10T08:30:00.000Z' }).expect(201)).body;
      expect(plain.startedAt).toBe('2026-01-10T08:30:00.000Z');
      expect(plain.startedOn).toEqual({ value: '2026-01-10T08:30:00.000Z', precision: 'DATETIME', timeZone: null, timeZoneSource: 'NOT_CAPTURED' });

      await http().patch('/health/profile/me/preferences').set(bearer()).send({ timeZone: 'Asia/Kolkata' }).expect(200);
      const zoned = (await create({ startedAt: '2026-01-10T08:30:00.000Z' }).expect(201)).body;
      expect(zoned.startedOn).toMatchObject({ timeZone: 'Asia/Kolkata', timeZoneSource: 'PREFERENCE' });

      // The same instant sent again keeps its capture and creates no revision.
      const same = (await patch(plain.id, { startedAt: '2026-01-10T08:30:00.000Z' }).expect(200)).body;
      expect(same.startedOn).toMatchObject({ timeZoneSource: 'NOT_CAPTURED' });
      expect(same.revision).toBe(1);
    });

    it('tells a stated unknown from a date never captured, and from "not ended"', async () => {
      const silent = (await create({}).expect(201)).body;
      expect(silent).toMatchObject({ startedOn: NOT_CAPTURED, prescribedOn: NOT_CAPTURED, endedOn: null, startedAt: null });

      const stated = (await create({ startedOn: { precision: 'UNKNOWN', value: null }, endedOn: { precision: 'UNKNOWN', value: null } }).expect(201)).body;
      expect(stated).toMatchObject({ startedOn: STATED, endedOn: STATED, prescribedOn: NOT_CAPTURED });

      const cleared = (await patch(stated.id, { startedOn: null, endedAt: null }).expect(200)).body;
      expect(cleared).toMatchObject({ startedOn: NOT_CAPTURED, endedOn: null });
    });

    it('changes between precisions, keeping the earlier value in the revision and listing what she sent', async () => {
      const created = (await create({ startedAt: '2026-01-10T08:30:00.000Z' }).expect(201)).body;
      expect((await patch(created.id, { startedOn: day('2026-01-09') }).expect(200)).body).toMatchObject({ startedAt: null, startedOn: day('2026-01-09'), revision: 2 });
      expect((await patch(created.id, { startedAt: '2026-01-08T00:00:00.000Z' }).expect(200)).body).toMatchObject({ startedAt: '2026-01-08T00:00:00.000Z', revision: 3 });

      const revisions = await prisma.recordRevision.findMany({ where: { recordId: created.id }, orderBy: { revision: 'asc' } });
      expect(revisions[0].snapshot).toMatchObject({ startedPrecision: 'DATETIME' });
      expect(revisions[1].snapshot).toMatchObject({ startedPrecision: 'DAY', startedOn: '2026-01-09' });
      const audits = await prisma.auditEvent.findMany({ where: { resourceId: created.id, action: 'UPDATE' }, orderBy: { occurredAt: 'asc' } });
      expect(audits.map((audit) => (audit.metadata as { changedFields: string[] }).changedFields)).toEqual([['startedOn'], ['startedAt']]);
    });

    it('refuses an end only when it is certainly before the start', async () => {
      await create({ startedOn: { precision: 'MONTH', value: '2026-03' }, endedOn: { precision: 'MONTH', value: '2026-02' } }).expect(400);
      await create({ startedOn: day('2026-03-10'), endedOn: day('2026-03-09') }).expect(400);
      await create({ startedAt: '2026-03-10T12:00:00.000Z', endedAt: '2026-03-10T11:00:00.000Z' }).expect(400);
      // Overlapping or unknown periods may be in order, so they are accepted.
      await create({ startedOn: { precision: 'YEAR', value: '2026' }, endedOn: { precision: 'MONTH', value: '2026-02' } }).expect(201);
      await create({ startedOn: day('2026-03-10'), endedOn: day('2026-03-10') }).expect(201);
      await create({ startedOn: { precision: 'UNKNOWN', value: null }, endedOn: day('2000-01-01') }).expect(201);
      const created = (await create({ startedOn: day('2026-03-10') }).expect(201)).body;
      await patch(created.id, { endedOn: day('2026-03-01') }).expect(400);
    });

    it('refuses a malformed or mixed date and writes nothing', async () => {
      for (const body of [
        { startedOn: { precision: 'DAY', value: '2026-02-30' } },
        { startedOn: { precision: 'DAY', value: '2026-3-1' } },
        { startedOn: { precision: 'MONTH', value: '2026-13' } },
        { startedOn: { precision: 'YEAR', value: '1899' } },
        { startedOn: { precision: 'UNKNOWN', value: '2026' } },
        { startedOn: { precision: 'WEEK', value: '2026' } },
        { startedOn: { precision: 'DATETIME', value: '2026-01-01T00:00:00' } },
        { startedOn: day('2026-01-01'), startedAt: '2026-01-01T00:00:00.000Z' },
        { startedOn: '2026-01-01' },
        { startedOn: { precision: 'DAY', value: '2026-01-01', basis: 'NOT_CAPTURED' } },
      ]) {
        await create(body).expect(400);
      }
      expect(await prisma.medication.count({ where: { userId: owner.id } })).toBe(0);
    });

    it('bounds a scheduled dose by the whole period of a start or end', async () => {
      const medication = (await create({ startedOn: { precision: 'MONTH', value: '2026-02' } }).expect(201)).body;
      const schedule = (await http().post(`/health/medications/${medication.id}/schedules`).set(bearer())
        .send({ frequencyType: 'DAILY', timesOfDay: ['08:00'], startsAt: '2025-12-01T00:00:00.000Z', timezone: 'Asia/Kolkata' }).expect(201)).body;
      const log = (scheduledFor: string) => http().post(`/health/medications/${medication.id}/doses`).set(bearer()).send({ status: 'SKIPPED', scheduleId: schedule.id, scheduledFor });

      expect((await log('2026-01-15T02:30:00.000Z')).status).toBe(400);
      expect((await log('2026-02-01T02:30:00.000Z')).status).toBe(201);
      expect((await log('2026-02-27T02:30:00.000Z')).status).toBe(201);
    });
  });

  describe('laboratory results', () => {
    const result = (extra: object = {}) =>
      prisma.laboratoryResult.create({ data: { userId: owner.id, testName: 'TSH', value: 2, ...WORKFLOW_PROVENANCE.patientStructuredEntry, ...extra } });
    const correct = (id: string, body: object) => http().patch(`/health/laboratory-results/${id}`).set(bearer()).send(body);

    it('accepts partial collection and report dates and orders the list by the start of the period, unknown last', async () => {
      const a = await result();
      const b = await result({ collectedAt: new Date('2026-03-15T00:00:00.000Z') });
      const c = await result();
      const d = await result();
      await correct(a.id, { collectedOn: { precision: 'MONTH', value: '2026-04' }, reportedOn: day('2026-04-20') }).expect(200);
      await correct(c.id, { collectedOn: { precision: 'YEAR', value: '2025' } }).expect(200);

      const list = (await http().get('/health/laboratory-results').set(bearer()).expect(200)).body as Array<{ id: string; collectedOn: unknown; collectedAt: unknown }>;
      expect(list.map((row) => row.id)).toEqual([a.id, b.id, c.id, d.id]);
      expect(list[0]).toMatchObject({ collectedAt: null, collectedOn: { value: '2026-04', precision: 'MONTH' } });
      expect(list[3].collectedOn).toEqual(NOT_CAPTURED);
    });

    it('refuses a report certainly before the collection, and accepts what may be in order', async () => {
      const row = await result();
      await correct(row.id, { collectedOn: day('2026-04-10'), reportedOn: day('2026-04-09') }).expect(400);
      await correct(row.id, { collectedOn: day('2026-04-10'), reportedOn: { precision: 'MONTH', value: '2026-04' } }).expect(200);
      await correct(row.id, { reportedOn: day('2026-03-01') }).expect(400);
    });

    it('places each on the timeline only as precisely as known', async () => {
      const row = await result();
      await correct(row.id, { collectedOn: { precision: 'MONTH', value: '2026-04' }, reportedOn: { precision: 'UNKNOWN', value: null } }).expect(200);
      const dated = items(await timeline()).filter((item) => item.sourceId === row.id);
      expect(dated.map((item) => [item.type, item.dateBasis])).toEqual([['LABORATORY_RESULT', 'COLLECTED_AT']]);
      expect(dated[0]).toMatchObject({ occurredAt: null, date: { value: '2026-04', precision: 'MONTH' } });
      expect(items(await undated()).filter((item) => item.sourceId === row.id).map((item) => item.type)).toEqual(['LABORATORY_RESULT_REPORTED']);
    });
  });

  describe('documents', () => {
    const upload = (fields: Record<string, string>) => {
      let test = http().post('/health/documents').set(bearer()).field('type', DocumentType.LAB_REPORT);
      for (const [name, value] of Object.entries(fields)) test = test.field(name, value);
      return test.attach('file', Buffer.from('%PDF-1.7\nfixture\n%%EOF'), { filename: 'report.pdf', contentType: 'application/pdf' });
    };

    it('takes a partial date in a multipart upload, the legacy date as before, or nothing', async () => {
      const month = (await upload({ 'documentOn[precision]': 'MONTH', 'documentOn[value]': '2025-11' }).expect(201)).body;
      expect(month).toMatchObject({ documentDate: null, documentOn: { value: '2025-11', precision: 'MONTH' } });

      const unknown = (await upload({ 'documentOn[precision]': 'UNKNOWN' }).expect(201)).body;
      expect(unknown.documentOn).toEqual(STATED);

      const legacy = (await upload({ documentDate: '2025-11-05' }).expect(201)).body;
      expect(legacy).toMatchObject({ documentDate: '2025-11-05T00:00:00.000Z', documentOn: { precision: 'DATETIME', timeZoneSource: 'NOT_CAPTURED' } });

      const none = (await upload({}).expect(201)).body;
      expect(none).toMatchObject({ documentDate: null, documentOn: NOT_CAPTURED });

      await upload({ 'documentOn[precision]': 'DAY' }).expect(400);
      await upload({ 'documentOn[precision]': 'DAY', 'documentOn[value]': '2025-11-05', documentDate: '2025-11-05' }).expect(400);

      const listed = (await http().get('/health/documents').set(bearer()).expect(200)).body;
      expect((listed.data as Array<{ id: string; documentOn: unknown }>).find((item) => item.id === month.id)!.documentOn).toEqual({ value: '2025-11', precision: 'MONTH' });
      const types = items(await timeline()).filter((item) => item.sourceId === month.id).map((item) => item.type).sort();
      expect(types).toEqual(['MEDICAL_DOCUMENT', 'MEDICAL_DOCUMENT_DATE']);
      expect(items(await undated()).filter((item) => item.sourceId === unknown.id).map((item) => item.type)).toEqual(['MEDICAL_DOCUMENT_DATE']);
      expect(items(await timeline()).filter((item) => item.sourceId === none.id).map((item) => item.type)).toEqual(['MEDICAL_DOCUMENT']);
    });
  });

  describe('timeline periods for medications', () => {
    it('shows a period as a period, falls back to the record date when unknown, and lists a stated unknown end as undated', async () => {
      const dated = (await create({ name: 'Dated', startedOn: { precision: 'YEAR', value: '2020' }, prescribedOn: day('2020-02-03'), endedOn: { precision: 'UNKNOWN', value: null } }).expect(201)).body;
      const silent = (await create({ name: 'Silent' }).expect(201)).body;
      const all = items(await timeline());
      const of = (id: string) => all.filter((item) => item.sourceId === id).map((item) => `${item.type}:${item.dateBasis}`).sort();
      expect(of(dated.id)).toEqual(['MEDICATION:STARTED_AT', 'MEDICATION_PRESCRIBED:PRESCRIBED_AT']);
      expect(of(silent.id)).toEqual(['MEDICATION:RECORDED_AT']);
      expect(items(await undated()).filter((item) => item.sourceId === dated.id).map((item) => item.type)).toEqual(['MEDICATION_ENDED']);

      // A range that overlaps the year finds the period as POSSIBLE; one entirely outside does not.
      const inside = items(await timeline('&from=2020-06-01T00:00:00.000Z&to=2020-07-01T00:00:00.000Z')).filter((item) => item.sourceId === dated.id);
      expect(inside.map((item) => [item.type, item.dateMatch])).toEqual([['MEDICATION', 'POSSIBLE']]);
      expect(items(await timeline('&from=2022-01-01T00:00:00.000Z&to=2022-02-01T00:00:00.000Z')).filter((item) => item.sourceId === dated.id)).toEqual([]);
    });
  });
});
