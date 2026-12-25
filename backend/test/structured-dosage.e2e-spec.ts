import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M2.3 stage D (D7): the structured dose is authoritative; the legacy dosage, dosageUnit and route text is read exactly
 * into it or refused, then written from it; the free-text frequency is read-only and how often is the schedule's; a dose
 * log can carry the dose she reports having taken.
 */
describe('Structured dosage (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: { id: string; token: string };
  let other: { id: string; token: string };
  const userIds: string[] = [];

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function verifiedUser() {
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    const session = await login(app, account);
    return { id: account.userId, token: session.accessToken };
  }

  const create = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/health/medications').set(bearer(owner.token)).send({ name: 'Metformin', ...body });
  const patch = (id: string, body: Record<string, unknown>, token = owner.token) =>
    request(app.getHttpServer()).patch(`/health/medications/${id}`).set(bearer(token)).send(body);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await verifiedUser();
    other = await verifiedUser();
  }, 60_000);

  beforeEach(async () => {
    await prisma.medication.deleteMany({ where: { userId: owner.id } });
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  describe('the structured dose', () => {
    it.each([
      [{ doseAmount: '500', doseUnit: 'mg' }, { doseUnitCode: 'mg', dosage: '500', dosageUnit: 'mg' }],
      [{ doseAmount: 0.5, doseUnit: 'MG' }, { doseUnitCode: 'mg', dosage: '0.5', dosageUnit: 'mg' }],
      [{ doseAmount: '2', doseUnit: 'tablets' }, { doseUnitCode: '{tablet}', dosage: '2', dosageUnit: 'tablet' }],
      [{ doseAmount: '2.50', doseUnit: 'mL' }, { doseUnitCode: 'mL', dosage: '2.5', dosageUnit: 'mL' }],
      [{ doseAmount: '1000', doseUnit: 'iu' }, { doseUnitCode: '[IU]', dosage: '1000', dosageUnit: 'IU' }],
      [{ doseAmount: '3', doseUnit: 'puffs' }, { doseUnitCode: '{puff}', dosage: '3', dosageUnit: 'puff' }],
    ])('stores %j exactly and writes the legacy text from it', async (body, expected) => {
      const response = await create(body).expect(201);
      expect(response.body).toMatchObject({ ...expected, doseMapping: 'STRUCTURED' });
      expect(Number(response.body.doseAmount)).toBe(Number(String(expected.dosage)));
    });

    it('reads the legacy dosage text exactly into the structured dose', async () => {
      const response = await create({ dosage: '2', dosageUnit: 'tablets' }).expect(201);
      expect(response.body).toMatchObject({ doseUnitCode: '{tablet}', doseMapping: 'STRUCTURED', dosage: '2', dosageUnit: 'tablet' });
    });

    it('refuses legacy text that cannot be read exactly, with a message that says what to send', async () => {
      for (const body of [
        { dosage: '2 tablets', dosageUnit: 'tablet' },
        { dosage: 'half', dosageUnit: 'tablet' },
        { dosage: '1-2', dosageUnit: 'tablet' },
        { dosage: '1,5', dosageUnit: 'mg' },
        { dosage: '1e3', dosageUnit: 'mg' },
        { dosage: '0', dosageUnit: 'mg' },
        { dosage: '-5', dosageUnit: 'mg' },
        { dosage: '123456789', dosageUnit: 'mg' },
        { dosage: '1.1234567', dosageUnit: 'mg' },
        { dosage: '5', dosageUnit: 'furlongs' },
        { dosage: '5', dosageUnit: 'cm' },
        { dosage: '5', dosageUnit: '°C' },
        { dosage: '5', dosageUnit: 'mmHg' },
        { doseAmount: { v: 5 }, doseUnit: 'mg' },
        { doseAmount: 1e21, doseUnit: 'mg' },
      ]) {
        const response = await create(body).expect(400);
        expect(JSON.stringify(response.body.message), JSON.stringify(body)).toMatch(/dose|dosage/i);
      }
      expect(await prisma.medication.count({ where: { userId: owner.id } })).toBe(0);
    });

    it('needs both parts together, and never mixes the two forms', async () => {
      await create({ doseAmount: '5' }).expect(400);
      await create({ doseUnit: 'mg' }).expect(400);
      await create({ dosage: '5' }).expect(400);
      await create({ dosageUnit: 'mg' }).expect(400);
      await create({ dosage: '5', dosageUnit: 'mg', doseAmount: '5', doseUnit: 'mg' }).expect(400);
      await create({ doseAmount: '5', dosageUnit: 'mg' }).expect(400);
    });

    it('can be cleared with both parts empty, and a plain medication has no dose at all', async () => {
      const plain = await create({}).expect(201);
      expect(plain.body).toMatchObject({ doseMapping: null, doseAmount: null, doseUnitCode: null, dosage: null, dosageUnit: null });

      const created = await create({ doseAmount: '5', doseUnit: 'mg' }).expect(201);
      const cleared = await patch(created.body.id, { doseAmount: null, doseUnit: null }).expect(200);
      expect(cleared.body).toMatchObject({ doseMapping: null, doseAmount: null, doseUnitCode: null, dosage: null, dosageUnit: null, revision: 2 });
    });

    it('records a correction with the previous text kept in its revision, lists the fields she sent, and creates no revision for the same dose again', async () => {
      const created = await create({ doseAmount: '500', doseUnit: 'mg' }).expect(201);

      const corrected = await patch(created.body.id, { doseAmount: '250', doseUnit: 'mg', revisionReason: 'USER_CORRECTION' }).expect(200);
      expect(corrected.body).toMatchObject({ dosage: '250', dosageUnit: 'mg', revision: 2 });

      const revisions = await prisma.recordRevision.findMany({ where: { recordId: created.body.id } });
      expect(revisions).toHaveLength(1);
      expect(revisions[0].snapshot).toMatchObject({ dosage: '500', dosageUnit: 'mg', doseUnitCode: 'mg' });
      expect(String((revisions[0].snapshot as { doseAmount: unknown }).doseAmount)).toBe('500');

      const audit = await prisma.auditEvent.findFirst({ where: { resourceId: created.body.id, action: 'UPDATE' } });
      expect((audit!.metadata as { changedFields: string[] }).changedFields).toEqual(['doseAmount', 'doseUnit']);

      const same = await patch(created.body.id, { doseAmount: '250.0', doseUnit: 'MG' }).expect(200);
      expect(same.body.revision).toBe(2);
      expect(await prisma.recordRevision.count({ where: { recordId: created.body.id } })).toBe(1);
    });

    it('lets a structured dose repair a legacy row that could not be read, keeping the old text in its revision', async () => {
      const legacy = await prisma.medication.create({
        data: { userId: owner.id, name: 'Old note', dosage: 'one and a half', dosageUnit: 'tabs', doseMapping: 'UNMAPPED', ...WORKFLOW_PROVENANCE.patientStructuredEntry },
      });
      const same = await patch(legacy.id, { instructions: 'with food' }).expect(200);
      expect(same.body).toMatchObject({ doseMapping: 'UNMAPPED', dosage: 'one and a half', dosageUnit: 'tabs', doseAmount: null });

      const repaired = await patch(legacy.id, { doseAmount: '1.5', doseUnit: 'tablet' }).expect(200);
      expect(repaired.body).toMatchObject({ doseMapping: 'STRUCTURED', dosage: '1.5', dosageUnit: 'tablet' });
      const revisions = await prisma.recordRevision.findMany({ where: { recordId: legacy.id }, orderBy: { revision: 'asc' } });
      expect(revisions[revisions.length - 1].snapshot).toMatchObject({ dosage: 'one and a half', dosageUnit: 'tabs' });
    });
  });

  describe('frequency is the schedule\'s', () => {
    it('refuses the free-text frequency with a pointer to schedules, on create and update', async () => {
      const response = await create({ frequency: 'Twice daily' }).expect(400);
      expect(JSON.stringify(response.body.message)).toMatch(/schedule/i);
      const created = await create({}).expect(201);
      await patch(created.body.id, { frequency: 'Every morning' }).expect(400);
    });

    it('keeps legacy frequency text as it was, and derives the summary from the active schedules', async () => {
      const legacy = await prisma.medication.create({ data: { userId: owner.id, name: 'Old', frequency: 'Twice daily', ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
      const before = await request(app.getHttpServer()).get(`/health/medications/${legacy.id}`).set(bearer(owner.token)).expect(200);
      expect(before.body).toMatchObject({ frequency: 'Twice daily', derivedFrequency: { text: null, schedules: [] } });

      await request(app.getHttpServer())
        .post(`/health/medications/${legacy.id}/schedules`)
        .set(bearer(owner.token))
        .send({ frequencyType: 'DAILY', timesOfDay: ['20:00', '08:00'], startsAt: '2026-01-01T00:00:00.000Z', timezone: 'Asia/Kolkata' })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/health/medications/${legacy.id}/schedules`)
        .set(bearer(owner.token))
        .send({ frequencyType: 'AS_NEEDED', startsAt: '2026-01-01T00:00:00.000Z', timezone: 'Asia/Kolkata' })
        .expect(201);

      const after = await request(app.getHttpServer()).get(`/health/medications/${legacy.id}`).set(bearer(owner.token)).expect(200);
      expect(after.body.frequency).toBe('Twice daily');
      expect(after.body.derivedFrequency.text).toBe('Every day at 08:00, 20:00; As needed');
      expect(after.body.derivedFrequency.schedules.map((item: { frequencyType: string }) => item.frequencyType).sort()).toEqual(['AS_NEEDED', 'DAILY']);

      const listed = await request(app.getHttpServer()).get('/health/medications').set(bearer(owner.token)).expect(200);
      expect(listed.body.find((row: { id: string }) => row.id === legacy.id).derivedFrequency.text).toBe('Every day at 08:00, 20:00; As needed');
    });
  });

  describe('the derived frequency follows the right schedules', () => {
    it('lists only active schedules, and each medication its own', async () => {
      const first = (await create({ name: 'First' }).expect(201)).body;
      const second = (await create({ name: 'Second' }).expect(201)).body;
      const schedule = (medicationId: string, body: Record<string, unknown>) =>
        request(app.getHttpServer())
          .post(`/health/medications/${medicationId}/schedules`)
          .set(bearer(owner.token))
          .send({ startsAt: '2026-01-01T00:00:00.000Z', timezone: 'Asia/Kolkata', ...body });

      const daily = (await schedule(first.id, { frequencyType: 'DAILY', timesOfDay: ['08:00'] }).expect(201)).body;
      await schedule(second.id, { frequencyType: 'AS_NEEDED' }).expect(201);
      await prisma.medicationSchedule.create({
        data: { userId: owner.id, medicationId: first.id, frequencyType: 'DAILY', timesOfDay: ['21:00'], startsAt: new Date('2026-01-01T00:00:00.000Z'), isActive: false, ...WORKFLOW_PROVENANCE.patientStructuredEntry },
      });

      const listed = (await request(app.getHttpServer()).get('/health/medications').set(bearer(owner.token)).expect(200)).body as Array<{ id: string; derivedFrequency: { text: string | null; schedules: Array<{ id: string }> } }>;
      const byId = new Map(listed.map((row) => [row.id, row.derivedFrequency]));
      expect(byId.get(first.id)).toMatchObject({ text: 'Every day at 08:00', schedules: [{ id: daily.id }] });
      expect(byId.get(second.id)).toMatchObject({ text: 'As needed' });
      expect(byId.get(second.id)!.schedules).toHaveLength(1);

      const none = (await create({ name: 'Third' }).expect(201)).body;
      expect(none.derivedFrequency).toEqual({ text: null, schedules: [] });
    });
  });

  describe('route, form and reason', () => {
    it('keeps a chosen route term and writes the legacy text from it; reads legacy route text only when it equals a term', async () => {
      expect((await create({ routeCode: 'TOPICAL' }).expect(201)).body).toMatchObject({ routeCode: 'TOPICAL', routeVersion: 1, route: 'On the skin' });
      expect((await create({ route: 'orally' }).expect(201)).body).toMatchObject({ routeCode: 'ORAL', route: 'By mouth' });
      expect((await create({ route: 'by mouth', routeCode: 'ORAL' }).expect(201)).body).toMatchObject({ routeCode: 'ORAL' });
      await create({ route: 'under the tongue' }).expect(400);
      await create({ routeCode: 'SUBLINGUAL' }).expect(400);
      await create({ routeCode: 'oral' }).expect(400);
      await create({ routeCode: 'ORAL', route: 'Vaginal' }).expect(400);
      await create({ routeCode: 'TABLET' }).expect(400);
    });

    it('changes the route by term or by exact text on an update', async () => {
      const created = await create({ routeCode: 'ORAL' }).expect(201);
      expect((await patch(created.body.id, { routeCode: 'VAGINAL' }).expect(200)).body).toMatchObject({ routeCode: 'VAGINAL', route: 'Vaginal', revision: 2 });
      expect((await patch(created.body.id, { route: 'injection' }).expect(200)).body).toMatchObject({ routeCode: 'INJECTION', route: 'Injected' });
      await patch(created.body.id, { route: 'rectal' }).expect(400);
      expect((await patch(created.body.id, { routeCode: null, route: null }).expect(200)).body).toMatchObject({ routeCode: null, routeVersion: null, route: null });
    });

    it('keeps a form term and a reason, beside the owner-verified condition link', async () => {
      const condition = await request(app.getHttpServer()).post('/health/conditions').set(bearer(owner.token)).send({ name: 'PCOS' }).expect(201);
      const response = await create({ formCode: 'TABLET', reasonText: 'for my cycles', conditionId: condition.body.id }).expect(201);
      expect(response.body).toMatchObject({ formCode: 'TABLET', formVersion: 1, reasonText: 'for my cycles', conditionId: condition.body.id });
      await create({ formCode: 'ORAL' }).expect(400);
      await create({ reasonText: 'x'.repeat(501) }).expect(400);

      const cleared = await patch(response.body.id, { formCode: null, reasonText: null }).expect(200);
      expect(cleared.body).toMatchObject({ formCode: null, formVersion: null, reasonText: null });
    });

    it('is owner-only: another user cannot change a medication', async () => {
      const created = await create({ doseAmount: '5', doseUnit: 'mg' }).expect(201);
      await patch(created.body.id, { doseAmount: '50', doseUnit: 'mg' }, other.token).expect(404);
      expect(await prisma.medication.findUniqueOrThrow({ where: { id: created.body.id } })).toMatchObject({ dosage: '5' });
    });
  });

  describe('the dose she reports having taken', () => {
    const takenAt = '2026-01-05T08:00:00.000Z';
    const log = (medicationId: string, body: Record<string, unknown>) =>
      request(app.getHttpServer()).post(`/health/medications/${medicationId}/doses`).set(bearer(owner.token)).send(body);

    it('is recorded with a taken dose, exactly, and read back', async () => {
      const medication = (await create({ doseAmount: '500', doseUnit: 'mg' }).expect(201)).body;
      const response = await log(medication.id, { status: 'TAKEN', takenAt, reportedDoseAmount: '250', reportedDoseUnit: 'mg' });
      expect(response.status, JSON.stringify(response.body)).toBe(201);
      expect(response.body).toMatchObject({ reportedDoseUnitCode: 'mg', status: 'TAKEN' });
      expect(Number(response.body.reportedDoseAmount)).toBe(250);

      const read = await request(app.getHttpServer()).get(`/health/medications/${medication.id}/doses/${response.body.id}`).set(bearer(owner.token)).expect(200);
      expect(read.body).toMatchObject({ reportedDoseUnitCode: 'mg' });
    });

    it('refuses a reported dose that is half given, unreadable, or on a dose that was not taken', async () => {
      const medication = (await create({}).expect(201)).body;
      await log(medication.id, { status: 'TAKEN', takenAt, reportedDoseAmount: '250' }).expect(400);
      await log(medication.id, { status: 'TAKEN', takenAt, reportedDoseUnit: 'mg' }).expect(400);
      await log(medication.id, { status: 'TAKEN', takenAt, reportedDoseAmount: 'a lot', reportedDoseUnit: 'mg' }).expect(400);
      await log(medication.id, { status: 'TAKEN', takenAt, reportedDoseAmount: '5', reportedDoseUnit: 'cm' }).expect(400);
      await log(medication.id, { status: 'SKIPPED', reportedDoseAmount: '5', reportedDoseUnit: 'mg' }).expect(400);
      await log(medication.id, { status: 'MISSED', reportedDoseAmount: '5', reportedDoseUnit: 'mg' }).expect(400);
      expect(await prisma.medicationDoseLog.count({ where: { medicationId: medication.id } })).toBe(0);
    });

    it('is refused on a dose that was skipped, with the reason given', async () => {
      const medication = (await create({}).expect(201)).body;
      const schedule = (await request(app.getHttpServer())
        .post(`/health/medications/${medication.id}/schedules`)
        .set(bearer(owner.token))
        .send({ frequencyType: 'DAILY', timesOfDay: ['08:00'], startsAt: '2026-01-01T00:00:00.000Z', timezone: 'Asia/Kolkata' })
        .expect(201)).body;
      const scheduledFor = '2026-01-05T02:30:00.000Z';

      const refused = await log(medication.id, { status: 'SKIPPED', scheduleId: schedule.id, scheduledFor, reportedDoseAmount: '5', reportedDoseUnit: 'mg' }).expect(400);
      expect(JSON.stringify(refused.body.message)).toMatch(/only for a dose that was taken/);
      const accepted = await log(medication.id, { status: 'SKIPPED', scheduleId: schedule.id, scheduledFor });
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
      expect(accepted.body).toMatchObject({ reportedDoseAmount: null, reportedDoseUnitCode: null });
    });

    it('can be cleared in the same correction that makes the dose not taken', async () => {
      const medication = (await create({}).expect(201)).body;
      const dose = (await log(medication.id, { status: 'TAKEN', takenAt, reportedDoseAmount: '250', reportedDoseUnit: 'mg' }).expect(201)).body;
      const corrected = await request(app.getHttpServer())
        .patch(`/health/medications/${medication.id}/doses/${dose.id}`)
        .set(bearer(owner.token))
        .send({ status: 'SKIPPED', takenAt: null, reportedDoseAmount: null, reportedDoseUnit: null });
      expect(corrected.status, JSON.stringify(corrected.body)).toBe(200);
      expect(corrected.body).toMatchObject({ status: 'SKIPPED', reportedDoseAmount: null, reportedDoseUnitCode: null, takenAt: null });
    });

    it('can be corrected or cleared, and cannot stay on a dose that is no longer taken', async () => {
      const medication = (await create({}).expect(201)).body;
      const dose = (await log(medication.id, { status: 'TAKEN', takenAt, reportedDoseAmount: '250', reportedDoseUnit: 'mg' }).expect(201)).body;
      const correct = (body: Record<string, unknown>) =>
        request(app.getHttpServer()).patch(`/health/medications/${medication.id}/doses/${dose.id}`).set(bearer(owner.token)).send(body);

      expect((await correct({ reportedDoseAmount: '500', reportedDoseUnit: 'mg' }).expect(200)).body).toMatchObject({ reportedDoseUnitCode: 'mg', revision: 2 });
      await correct({ status: 'SKIPPED', takenAt: null }).expect(400);
      const cleared = await correct({ reportedDoseAmount: null, reportedDoseUnit: null }).expect(200);
      expect(cleared.body).toMatchObject({ reportedDoseAmount: null, reportedDoseUnitCode: null });
      await correct({ status: 'SKIPPED', takenAt: null }).expect(200);

      const audits = await prisma.auditEvent.findMany({ where: { resourceId: dose.id, action: 'UPDATE' }, orderBy: { occurredAt: 'asc' } });
      expect(audits.map((audit) => (audit.metadata as { changedFields: string[] }).changedFields)).toEqual([
        ['reportedDoseAmount', 'reportedDoseUnit'],
        ['reportedDoseAmount', 'reportedDoseUnit'],
        ['status', 'takenAt'],
      ]);
    });
  });
});
