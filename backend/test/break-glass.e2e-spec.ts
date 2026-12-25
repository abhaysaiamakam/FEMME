import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { SharePermissionStatus, StaffRole } from '../src/generated/prisma/client.js';
import {
  AccessControlService,
  BREAK_GLASS_HIGH_VOLUME_THRESHOLD,
} from '../src/modules/access-control/access-control.service.js';
import { createVerifiedAccount } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { expectDbError } from './helpers/db-error.js';

const JUSTIFICATION = 'Patient reported unauthorised access; incident INC-2041 requires record review.';

/**
 * Break-glass staff access (GOV-019 mechanism, SEC-042, ADR-038): ordinary
 * approved access and emergency self-initiated access, enforced inside
 * AccessControlService in the protected transaction; expiry, revocation,
 * concurrency, audit, separation of duties and review.
 */
describe('Break-glass access (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let access: AccessControlService;
  let requester: TestStaff;
  let approver: TestStaff;
  let reviewer: TestStaff;
  let support: TestStaff;
  const subjects: string[] = [];

  const http = () => request(app.getHttpServer());

  async function patient(): Promise<string> {
    const account = await createVerifiedAccount(app, prisma);
    subjects.push(account.userId);
    return account.userId;
  }

  const read = (staffId: string, grantId: string, ownerId: string, scope = 'LAB_RESULTS', action: 'READ' | 'UPDATE' = 'READ') =>
    prisma.$transaction((tx) =>
      access.authorizeBreakGlass(tx, {
        staffId,
        grantId,
        ownerId,
        resourceType: 'LAB_RESULT',
        resourceId: `lab-${ownerId}`,
        action,
        requiredScope: scope as 'LAB_RESULTS',
      }),
    );

  const body = (subjectUserId: string, overrides: Record<string, unknown> = {}) => ({
    subjectUserId,
    scopes: ['LAB_RESULTS'],
    justification: JUSTIFICATION,
    durationMinutes: 20,
    ...overrides,
  });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    access = app.get(AccessControlService);
    requester = await createStaff(app, prisma, [StaffRole.SECURITY], 'requester');
    approver = await createStaff(app, prisma, [StaffRole.SECURITY], 'approver');
    reviewer = await createStaff(app, prisma, [StaffRole.SECURITY], 'reviewer');
    support = await createStaff(app, prisma, [StaffRole.SUPPORT], 'support');
  }, 120_000);

  afterAll(async () => {
    try {
      // Grants RESTRICT patient deletion (evidence); remove test grants first.
      await prisma.staffAccessGrant.deleteMany({ where: { subjectUserId: { in: subjects } } });
      await prisma.user.deleteMany({ where: { id: { in: subjects } } });
    } finally {
      try {
        // Runs even when a test or beforeAll failed (TD-58).
        if (prisma) await removeTestStaff(prisma);
      } finally {
        await app?.close();
      }
    }
  });

  describe('ordinary access (two-person)', () => {
    it('is pending until a different staff member approves; the requester cannot approve', async () => {
      const subject = await patient();
      const requested = await http().post('/staff/access-grants').set(staffBearer(requester.token)).send(body(subject)).expect(201);
      expect(requested.body).toMatchObject({ kind: 'ORDINARY', status: 'PENDING_APPROVAL', activatedAt: null });

      expect(await read(requester.staffId, requested.body.id, subject)).toEqual({ authorized: false, reason: 'BREAK_GLASS_NOT_ACTIVE' });

      const self = await http().post(`/staff/access-grants/${requested.body.id}/approve`).set(staffBearer(requester.token)).expect(403);
      expect(self.body.error).toBe('SEPARATION_OF_DUTIES');
      await http().post(`/staff/access-grants/${requested.body.id}/approve`).set(staffBearer(support.token)).expect(403);

      const approved = await http().post(`/staff/access-grants/${requested.body.id}/approve`).set(staffBearer(approver.token)).expect(200);
      expect(approved.body).toMatchObject({ status: 'ACTIVE', approvedById: approver.staffId });
      expect(new Date(approved.body.expiresAt).getTime() - new Date(approved.body.activatedAt).getTime()).toBe(20 * 60_000);

      expect(await read(requester.staffId, requested.body.id, subject)).toMatchObject({ authorized: true, reason: 'BREAK_GLASS' });
      // Only the grantee can use it.
      expect(await read(approver.staffId, requested.body.id, subject)).toEqual({ authorized: false, reason: 'BREAK_GLASS_NOT_GRANTEE' });
    });

    it('cannot be approved after rejection or after 24 hours', async () => {
      const subject = await patient();
      const rejected = await http().post('/staff/access-grants').set(staffBearer(requester.token)).send(body(subject)).expect(201);
      await http().post(`/staff/access-grants/${rejected.body.id}/reject`).set(staffBearer(approver.token)).send({ reason: 'Not justified by the incident' }).expect(200);
      await http().post(`/staff/access-grants/${rejected.body.id}/approve`).set(staffBearer(approver.token)).expect(409);
      expect(await read(requester.staffId, rejected.body.id, subject)).toEqual({ authorized: false, reason: 'BREAK_GLASS_NOT_ACTIVE' });

      const stale = await prisma.staffAccessGrant.create({
        data: {
          kind: 'ORDINARY', status: 'PENDING_APPROVAL', requestedById: requester.staffId, subjectUserId: subject,
          scopes: ['LAB_RESULTS'], justification: JUSTIFICATION, durationMinutes: 10,
          requestedAt: new Date(Date.now() - 25 * 3_600_000),
        },
      });
      await http().post(`/staff/access-grants/${stale.id}/approve`).set(staffBearer(approver.token)).expect(409);
    });
  });

  describe('emergency access (self-initiated)', () => {
    it('is active immediately for at most 30 minutes, without anyone else', async () => {
      const subject = await patient();
      const emergency = await http().post('/staff/access-grants/emergency').set(staffBearer(requester.token)).send(body(subject, { durationMinutes: 30 })).expect(201);
      expect(emergency.body).toMatchObject({ kind: 'EMERGENCY', status: 'ACTIVE', approvedById: null });
      expect(await read(requester.staffId, emergency.body.id, subject)).toMatchObject({ authorized: true, grantKind: 'EMERGENCY' });

      await http().post('/staff/access-grants/emergency').set(staffBearer(requester.token)).send(body(subject, { durationMinutes: 31 })).expect(400);
      // Support staff have no emergency permission.
      await http().post('/staff/access-grants/emergency').set(staffBearer(support.token)).send(body(subject)).expect(403);
    });

    it('refuses weak justifications, unknown scopes, unknown patients and over-long ordinary requests', async () => {
      const subject = await patient();
      await http().post('/staff/access-grants/emergency').set(staffBearer(requester.token)).send(body(subject, { justification: 'Needed it' })).expect(400);
      await http().post('/staff/access-grants/emergency').set(staffBearer(requester.token)).send(body(subject, { scopes: ['EVERYTHING'] })).expect(400);
      await http().post('/staff/access-grants/emergency').set(staffBearer(requester.token)).send(body(`missing${randomUUID().slice(0, 8)}`)).expect(404);
      await http().post('/staff/access-grants').set(staffBearer(requester.token)).send(body(subject, { durationMinutes: 61 })).expect(400);
    });

    it('is limited by the database too (not only by the API)', async () => {
      const subject = await patient();
      const base = { requestedById: requester.staffId, subjectUserId: subject, scopes: ['LAB_RESULTS'], justification: JUSTIFICATION };
      const now = new Date();

      await expectDbError(prisma.staffAccessGrant.create({
        data: { ...base, kind: 'EMERGENCY', status: 'ACTIVE', durationMinutes: 45, activatedAt: now, expiresAt: new Date(now.getTime() + 45 * 60_000) },
      }), /duration_limit/);
      await expectDbError(prisma.staffAccessGrant.create({
        data: { ...base, kind: 'EMERGENCY', status: 'ACTIVE', durationMinutes: 10, activatedAt: now, expiresAt: new Date(now.getTime() + 90 * 60_000) },
      }), /active_window/);
      await expectDbError(prisma.staffAccessGrant.create({
        data: { ...base, kind: 'ORDINARY', status: 'ACTIVE', durationMinutes: 10, activatedAt: now, expiresAt: new Date(now.getTime() + 10 * 60_000) },
      }), /ordinary_needs_approval/);
      await expectDbError(prisma.staffAccessGrant.create({
        data: { ...base, kind: 'ORDINARY', status: 'PENDING_APPROVAL', durationMinutes: 10, approvedById: requester.staffId },
      }), /no_self_approval/);
      await expectDbError(prisma.staffAccessGrant.create({
        data: { ...base, kind: 'EMERGENCY', status: 'PENDING_APPROVAL', durationMinutes: 10, justification: 'too short' },
      }), /justification_length/);

      // Expiry can never be extended once set.
      const grant = await prisma.staffAccessGrant.create({
        data: { ...base, kind: 'EMERGENCY', status: 'ACTIVE', durationMinutes: 10, activatedAt: now, expiresAt: new Date(now.getTime() + 10 * 60_000) },
      });
      await expectDbError(prisma.staffAccessGrant.update({ where: { id: grant.id }, data: { expiresAt: new Date(now.getTime() + 5 * 60_000) } }), /written once/);
      await expectDbError(prisma.staffAccessGrant.update({ where: { id: grant.id }, data: { justification: `${JUSTIFICATION} (edited)` } }), /immutable/);
    });
  });

  describe('authorisation inside AccessControlService', () => {
    it('denies expired, revoked, wrong-patient, wrong-scope and write access, and audits each with the grant', async () => {
      const subject = await patient();
      const other = await patient();
      const now = Date.now();
      const expired = await prisma.staffAccessGrant.create({
        data: {
          kind: 'EMERGENCY', status: 'ACTIVE', requestedById: requester.staffId, subjectUserId: subject,
          scopes: ['LAB_RESULTS'], justification: JUSTIFICATION, durationMinutes: 10,
          requestedAt: new Date(now - 20 * 60_000), activatedAt: new Date(now - 20 * 60_000), expiresAt: new Date(now - 10 * 60_000),
        },
      });
      const live = (await http().post('/staff/access-grants/emergency').set(staffBearer(requester.token)).send(body(subject)).expect(201)).body;

      expect(await read(requester.staffId, expired.id, subject)).toEqual({ authorized: false, reason: 'BREAK_GLASS_EXPIRED' });
      expect(await read(requester.staffId, live.id, other)).toEqual({ authorized: false, reason: 'BREAK_GLASS_SUBJECT_MISMATCH' });
      expect(await read(requester.staffId, live.id, subject, 'MEDICAL_DOCUMENTS')).toEqual({ authorized: false, reason: 'SCOPE_NOT_GRANTED' });
      expect(await read(requester.staffId, live.id, subject, 'LAB_RESULTS', 'UPDATE')).toEqual({ authorized: false, reason: 'INSUFFICIENT_ACTION_PERMISSION' });

      await http().post(`/staff/access-grants/${live.id}/revoke`).set(staffBearer(requester.token)).send({ reason: 'Investigation finished early' }).expect(200);
      expect(await read(requester.staffId, live.id, subject)).toEqual({ authorized: false, reason: 'BREAK_GLASS_REVOKED' });

      const denials = await prisma.auditEvent.findMany({
        where: { staffActorId: requester.staffId, action: 'ACCESS_DENIED', resourceId: `lab-${subject}` },
      });
      expect(denials.map((row) => (row.metadata as { reason: string }).reason).sort()).toEqual(
        ['BREAK_GLASS_EXPIRED', 'BREAK_GLASS_REVOKED', 'INSUFFICIENT_ACTION_PERMISSION', 'SCOPE_NOT_GRANTED'].sort(),
      );
      for (const denial of denials) {
        expect(denial.metadata).toMatchObject({ breakGlass: true });
      }
    });

    // M1.5 (ADR-047): a requirement listing several scopes needs every one in the grant.
    it('requires every scope of an AND requirement, and audits the missing ones', async () => {
      const subject = await patient();
      const now = Date.now();
      const grantWith = (scopes: string[]) =>
        prisma.staffAccessGrant.create({
          data: {
            kind: 'EMERGENCY', status: 'ACTIVE', requestedById: requester.staffId, subjectUserId: subject,
            scopes, justification: JUSTIFICATION, durationMinutes: 10,
            requestedAt: new Date(now), activatedAt: new Date(now), expiresAt: new Date(now + 10 * 60_000),
          },
        });
      const readBoth = (grantId: string) =>
        prisma.$transaction((tx) =>
          access.authorizeBreakGlass(tx, {
            staffId: requester.staffId, grantId, ownerId: subject,
            resourceType: 'HEALTH_EVENT', resourceId: `event-${subject}`, action: 'READ',
            requiredScopes: ['HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH'],
          }),
        );

      const timelineOnly = await grantWith(['HEALTH_TIMELINE']);
      const reproductiveOnly = await grantWith(['REPRODUCTIVE_HEALTH']);
      const both = await grantWith(['HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH']);

      expect(await readBoth(timelineOnly.id)).toEqual({ authorized: false, reason: 'SCOPE_NOT_GRANTED' });
      expect(await readBoth(reproductiveOnly.id)).toEqual({ authorized: false, reason: 'SCOPE_NOT_GRANTED' });
      expect(await readBoth(both.id)).toMatchObject({ authorized: true, reason: 'BREAK_GLASS', grantId: both.id });

      const denials = await prisma.auditEvent.findMany({
        where: { staffActorId: requester.staffId, action: 'ACCESS_DENIED', resourceId: `event-${subject}` },
        orderBy: { occurredAt: 'asc' },
      });
      expect(denials.map((row) => (row.metadata as { missingScopes: string[] }).missingScopes)).toEqual([
        ['REPRODUCTIVE_HEALTH'],
        ['HEALTH_TIMELINE'],
      ]);
      expect((denials[0].metadata as { scopes: string[] }).scopes).toEqual(['HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH']);
    });

    it('records each successful read with the grant ID and justification', async () => {
      const subject = await patient();
      const grant = (await http().post('/staff/access-grants/emergency').set(staffBearer(requester.token)).send(body(subject)).expect(201)).body;

      await read(requester.staffId, grant.id, subject);
      await read(requester.staffId, grant.id, subject);

      const grants = await prisma.auditEvent.findMany({ where: { staffActorId: requester.staffId, action: 'ACCESS_GRANTED', resourceId: `lab-${subject}` } });
      expect(grants).toHaveLength(2);
      expect(grants[0].metadata).toMatchObject({ reason: 'BREAK_GLASS', grantId: grant.id, grantKind: 'EMERGENCY', justification: JUSTIFICATION, subjectUserId: subject });
      expect((await prisma.staffAccessGrant.findUniqueOrThrow({ where: { id: grant.id } })).accessCount).toBe(2);
    });

    it('counts every concurrent read exactly once (grant row locked for the read)', async () => {
      const subject = await patient();
      const grant = (await http().post('/staff/access-grants/emergency').set(staffBearer(requester.token)).send(body(subject)).expect(201)).body;

      const decisions = await Promise.all(Array.from({ length: 10 }, () => read(requester.staffId, grant.id, subject)));
      expect(decisions.every((decision) => decision.authorized)).toBe(true);
      expect((await prisma.staffAccessGrant.findUniqueOrThrow({ where: { id: grant.id } })).accessCount).toBe(10);
    });

    it('keeps the denial audit when the protected transaction rolls back', async () => {
      const subject = await patient();
      const grant = (await http().post('/staff/access-grants').set(staffBearer(requester.token)).send(body(subject)).expect(201)).body;

      await expect(
        prisma.$transaction(async (tx) => {
          const decision = await access.authorizeBreakGlass(tx, {
            staffId: requester.staffId, grantId: grant.id, ownerId: subject, resourceType: 'LAB_RESULT',
            resourceId: `rollback-${subject}`, action: 'READ', requiredScope: 'LAB_RESULTS',
          });
          if (!decision.authorized) throw new Error('not found');
        }),
      ).rejects.toThrow('not found');

      expect(await prisma.auditEvent.count({ where: { action: 'ACCESS_DENIED', resourceId: `rollback-${subject}` } })).toBe(1);
    });

    it('waits for an in-flight read before revoking; nothing is read after the revocation commits', async () => {
      const subject = await patient();
      const grant = (await http().post('/staff/access-grants/emergency').set(staffBearer(requester.token)).send(body(subject)).expect(201)).body;

      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      let revokedAt = 0;
      let readCommittedAt = 0;

      const inFlight = prisma.$transaction(async (tx) => {
        const decision = await access.authorizeBreakGlass(tx, {
          staffId: requester.staffId, grantId: grant.id, ownerId: subject, resourceType: 'LAB_RESULT',
          resourceId: `inflight-${subject}`, action: 'READ', requiredScope: 'LAB_RESULTS',
        });
        await held;
        readCommittedAt = Date.now();
        return decision;
      }, { timeout: 15_000 });

      await new Promise((resolve) => setTimeout(resolve, 300));
      const revocation = http()
        .post(`/staff/access-grants/${grant.id}/revoke`)
        .set(staffBearer(approver.token))
        .send({ reason: 'Security revoked during investigation' })
        .then((response) => {
          revokedAt = Date.now();
          return response;
        });

      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(revokedAt).toBe(0);
      release();

      expect(await inFlight).toMatchObject({ authorized: true });
      expect((await revocation).status).toBe(200);
      expect(revokedAt).toBeGreaterThanOrEqual(readCommittedAt);
      expect(await read(requester.staffId, grant.id, subject)).toEqual({ authorized: false, reason: 'BREAK_GLASS_REVOKED' });
    });

    it('never lets staff use a patient share, and never treats a share as staff access', async () => {
      const owner = await createVerifiedAccount(app, prisma);
      const recipient = await createVerifiedAccount(app, prisma);
      subjects.push(owner.userId, recipient.userId);
      await prisma.sharePermission.create({
        data: {
          ownerId: owner.userId, recipientId: recipient.userId, scopes: ['LAB_RESULTS'], purposeKey: 'CLINICAL_CARE',
          status: SharePermissionStatus.ACTIVE, grantedAt: new Date(), acceptedAt: new Date(),
        },
      });

      // The owner/share path does not know staff identities.
      const viaShare = await prisma.$transaction((tx) =>
        access.authorize(tx, {
          actorId: requester.staffId, ownerId: owner.userId, resourceType: 'LAB_RESULT', resourceId: `share-${owner.userId}`,
          action: 'READ', requiredScope: 'LAB_RESULTS', purpose: 'CLINICAL_CARE',
        }),
      );
      expect(viaShare).toEqual({ authorized: false, reason: 'PERMISSION_NOT_FOUND' });
      const denial = await prisma.auditEvent.findFirstOrThrow({ where: { resourceId: `share-${owner.userId}`, action: 'ACCESS_DENIED' } });
      expect(denial.actorId).toBeNull();
      expect(denial.metadata).toMatchObject({ reason: 'PERMISSION_NOT_FOUND', claimedActorId: requester.staffId });

      // A staff member without a grant has no path at all.
      expect(await read(requester.staffId, `nogrant${randomUUID().slice(0, 8)}`, owner.userId)).toEqual({
        authorized: false,
        reason: 'BREAK_GLASS_GRANT_NOT_FOUND',
      });
    });
  });

  describe('independent review', () => {
    it('queues ended grants with overdue, denied-attempt, repeated-emergency and volume flags', async () => {
      const subject = await patient();
      const repeater = await createStaff(app, prisma, [StaffRole.SECURITY], 'repeater');

      const emergencies = [];
      for (let index = 0; index < 3; index += 1) {
        emergencies.push((await http().post('/staff/access-grants/emergency').set(staffBearer(repeater.token)).send(body(subject, { durationMinutes: 5 })).expect(201)).body);
      }
      expect(emergencies[2].suspicionFlags).toContain('REPEATED_EMERGENCY_ACCESS');

      for (let index = 0; index <= BREAK_GLASS_HIGH_VOLUME_THRESHOLD; index += 1) {
        await read(repeater.staffId, emergencies[0].id, subject);
      }
      for (const grant of emergencies) {
        await http().post(`/staff/access-grants/${grant.id}/revoke`).set(staffBearer(repeater.token)).send({ reason: 'Ending emergency access now' }).expect(200);
      }
      await read(repeater.staffId, emergencies[1].id, subject); // attempt after the end

      const old = await prisma.staffAccessGrant.create({
        data: {
          kind: 'EMERGENCY', status: 'ACTIVE', requestedById: repeater.staffId, subjectUserId: subject, scopes: ['LAB_RESULTS'],
          justification: JUSTIFICATION, durationMinutes: 10, requestedAt: new Date(Date.now() - 9 * 86_400_000),
          activatedAt: new Date(Date.now() - 9 * 86_400_000), expiresAt: new Date(Date.now() - 9 * 86_400_000 + 600_000),
        },
      });

      const queue = (await http().get('/staff/access-grants/reviews/queue').set(staffBearer(reviewer.token)).expect(200)).body as Array<Record<string, any>>;
      const byId = new Map(queue.map((entry) => [entry.id, entry]));
      const entry = (id: string) => {
        const found = byId.get(id);
        expect(found, `review queue entry ${id}`).toBeDefined();
        return found!;
      };

      expect(entry(emergencies[0].id).suspicionFlags).toContain('HIGH_ACCESS_VOLUME');
      expect(entry(emergencies[1].id).suspicionFlags).toContain('DENIED_ACCESS_ATTEMPTS');
      expect(entry(emergencies[1].id).deniedAttempts).toBe(1);
      expect(entry(old.id).reviewOverdue).toBe(true);
      expect(entry(emergencies[2].id).reviewOverdue).toBe(false);

      // Support staff cannot see the queue.
      await http().get('/staff/access-grants/reviews/queue').set(staffBearer(support.token)).expect(403);
    });

    it('is done by someone who neither requested nor approved the grant, once', async () => {
      const subject = await patient();
      const grant = (await http().post('/staff/access-grants').set(staffBearer(requester.token)).send(body(subject)).expect(201)).body;
      await http().post(`/staff/access-grants/${grant.id}/approve`).set(staffBearer(approver.token)).expect(200);

      // Not reviewable while still active.
      await http().post(`/staff/access-grants/${grant.id}/review`).set(staffBearer(reviewer.token)).send({ outcome: 'APPROPRIATE', notes: 'Reviewed too early' }).expect(409);
      await http().post(`/staff/access-grants/${grant.id}/revoke`).set(staffBearer(requester.token)).send({ reason: 'Work completed on the incident' }).expect(200);

      for (const conflicted of [requester, approver]) {
        const refused = await http().post(`/staff/access-grants/${grant.id}/review`).set(staffBearer(conflicted.token)).send({ outcome: 'APPROPRIATE', notes: 'Reviewing my own grant' }).expect(403);
        expect(refused.body.error).toBe('SEPARATION_OF_DUTIES');
      }

      const reviewed = await http().post(`/staff/access-grants/${grant.id}/review`).set(staffBearer(reviewer.token)).send({ outcome: 'APPROPRIATE', notes: 'Access matched incident INC-2041.' }).expect(200);
      expect(reviewed.body).toMatchObject({ reviewedById: reviewer.staffId, reviewOutcome: 'APPROPRIATE' });
      await http().post(`/staff/access-grants/${grant.id}/review`).set(staffBearer(reviewer.token)).send({ outcome: 'INAPPROPRIATE', notes: 'Changing my mind later' }).expect(409);

      // The database refuses a self-review even if the service were bypassed.
      const other = (await http().post('/staff/access-grants/emergency').set(staffBearer(requester.token)).send(body(subject, { durationMinutes: 5 })).expect(201)).body;
      await expectDbError(prisma.staffAccessGrant.update({
        where: { id: other.id },
        data: { reviewedById: requester.staffId, reviewedAt: new Date(), reviewOutcome: 'APPROPRIATE' },
      }), /independent_review/);
    });
  });
});
