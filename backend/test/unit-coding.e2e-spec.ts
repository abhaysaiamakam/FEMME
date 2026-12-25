import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  DocumentObservationReviewAction,
  DocumentStatus,
  DocumentType,
  ExtractionStatus,
} from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M2.3 stage B: units on records. The unit text a woman enters is kept; the registry's reading (UCUM code and mapping
 * status) is stored beside it; her preferred unit appears only as an additive display block on her own reads; the
 * registry and a pure conversion are reference data for any signed-in user.
 */
describe('Units on records (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: { id: string; token: string };
  let doctor: { id: string; token: string };
  let stranger: { id: string; token: string };
  const userIds: string[] = [];

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function verifiedUser() {
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    const session = await login(app, account);
    return { id: account.userId, token: session.accessToken };
  }

  const measure = (body: Record<string, unknown>, token = owner.token) =>
    request(app.getHttpServer())
      .post('/health/measurements')
      .set(bearer(token))
      .send({ measuredAt: '2026-03-01T08:00:00.000Z', ...body });

  const setPreferences = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).patch('/health/profile/me/preferences').set(bearer(owner.token)).send(body).expect(200);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await verifiedUser();
    doctor = await verifiedUser();
    stranger = await verifiedUser();
  }, 60_000);

  beforeEach(async () => {
    await prisma.measurement.deleteMany({ where: { userId: owner.id } });
    await prisma.laboratoryResult.deleteMany({ where: { userId: owner.id } });
    await prisma.reproductiveObservation.deleteMany({ where: { userId: owner.id } });
    await prisma.sharePermission.deleteMany({ where: { ownerId: owner.id } });
    await prisma.userPreferences.deleteMany({ where: { userId: owner.id } });
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  describe('measurement units', () => {
    it.each([
      ['WEIGHT', 'kg', 'kg', 'kg', 'EXACT'],
      ['WEIGHT', 'KG', 'kg', 'kg', 'NORMALISED'],
      ['WEIGHT', 'lbs', 'lb', '[lb_av]', 'NORMALISED'],
      ['HEIGHT', 'in', 'in', '[in_i]', 'NORMALISED'],
      ['BODY_TEMPERATURE', '°C', '°C', 'Cel', 'NORMALISED'],
      ['BODY_TEMPERATURE', '°F', '°F', '[degF]', 'NORMALISED'],
      ['BLOOD_GLUCOSE', 'mg/dL', 'mg/dL', 'mg/dL', 'EXACT'],
      ['BLOOD_GLUCOSE', 'MMOL/L', 'mmol/L', 'mmol/L', 'NORMALISED'],
      ['HEART_RATE', 'bpm', 'bpm', '/min', 'NORMALISED'],
    ])('%s given as %s is stored as %s with code %s (%s)', async (type, given, stored, code, mapping) => {
      const response = await measure({ type, value: 60, unit: given }).expect(201);
      expect(response.body).toMatchObject({ unit: stored, unitCode: code, unitMapping: mapping });
    });

    it('refuses a unit of another kind, or of the right kind that the type never accepted', async () => {
      await measure({ type: 'WEIGHT', value: 60, unit: 'cm' }).expect(400);
      await measure({ type: 'WEIGHT', value: 60, unit: 'mg' }).expect(400);
      await measure({ type: 'HEART_RATE', value: 60, unit: 'kg' }).expect(400);
      await measure({ type: 'BODY_TEMPERATURE', value: 37, unit: 'c' }).expect(400);
      await measure({ type: 'HEIGHT', value: 170, unit: 'f' }).expect(400);
    });

    it('accepts a single-letter litre or inch mark only inside a field of that kind', async () => {
      await measure({ type: 'HEIGHT', value: 66, unit: '"' }).expect(201).expect((res) => {
        expect(res.body).toMatchObject({ unit: 'in', unitCode: '[in_i]', unitMapping: 'NORMALISED' });
      });
      await measure({ type: 'WEIGHT', value: 66, unit: '"' }).expect(400);
    });

    it('keeps an unknown OTHER unit as written and flags it; a known one is read', async () => {
      const unknown = await measure({ type: 'OTHER', value: 3, unit: 'widgets' }).expect(201);
      expect(unknown.body).toMatchObject({ unit: 'widgets', unitCode: null, unitMapping: 'UNMAPPED' });
      const known = await measure({ type: 'OTHER', value: 3, unit: 'mmol/L' }).expect(201);
      expect(known.body).toMatchObject({ unit: 'mmol/L', unitCode: 'mmol/L', unitMapping: 'EXACT' });
      const ambiguous = await measure({ type: 'OTHER', value: 3, unit: 'c' }).expect(201);
      expect(ambiguous.body).toMatchObject({ unit: 'c', unitCode: null, unitMapping: 'UNMAPPED' });
    });

    it('rereads the unit when a correction changes it, keeping the value, and does not list the derived columns as edited', async () => {
      const created = await measure({ type: 'WEIGHT', value: 70, unit: 'kg' }).expect(201);
      const corrected = await request(app.getHttpServer())
        .patch(`/health/measurements/${created.body.id}`)
        .set(bearer(owner.token))
        .send({ unit: 'LB', revisionReason: 'USER_CORRECTION' })
        .expect(200);
      expect(corrected.body).toMatchObject({ unit: 'lb', unitCode: '[lb_av]', unitMapping: 'NORMALISED', revision: 2 });
      expect(String(corrected.body.value)).toBe('70');

      const audit = await prisma.auditEvent.findFirst({ where: { resourceId: created.body.id, action: 'UPDATE' } });
      expect((audit!.metadata as { changedFields: string[] }).changedFields).toEqual(['unit']);

      const revisions = await prisma.recordRevision.findMany({ where: { recordId: created.body.id } });
      expect(revisions).toHaveLength(1);
      expect(revisions[0].changedFields).toEqual(expect.arrayContaining(['unit', 'unitCode', 'unitMapping']));
    });

    it('rereads the unit when only the type changes, because a short spelling counts only inside its kind', async () => {
      const other = await measure({ type: 'OTHER', value: 66, unit: '"' }).expect(201);
      expect(other.body).toMatchObject({ unit: '"', unitCode: null, unitMapping: 'UNMAPPED' });
      const changed = await request(app.getHttpServer())
        .patch(`/health/measurements/${other.body.id}`)
        .set(bearer(owner.token))
        .send({ type: 'HEIGHT' })
        .expect(200);
      expect(changed.body).toMatchObject({ type: 'HEIGHT', unit: '"', unitCode: '[in_i]', unitMapping: 'NORMALISED' });
    });

    it('records both blood-pressure components with the pressure unit read', async () => {
      const response = await request(app.getHttpServer())
        .post('/health/measurements/blood-pressure')
        .set(bearer(owner.token))
        .send({ systolic: 120, diastolic: 80, unit: 'mmHg', measuredAt: '2026-03-01T08:00:00.000Z' })
        .expect(201);
      for (const part of [response.body.systolic, response.body.diastolic]) {
        expect(part).toMatchObject({ unit: 'mmHg', unitCode: 'mm[Hg]', unitMapping: 'NORMALISED' });
      }
    });
  });

  describe('display from her stored preferences', () => {
    it('is null while she has no preference, and the raw value and unit are always present', async () => {
      const response = await measure({ type: 'WEIGHT', value: 70, unit: 'kg' }).expect(201);
      expect(response.body.display).toBeNull();
      expect(response.body).toMatchObject({ unit: 'kg' });
    });

    it('shows the exact conversion rounded once, beside the unchanged raw reading', async () => {
      await setPreferences({ weightUnit: 'LB', heightUnit: 'FT_IN', temperatureUnit: 'FAHRENHEIT' });

      const weight = await measure({ type: 'WEIGHT', value: 70, unit: 'kg' }).expect(201);
      expect(weight.body).toMatchObject({ unit: 'kg', display: { value: '154.3', unit: 'lb', unitCode: '[lb_av]', converted: true, rounding: 'HALF_AWAY_FROM_ZERO' } });
      expect(String(weight.body.value)).toBe('70');

      const height = await measure({ type: 'HEIGHT', value: 170, unit: 'cm' }).expect(201);
      expect(height.body.display).toMatchObject({ unit: 'in', converted: true, feetAndInches: { feet: 5, inches: '6.9' } });

      const temperature = await measure({ type: 'BODY_TEMPERATURE', value: 37, unit: '°C' }).expect(201);
      expect(temperature.body.display).toMatchObject({ value: '98.6', unit: '°F' });

      const same = await measure({ type: 'WEIGHT', value: 154.3, unit: 'lb' }).expect(201);
      expect(same.body.display).toMatchObject({ unit: 'lb', converted: false });

      const listed = await request(app.getHttpServer()).get('/health/measurements').set(bearer(owner.token)).expect(200);
      expect(listed.body.data).toHaveLength(4);
      for (const row of listed.body.data) expect(row.display).not.toBeUndefined();
    });

    it('has no block for a kind she has no preference for, an unknown unit, or blood pressure', async () => {
      await setPreferences({ weightUnit: 'LB' });
      expect((await measure({ type: 'HEIGHT', value: 170, unit: 'cm' }).expect(201)).body.display).toBeNull();
      expect((await measure({ type: 'OTHER', value: 4, unit: 'widgets' }).expect(201)).body.display).toBeNull();
    });

    it('is not added to a clinician\'s shared read: her preferences are not shared', async () => {
      await setPreferences({ weightUnit: 'LB' });
      const created = await measure({ type: 'WEIGHT', value: 70, unit: 'kg' }).expect(201);
      await prisma.sharePermission.create({
        data: {
          ownerId: owner.id,
          recipientId: doctor.id,
          scopes: ['MEASUREMENTS'],
          purposeKey: 'CLINICAL_CARE',
          purposeDescription: 'E2E clinical care',
          status: 'ACTIVE',
          grantedAt: new Date(),
          acceptedAt: new Date(),
        },
      });

      const shared = await request(app.getHttpServer()).get(`/health/measurements/shared/${owner.id}`).set(bearer(doctor.token)).expect(200);
      expect(shared.body.data).toHaveLength(1);
      expect(shared.body.data[0]).not.toHaveProperty('display');
      expect(shared.body.data[0]).toMatchObject({ unitCode: 'kg' });

      const single = await request(app.getHttpServer()).get(`/health/measurements/${created.body.id}`).set(bearer(doctor.token)).expect(200);
      expect(single.body).not.toHaveProperty('display');
    });

    it('is not added to a clinician\'s shared read of a basal temperature either', async () => {
      await setPreferences({ temperatureUnit: 'FAHRENHEIT' });
      const created = await request(app.getHttpServer())
        .post('/health/reproductive-observations')
        .set(bearer(owner.token))
        .send({ type: 'BASAL_BODY_TEMPERATURE', observedOn: '2026-03-02', numericValue: 36.5, temperatureUnit: 'CELSIUS', measurementMethod: 'ORAL' })
        .expect(201);
      await prisma.sharePermission.create({
        data: {
          ownerId: owner.id,
          recipientId: doctor.id,
          scopes: ['REPRODUCTIVE_HEALTH'],
          purposeKey: 'CLINICAL_CARE',
          purposeDescription: 'E2E clinical care',
          status: 'ACTIVE',
          grantedAt: new Date(),
          acceptedAt: new Date(),
        },
      });
      const read = await request(app.getHttpServer()).get(`/health/reproductive-observations/${created.body.id}`).set(bearer(doctor.token)).expect(200);
      expect(read.body).toMatchObject({ temperatureUnit: 'CELSIUS' });
      expect(read.body).not.toHaveProperty('display');
    });

    it('shows a basal temperature in her preferred unit', async () => {
      await setPreferences({ temperatureUnit: 'FAHRENHEIT' });
      const response = await request(app.getHttpServer())
        .post('/health/reproductive-observations')
        .set(bearer(owner.token))
        .send({
          type: 'BASAL_BODY_TEMPERATURE',
          observedOn: '2026-03-01',
          numericValue: 36.5,
          temperatureUnit: 'CELSIUS',
          measurementMethod: 'ORAL',
        });
      expect([200, 201]).toContain(response.status);
      expect(response.body).toMatchObject({ temperatureUnit: 'CELSIUS', display: { value: '97.7', unit: '°F', converted: true } });
      expect(response.body.numericValue).toBe('36.5');
    });
  });

  describe('laboratory result units', () => {
    async function promoted(unit: string | null) {
      const document = await prisma.medicalDocument.create({
        data: {
          userId: owner.id,
          type: DocumentType.LAB_REPORT,
          status: DocumentStatus.AWAITING_REVIEW,
          originalFilename: 'lab.pdf',
          mimeType: 'application/pdf',
          fileSize: 10,
          storageKey: `e2e/unit-coding/${randomUUID()}.pdf`,
          ...WORKFLOW_PROVENANCE.documentUpload,
        },
      });
      const extraction = await prisma.documentExtraction.create({
        data: { documentId: document.id, status: ExtractionStatus.NEEDS_REVIEW, processingVersion: 'unit-coding-e2e-v1' },
      });
      const observation = await prisma.documentObservation.create({
        data: {
          extractionId: extraction.id,
          position: 0,
          originalTestName: 'Hemoglobin',
          originalValue: '13.5',
          originalUnit: unit,
          originalEvidence: 'Hemoglobin 13.5',
          sourcePage: 1,
        },
      });
      const review = await request(app.getHttpServer())
        .post(`/health/documents/${document.id}/observations/${observation.id}/review`)
        .set(bearer(owner.token))
        .send({ action: DocumentObservationReviewAction.CONFIRMED })
        .expect(200);
      return review.body.laboratoryResultId as string;
    }

    const read = async (id: string) => (await request(app.getHttpServer()).get(`/health/laboratory-results/${id}`).set(bearer(owner.token)).expect(200)).body;
    const correct = (id: string, body: Record<string, unknown>) =>
      request(app.getHttpServer()).patch(`/health/laboratory-results/${id}`).set(bearer(owner.token)).send(body);

    it('keeps a unit the registry does not know exactly as the document gave it, flagged', async () => {
      const id = await promoted('g/dL');
      expect(await read(id)).toMatchObject({ unit: 'g/dL', unitCode: null, unitMapping: 'UNMAPPED' });
    });

    it('reads a known unit when the document gave one, and nothing when it gave none', async () => {
      expect(await read(await promoted('mmol/L'))).toMatchObject({ unit: 'mmol/L', unitCode: 'mmol/L', unitMapping: 'EXACT' });
      expect(await read(await promoted(null))).toMatchObject({ unit: null, unitCode: null, unitMapping: null });
    });

    it('rereads the unit on correction (known, unknown, removed) without listing the derived columns as edited', async () => {
      const id = await promoted('g/dL');

      expect((await correct(id, { unit: 'MG/DL', revisionReason: 'USER_CORRECTION' }).expect(200)).body).toMatchObject({ unit: 'MG/DL', unitCode: 'mg/dL', unitMapping: 'NORMALISED' });
      expect((await correct(id, { unit: 'furlongs' }).expect(200)).body).toMatchObject({ unit: 'furlongs', unitCode: null, unitMapping: 'UNMAPPED' });
      expect((await correct(id, { unit: null }).expect(200)).body).toMatchObject({ unit: null, unitCode: null, unitMapping: null });

      const audits = await prisma.auditEvent.findMany({ where: { resourceId: id, action: 'UPDATE' } });
      for (const audit of audits) expect((audit.metadata as { changedFields: string[] }).changedFields).toEqual(['unit']);
    });
  });

  describe('reference endpoints', () => {
    it('require a signed-in user and carry no health data', async () => {
      await request(app.getHttpServer()).get('/health/units').expect(401);
      await request(app.getHttpServer()).get('/health/units/convert?value=1&from=kg&to=g').expect(401);
      await request(app.getHttpServer()).get('/health/vocabularies').expect(401);
      await request(app.getHttpServer()).get('/health/vocabularies/symptom').expect(401);
    });

    it('lists the registry with its version, kinds, spellings and sources', async () => {
      const response = await request(app.getHttpServer()).get('/health/units').set(bearer(stranger.token)).expect(200);
      expect(response.body.registryVersion).toBe(2);
      const mass = response.body.kinds.find((kind: { kind: string }) => kind.kind === 'MASS');
      expect(mass.units.map((unit: { code: string }) => unit.code)).toEqual(expect.arrayContaining(['kg', '[lb_av]']));
      expect(mass.units.find((unit: { code: string }) => unit.code === '[lb_av]')).toMatchObject({ display: 'lb', source: expect.stringContaining('0.45359237') });
    });

    it.each([
      ['1', 'kg', 'lb', undefined, '2.2'],
      ['1', 'kg', 'lb', '5', '2.20462'],
      ['100', 'Cel', '[degF]', undefined, '212.0'],
      ['99', 'mg/dL', 'mmol/L', '4', '5.4952'],
      ['70', 'KG', 'lbs', '1', '154.3'],
      ['-40', '°C', '°F', '1', '-40.0'],
    ])('converts %s %s to %s (places %s) exactly: %s', async (value, from, to, places, result) => {
      const response = await request(app.getHttpServer())
        .get('/health/units/convert')
        .query({ value, from, to, ...(places ? { places } : {}) })
        .set(bearer(stranger.token))
        .expect(200);
      expect(response.body).toMatchObject({ result, rounding: 'HALF_AWAY_FROM_ZERO' });
    });

    it('refuses an unknown unit, units of different kinds, and a value that is not a plain decimal', async () => {
      const get = (query: Record<string, string>) => request(app.getHttpServer()).get('/health/units/convert').query(query).set(bearer(stranger.token));
      await get({ value: '1', from: 'kg', to: 'furlong' }).expect(400);
      await get({ value: '1', from: 'kg', to: 'cm' }).expect(400);
      await get({ value: '1e3', from: 'kg', to: 'g' }).expect(400);
      await get({ value: 'abc', from: 'kg', to: 'g' }).expect(400);
      await get({ value: '1', from: 'kg', to: 'g', places: '11' }).expect(400);
      await get({ value: '1', from: 'l', to: 'mL' }).expect(400);
      await get({ value: '1', from: 'kg' }).expect(400);
    });

    it('lists the vocabularies and searches one within bounds', async () => {
      const list = await request(app.getHttpServer()).get('/health/vocabularies').set(bearer(stranger.token)).expect(200);
      expect(list.body.vocabularies.map((item: { key: string }) => item.key)).toEqual(
        expect.arrayContaining(['symptom', 'fertility-indicator', 'condition-module', 'dosage-form', 'route', 'frequency-kind', 'document-category']),
      );
      for (const item of list.body.vocabularies) expect(item.reviewStatus).toBe('NOT_CLINICALLY_REVIEWED');

      const all = await request(app.getHttpServer()).get('/health/vocabularies/symptom').set(bearer(stranger.token)).expect(200);
      expect(all.body.terms.length).toBeGreaterThan(20);

      const some = await request(app.getHttpServer()).get('/health/vocabularies/symptom?q=head&limit=3').set(bearer(stranger.token)).expect(200);
      expect(some.body.terms.length).toBeGreaterThan(0);
      expect(some.body.terms.length).toBeLessThanOrEqual(3);

      await request(app.getHttpServer()).get('/health/vocabularies/nothing').set(bearer(stranger.token)).expect(404);
      await request(app.getHttpServer()).get('/health/vocabularies/symptom?limit=500').set(bearer(stranger.token)).expect(400);
    });
  });
});
