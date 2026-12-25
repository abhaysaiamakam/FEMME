import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer } from './helpers/staff-flow.js';

/**
 * M2.7 stage A (ADR-070): every audit event about her names her as its subject, whoever acted, and a consent decision
 * records who made it. Synthetic data.
 */
describe('audit subject and consent decider (e2e, M2.7 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const policies: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, token: (await login(app, created)).accessToken, email: created.email };
  };
  const auth = (who: { token: string }) => ({ Authorization: `Bearer ${who.token}` });
  const events = (where: object) => prisma.auditEvent.findMany({ where, orderBy: { occurredAt: 'asc' } });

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

  it('her own creates, changes, reads, decisions and deletions name her as subject', async () => {
    const her = await account();
    const post = async (path: string, body: object) => (await http().post(path).set(auth(her)).send(body).expect(201)).body;
    const period = await post('/health/cycles', { periodStart: '2026-03-01' });
    await post('/health/cycles', { periodStart: '2026-03-01' });
    await http().patch(`/health/cycles/${period.id}`).set(auth(her)).send({ cycleNotes: 'changed' }).expect(200);
    const symptom = await post('/health/symptoms', { name: 'Synthetic', startedAt: '2026-03-01T10:00:00.000Z' });
    await http().delete(`/health/symptoms/${symptom.id}`).set(auth(her)).expect(200);
    const pressure = await post('/health/measurements/blood-pressure', { systolic: 118, diastolic: 76, unit: 'mmHg', measuredAt: '2026-03-01T10:00:00.000Z' });
    await http().delete(`/health/measurements/blood-pressure/${pressure.pairingId}`).set(auth(her)).expect(200);
    await post('/health/hydration', { amount: 250, unit: 'mL', occurredAt: '2026-03-01T10:00:00.000Z' });
    await post('/health/bleeding-days', { day: '2026-03-01', intensity: 'LIGHT' });
    await http().get('/health/timeline').set(auth(her)).expect(200);
    await http().get('/health/duplicates?type=PERIOD').set(auth(her)).expect(200);

    const rows = await events({ actorId: her.userId });
    expect(rows.length).toBeGreaterThan(12);
    expect(rows.filter((row) => row.subjectId !== her.userId).map((row) => [row.resourceType, row.action])).toEqual([]);
  });

  it('a consent decision records who decided; its audit names her', async () => {
    const her = await account();
    const policy = await prisma.consentPolicy.create({
      data: { type: 'AI_PROCESSING', purposeKey: 'CYCLE_PREDICTION', version: `e2e-${randomUUID()}`, title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: 'ACTIVE', effectiveAt: new Date(Date.now() - 1000) },
    });
    policies.push(policy.id);
    const granted = (await http().post('/consent/grant').set(auth(her)).send({ policyId: policy.id, accepted: true }).expect(201)).body;
    await http().post(`/consent/${granted.id}/withdraw`).set(auth(her)).expect(201);
    const decisions = await prisma.healthConsent.findMany({ where: { userId: her.userId } });
    expect(decisions.map((row) => row.decidedById)).toEqual([her.userId, her.userId]);
    const rows = await events({ actorId: her.userId, resourceType: 'HEALTH_CONSENT' });
    expect(rows.map((row) => row.subjectId)).toEqual([her.userId, her.userId]);
    // who decided is part of the evidence: the database never lets it change
    await expect(prisma.healthConsent.update({ where: { id: decisions[0].id }, data: { decidedById: 'someone' } })).rejects.toThrow();
  });

  it('when someone else reads, the subject is the owner, not the reader; a refusal about no one does not fail', async () => {
    const her = await account();
    const doctor = await account();
    await http().post('/health/measurements').set(auth(her)).send({ type: 'WEIGHT', value: 60, unit: 'kg', measuredAt: '2026-03-01T10:00:00.000Z' }).expect(201);
    await http().get(`/health/measurements/shared/${her.userId}`).set(auth(doctor)).expect(403);
    await prisma.sharePermission.create({
      data: { ownerId: her.userId, recipientId: doctor.userId, scopes: ['MEASUREMENTS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date() },
    });
    await http().get(`/health/measurements/shared/${her.userId}`).set(auth(doctor)).expect(200);
    const rows = await events({ actorId: doctor.userId });
    const about = rows.filter((row) => row.subjectId === her.userId);
    expect(about.map((row) => row.action)).toContain('ACCESS_DENIED');
    expect(about.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((row) => row.subjectId !== doctor.userId || row.resourceType === 'AUTH_SESSION')).toBe(true);

    const nobody = `missing-${randomUUID()}`;
    await http().get(`/health/measurements/shared/${nobody}`).set(auth(doctor)).expect(403);
  });

  it('staff actions about her name her; staff actions about the platform name no one', async () => {
    const her = await account();
    const requester = await createStaff(app, prisma, [StaffRole.SECURITY], 'dr-requester');
    const support = await createStaff(app, prisma, [StaffRole.SUPPORT], 'dr-support');
    await http()
      .post('/staff/access-grants/emergency')
      .set(staffBearer(requester.token))
      .send({ subjectUserId: her.userId, scopes: ['LAB_RESULTS'], justification: 'Synthetic incident investigation for the data rights test', durationMinutes: 10 })
      .expect(201);
    const about = await events({ staffActorId: requester.staffId, resourceType: 'STAFF_ACCESS_GRANT' });
    expect(about.map((row) => row.subjectId)).toEqual([her.userId]);
    const platform = await events({ staffActorId: { in: [requester.staffId, support.staffId] }, resourceType: 'STAFF_SESSION' });
    expect(platform.length).toBeGreaterThan(0);
    expect(platform.every((row) => row.subjectId === null)).toBe(true);
  });
});
