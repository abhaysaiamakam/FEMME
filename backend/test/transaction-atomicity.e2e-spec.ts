import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, ConsentType, StaffRole } from '../src/generated/prisma/client.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { requestResetToken } from './helpers/mfa-flow.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer } from './helpers/staff-flow.js';

/**
 * OPS-001 (M0.5 W1): no partial writes. For one representative of each
 * multi-write class, the LAST write of the transaction (its audit event) is
 * made to fail with an injected trigger; every earlier write must roll back.
 * The document upload/extraction/outbox case is covered by
 * `outbox-reliability.e2e-spec.ts` ("rolls back the extraction, outbox event
 * and document update together").
 */
describe('Transaction atomicity (OPS-001, e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const policies: string[] = [];

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function person() {
    const account = await createVerifiedAccount(app, prisma);
    users.push(account.userId);
    return { ...account, token: (await login(app, account)).accessToken };
  }

  /** Makes the audit write fail when `metadata ->> key = value` (and the resource type matches, if given). */
  async function failAuditWhere(key: string, value: string, resourceType = '*') {
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "m05_fail_audit"() RETURNS trigger AS $$
      BEGIN
        IF NEW."metadata" ->> TG_ARGV[0] = TG_ARGV[1] AND (TG_ARGV[2] = '*' OR NEW."resourceType" = TG_ARGV[2]) THEN
          RAISE EXCEPTION 'injected audit failure';
        END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER "m05_fail_audit" BEFORE INSERT ON "AuditEvent" FOR EACH ROW EXECUTE FUNCTION "m05_fail_audit"('${key}', '${value}', '${resourceType}')`,
    );
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 60_000);

  afterEach(async () => {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "m05_fail_audit" ON "AuditEvent"`);
    await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "m05_fail_audit"()`);
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await removeTestStaff(prisma);
        await prisma.user.deleteMany({ where: { id: { in: users } } });
        await prisma.consentPolicy.deleteMany({ where: { id: { in: policies } } });
      }
    } finally {
      await app?.close();
    }
  });

  it('health record create: no record without its audit event', async () => {
    const owner = await person();
    await failAuditWhere('operation', 'medical_condition_created');
    await http().post('/health/conditions').set(bearer(owner.token)).send({ name: 'Atomicity' }).expect(500);
    expect(await prisma.medicalCondition.count({ where: { userId: owner.userId } })).toBe(0);
  });

  it('revision-captured update: neither the change nor its revision persists', async () => {
    const owner = await person();
    const created = (await http().post('/health/conditions').set(bearer(owner.token)).send({ name: 'Before' }).expect(201)).body;
    await failAuditWhere('operation', 'medical_condition_updated');
    await http().patch(`/health/conditions/${created.id}`).set(bearer(owner.token)).send({ name: 'After' }).expect(500);
    expect(await prisma.medicalCondition.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ name: 'Before', revision: 1 });
    expect(await prisma.recordRevision.count({ where: { recordId: created.id } })).toBe(0);
  });

  it('consent decision: no decision without its audit event', async () => {
    const owner = await person();
    // Its own ACTIVE policy: the test must not depend on what other suites left in femme_test.
    const policy = await prisma.consentPolicy.create({
      data: {
        type: ConsentType.DOCUMENT_PROCESSING,
        purposeKey: 'DOCUMENT_REVIEW',
        version: `atomicity-${randomUUID()}`,
        title: 'E2E atomicity consent policy',
        summary: 'Synthetic test policy.',
        policyText: `Synthetic test policy for the consent atomicity case ${randomUUID()}.`,
        status: ConsentPolicyStatus.ACTIVE,
        effectiveAt: new Date(Date.now() - 1_000),
      },
    });
    policies.push(policy.id);
    const before = await prisma.healthConsent.count({ where: { userId: owner.userId } });
    await failAuditWhere('decision', 'GRANTED', 'HEALTH_CONSENT');
    await http().post('/consent/grant').set(bearer(owner.token)).send({ policyId: policy.id, accepted: true }).expect(500);
    expect(await prisma.healthConsent.count({ where: { userId: owner.userId } })).toBe(before);
  });

  it('staff role grant: no role without its audit event', async () => {
    const admin = await createStaff(app, prisma, [StaffRole.ADMIN], 'atomicity');
    const target = await createStaff(app, prisma, [StaffRole.SUPPORT], 'atomicity-target');
    await failAuditWhere('operation', 'staff_role_granted');
    await http().post(`/staff/admin/staff/${target.staffId}/roles`).set(staffBearer(admin.token))
      .send({ role: 'SECURITY', reason: 'Atomicity check for a role grant' }).expect(500);
    expect(await prisma.staffRoleAssignment.count({ where: { staffId: target.staffId, role: 'SECURITY' } })).toBe(0);
  });

  it('password-reset completion: password, token and sessions all unchanged', async () => {
    const owner = await person();
    const token = await requestResetToken(app, owner.email);
    const sessionsBefore = await prisma.authSession.count({ where: { userId: owner.userId, revokedAt: null } });
    await failAuditWhere('operation', 'password_reset_completed');
    await http().post('/auth/password-reset/confirm').send({ token, newPassword: 'Atomicity-New-Password-2026!' }).expect(500);

    expect(await prisma.authSession.count({ where: { userId: owner.userId, revokedAt: null } })).toBe(sessionsBefore);
    expect(await prisma.passwordResetToken.count({ where: { userId: owner.userId, usedAt: { not: null } } })).toBe(0);
    await login(app, owner);
  });

  it('profile section with assertion supersession: neither the entry nor the supersession persists', async () => {
    const owner = await person();
    await http().put('/health/profile/me/sections/allergies/assertion').set(bearer(owner.token)).send({ kind: 'NONE_KNOWN' }).expect(200);
    await failAuditWhere('operation', 'profile_section_created');
    await http().post('/health/profile/me/allergies').set(bearer(owner.token))
      .send({ substance: 'Penicillin', category: 'DRUG', assertion: 'SUSPECTED' }).expect(500);
    expect(await prisma.allergy.count({ where: { userId: owner.userId } })).toBe(0);
    const assertion = (await http().get('/health/profile/me/sections/allergies/assertion').set(bearer(owner.token)).expect(200)).body.assertion;
    expect(assertion).toMatchObject({ kind: 'NONE_KNOWN' });
  });
});
