import { randomUUID } from 'node:crypto';

import { Logger, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { runStaffAdmin } from '../src/cli/staff-admin.js';
import { StaffAdminCliModule } from '../src/cli/staff-admin.module.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { base32Decode, base32Encode } from '../src/modules/authentication/mfa/totp.js';
import { hashStaffToken } from '../src/modules/staff/staff-auth.service.js';
import { JsonLogger } from '../src/observability/json-logger.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { extractVerificationToken, waitForEmail } from './helpers/mailpit.js';
import { createScratchDatabase, migrateDeploy, withEnvironment } from './helpers/scratch-database.js';
import { createStaff, staffBearer, staffCode, staffLogin } from './helpers/staff-flow.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';

const INVITATION_SUBJECT = 'Your FEMME staff account invitation';

/**
 * Staff identity and token isolation (GOV-001, ADR-036): first-admin
 * bootstrap, invitation and TOTP enrolment, one-step password + TOTP
 * sign-in, generic failures, replay and lockout, session lifetime, and
 * strict separation of staff and patient tokens.
 */
describe('Staff authentication (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    try {
      // Runs even when a test or beforeAll failed (TD-58).
      if (prisma) await removeTestStaff(prisma);
    } finally {
      await app?.close();
    }
  });

  describe('first administrator bootstrap (CLI)', () => {
    it('refuses unknown operators, creates one admin by invitation only, then refuses a second', async () => {
      const db = await createScratchDatabase('femme_m14_bootstrap');

      try {
        expect(migrateDeploy(db.url).ok).toBe(true);
        const email = `first.admin.${randomUUID()}@staff.femme.test`;
        let out = '';
        let err = '';
        const io = { out: (line: string) => (out += line), err: (line: string) => (err += line) };
        const run = (args: string[], operators = 'boot.operator') =>
          withEnvironment({ DATABASE_URL: db.url, STAFF_ADMIN_OPERATORS: operators, NODE_ENV: 'test' }, () =>
            runStaffAdmin(args, io, () => NestFactory.createApplicationContext(StaffAdminCliModule, { logger: false })),
          );
        const args = (operator: string) => [
          'bootstrap-admin', '--email', email, '--display-name', 'First Admin',
          '--operator', operator, '--reason', 'Initial administrator for M1.4 verification',
        ];

        expect(await run(args('intruder'))).toBe(2);
        expect(err).toContain('STAFF_BOOTSTRAP_NOT_AUTHORISED');
        expect(await db.query(`SELECT 1 FROM "StaffAccount"`)).toEqual([]);

        const sentAfter = new Date(Date.now() - 1_000);
        expect(await run(args('boot.operator'))).toBe(0);
        // No secret is printed: the invitation is emailed.
        expect(out).not.toMatch(/token/i);
        const message = await waitForEmail(email, INVITATION_SUBJECT, sentAfter);
        expect(extractVerificationToken(message)).toMatch(/^[A-Za-z0-9_-]{43}$/);

        const [staff] = await db.query<{ status: string; passwordHash: string | null }>(
          `SELECT "status"::text AS status, "passwordHash" FROM "StaffAccount"`,
        );
        expect(staff).toEqual({ status: 'INVITED', passwordHash: null });
        const roles = await db.query(`SELECT "role"::text AS role FROM "StaffRoleAssignment" WHERE "revokedAt" IS NULL`);
        expect(roles).toEqual([{ role: 'ADMIN' }]);

        // A second bootstrap is refused while an admin exists.
        err = '';
        expect(await run([...args('boot.operator')].map((value) => (value === email ? `second.${email}` : value)))).toBe(2);
        expect(err).toContain('administrator already exists');

        const audit = await db.query<{ metadata: Record<string, unknown> }>(
          `SELECT "metadata" FROM "AuditEvent" WHERE "resourceType" IN ('STAFF_ACCOUNT', 'STAFF_BOOTSTRAP') ORDER BY "occurredAt"`,
        );
        expect(audit.map((row) => row.metadata.operation ?? row.metadata.decision)).toEqual(['DENIED', 'staff_admin_bootstrapped']);
        expect(audit[1].metadata).toMatchObject({ operator: 'boot.operator', channel: 'cli' });
      } finally {
        await db.drop();
      }
    }, 120_000);

    it('creates the first administrator and her invitation atomically, and re-issues a lost invitation only while she is the sole, never-enrolled administrator (M0.5, OPS-001)', async () => {
      const db = await createScratchDatabase('femme_m05_bootstrap');

      try {
        expect(migrateDeploy(db.url).ok).toBe(true);
        const email = `atomic.admin.${randomUUID()}@staff.femme.test`;
        let err = '';
        let out = '';
        const io = { out: (line: string) => (out += line), err: (line: string) => (err += line) };
        const run = (args: string[]) =>
          withEnvironment({ DATABASE_URL: db.url, STAFF_ADMIN_OPERATORS: 'boot.operator', NODE_ENV: 'test' }, () =>
            runStaffAdmin(args, io, () => NestFactory.createApplicationContext(StaffAdminCliModule, { logger: false })),
          );
        const reason = ['--operator', 'boot.operator', '--reason', 'Lost first-administrator invitation (M0.5 test)'];
        const bootstrap = ['bootstrap-admin', '--email', email, '--display-name', 'Atomic Admin', ...reason];
        const reissue = (target = email, operator = 'boot.operator') =>
          ['reissue-admin-invitation', '--email', target, '--operator', operator, '--reason', 'Lost first-administrator invitation (M0.5 test)'];

        // An invitation that cannot be written leaves no administrator behind.
        await db.exec(`CREATE FUNCTION "m05_refuse_invitation"() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'injected invitation failure'; END $$ LANGUAGE plpgsql;
                       CREATE TRIGGER "m05_refuse_invitation" BEFORE INSERT ON "StaffInvitation" FOR EACH ROW EXECUTE FUNCTION "m05_refuse_invitation"();`);
        expect(await run(bootstrap)).toBe(1);
        expect(err).toContain('injected invitation failure');
        expect(await db.query(`SELECT 1 FROM "StaffAccount"`)).toEqual([]);
        expect(await db.query(`SELECT 1 FROM "StaffRoleAssignment"`)).toEqual([]);
        expect(await db.query(`SELECT 1 FROM "AuditEvent" WHERE "metadata" ->> 'operation' = 'staff_admin_bootstrapped'`)).toEqual([]);
        await db.exec(`DROP TRIGGER "m05_refuse_invitation" ON "StaffInvitation"; DROP FUNCTION "m05_refuse_invitation"();`);

        // Bootstrap then succeeds: the account and exactly one usable invitation exist together.
        expect(await run(bootstrap)).toBe(0);
        const firstEmail = await waitForEmail(email, INVITATION_SUBJECT, new Date(Date.now() - 5_000));
        const firstToken = extractVerificationToken(firstEmail);
        expect(await db.query(`SELECT "tokenHash" AS h FROM "StaffInvitation" WHERE "usedAt" IS NULL`)).toEqual([{ h: hashStaffToken(firstToken) }]);

        // Re-issue: refused for an unlisted operator (audited) and for anyone but the sole invited administrator.
        err = '';
        expect(await run(reissue(email, 'intruder'))).toBe(2);
        expect(err).toContain('STAFF_BOOTSTRAP_NOT_AUTHORISED');
        err = '';
        expect(await run(reissue(`nobody.${randomUUID()}@staff.femme.test`))).toBe(2);
        expect(err).toContain('sole administrator');

        // Re-issue for her: the earlier invitation is spent, a new one is emailed, nothing secret is printed.
        out = '';
        const sentAfter = new Date(Date.now() - 1_000);
        expect(await run(reissue())).toBe(0);
        expect(out).not.toMatch(/token/i);
        const secondToken = extractVerificationToken(await waitForEmail(email, INVITATION_SUBJECT, sentAfter));
        expect(secondToken).not.toBe(firstToken);
        const invitations = await db.query<{ h: string; spent: boolean }>(`SELECT "tokenHash" AS h, "usedAt" IS NOT NULL AS spent FROM "StaffInvitation" ORDER BY "createdAt"`);
        expect(invitations).toEqual([{ h: hashStaffToken(firstToken), spent: true }, { h: hashStaffToken(secondToken), spent: false }]);
        const audit = await db.query<{ metadata: Record<string, unknown> }>(`SELECT "metadata" FROM "AuditEvent" WHERE "metadata" ->> 'operation' = 'staff_admin_invitation_reissued'`);
        expect(audit).toHaveLength(1);
        expect(audit[0].metadata).toMatchObject({ operator: 'boot.operator', channel: 'cli' });
        expect(JSON.stringify(audit)).not.toContain(secondToken);

        // Never for an account in use, and never while another administrator exists.
        const unspent = () => db.query(`SELECT 1 FROM "StaffInvitation" WHERE "usedAt" IS NULL`);
        await db.exec(`UPDATE "StaffAccount" SET "passwordHash" = 'set' WHERE "email" = '${email}'`);
        err = '';
        expect(await run(reissue())).toBe(2);
        expect(err).toContain('never enrolled');
        await db.exec(`UPDATE "StaffAccount" SET "passwordHash" = NULL WHERE "email" = '${email}';
                       INSERT INTO "StaffAccount" ("id","email","displayName","status","updatedAt") VALUES ('second-admin','second.${randomUUID()}@staff.femme.test','Second','ACTIVE',NOW());
                       INSERT INTO "StaffRoleAssignment" ("id","staffId","role","reason") VALUES ('second-admin-role','second-admin','ADMIN','Second administrator for the M0.5 test');`);
        expect(await run(reissue())).toBe(2);
        expect(await unspent()).toHaveLength(1);
      } finally {
        await db.drop();
      }
    }, 180_000);
  });

  describe('invitation and enrolment', () => {
    it('sets a password and TOTP from a single-use invitation; no session until sign-in with both', async () => {
      const admin = await createStaff(app, prisma, [StaffRole.ADMIN], 'admin');
      const email = `invitee.${randomUUID()}@staff.femme.test`;
      const sentAfter = new Date(Date.now() - 1_000);

      const invited = await http()
        .post('/staff/admin/staff')
        .set(staffBearer(admin.token))
        .send({ email, displayName: 'Invited Support', roles: ['SUPPORT'], reason: 'New support team member' })
        .expect(201);
      expect(invited.body).toMatchObject({ email, status: 'INVITED' });
      expect(JSON.stringify(invited.body)).not.toMatch(/passwordHash|mfaSecret|token/);

      const token = extractVerificationToken(await waitForEmail(email, INVITATION_SUBJECT, sentAfter));
      const password = `Staff-Invitee-${randomUUID()}`;

      // Password alone gives nothing: sign-in is refused before enrolment.
      const accepted = await http().post('/staff/auth/invitations/accept').send({ token, password }).expect(200);
      expect(accepted.body.accessToken).toBeUndefined();
      await http().post('/staff/auth/invitations/accept').send({ token, password }).expect(400); // single use

      const secret = base32Decode(accepted.body.secret);
      await http().post('/staff/auth/login').send({ email, password, code: staffCode(secret) }).expect(401);

      await http().post('/staff/auth/invitations/confirm').send({ enrolmentToken: accepted.body.enrolmentToken, code: '000000' }).expect(400);
      const confirmed = await http()
        .post('/staff/auth/invitations/confirm')
        .send({ enrolmentToken: accepted.body.enrolmentToken, code: staffCode(secret) })
        .expect(200);
      expect(confirmed.body).toEqual({ activated: true });
      expect(confirmed.body.accessToken).toBeUndefined();

      const signedIn = await http().post('/staff/auth/login').send({ email, password, code: staffCode(secret, 1) }).expect(200);
      const me = await http().get('/staff/auth/me').set(staffBearer(signedIn.body.accessToken)).expect(200);
      expect(me.body).toMatchObject({ email, roles: ['SUPPORT'], permissions: ['ACCOUNT_SUPPORT_ACT', 'ACCOUNT_SUPPORT_READ', 'DATA_RIGHTS_MONITOR'] });

      const stored = await prisma.staffAccount.findUniqueOrThrow({ where: { email } });
      expect(stored.mfaSecretCiphertext).toMatch(/^v1\./);
      expect(stored.mfaSecretCiphertext).not.toContain(accepted.body.secret);
    });
  });

  describe('invitation atomicity (M0.5, OPS-001)', () => {
    const refuseInvitations = async () =>
      prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "m05_refuse_invitation"() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'injected invitation failure'; END $$ LANGUAGE plpgsql`)
        .then(() => prisma.$executeRawUnsafe(`CREATE TRIGGER "m05_refuse_invitation" BEFORE INSERT ON "StaffInvitation" FOR EACH ROW EXECUTE FUNCTION "m05_refuse_invitation"()`));
    const allowInvitations = async () => {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "m05_refuse_invitation" ON "StaffInvitation"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "m05_refuse_invitation"()`);
    };

    it('never leaves an invited account without its invitation', async () => {
      const admin = await createStaff(app, prisma, [StaffRole.ADMIN], 'atomic');
      const email = `atomic.invitee.${randomUUID()}@staff.femme.test`;
      await refuseInvitations();
      try {
        await http().post('/staff/admin/staff').set(staffBearer(admin.token))
          .send({ email, displayName: 'Atomic Invitee', roles: ['SUPPORT'], reason: 'Invitation atomicity check' })
          .expect(500);
      } finally {
        await allowInvitations();
      }
      expect(await prisma.staffAccount.findUnique({ where: { email } })).toBeNull();
      expect(await prisma.auditEvent.count({ where: { staffActorId: admin.staffId, metadata: { path: ['operation'], equals: 'staff_invited' } } })).toBe(0);
    });

    it('never resets an account for re-invitation without issuing its new invitation', async () => {
      const admin = await createStaff(app, prisma, [StaffRole.ADMIN], 'atomic');
      const target = await createStaff(app, prisma, [StaffRole.SUPPORT], 'atomic-target');
      const before = await prisma.staffAccount.findUniqueOrThrow({ where: { id: target.staffId } });
      const sessionsBefore = await prisma.staffSession.count({ where: { staffId: target.staffId, revokedAt: null } });
      await refuseInvitations();
      try {
        await http().post(`/staff/admin/staff/${target.staffId}/reinvite`).set(staffBearer(admin.token))
          .send({ reason: 'Invitation atomicity check' })
          .expect(500);
      } finally {
        await allowInvitations();
      }
      const after = await prisma.staffAccount.findUniqueOrThrow({ where: { id: target.staffId } });
      expect(after).toMatchObject({ status: before.status, passwordHash: before.passwordHash, mfaEnabledAt: before.mfaEnabledAt });
      expect(await prisma.staffSession.count({ where: { staffId: target.staffId, revokedAt: null } })).toBe(sessionsBefore);
      expect(await prisma.auditEvent.count({ where: { staffActorId: admin.staffId, metadata: { path: ['operation'], equals: 'staff_reinvited' } } })).toBe(0);
    });
  });

  describe('sign-in', () => {
    it('answers every failure identically: unknown email, wrong password, wrong code', async () => {
      const staff = await createStaff(app, prisma, [StaffRole.SUPPORT], 'signin');
      const attempts = await Promise.all([
        http().post('/staff/auth/login').send({ email: `nobody.${randomUUID()}@staff.femme.test`, password: staff.password, code: '123456' }),
        http().post('/staff/auth/login').send({ email: staff.email, password: 'Wrong-Password-12345', code: staffCode(staff.secret) }),
        http().post('/staff/auth/login').send({ email: staff.email, password: staff.password, code: '000000' }),
      ]);

      for (const attempt of attempts) {
        expect(attempt.status).toBe(401);
        expect(attempt.body.message).toBe('Invalid staff credentials.');
      }
    });

    it('rejects a replayed TOTP code and locks the factor after 10 wrong codes', async () => {
      const staff = await createStaff(app, prisma, [StaffRole.SUPPORT], 'replay');
      const code = staffCode(staff.secret, 1);

      await http().post('/staff/auth/login').send({ email: staff.email, password: staff.password, code }).expect(200);
      await http().post('/staff/auth/login').send({ email: staff.email, password: staff.password, code }).expect(401);

      for (let attempt = 0; attempt < 10; attempt += 1) {
        await http().post('/staff/auth/login').send({ email: staff.email, password: staff.password, code: '000000' }).expect(401);
      }

      await prisma.staffAccount.update({ where: { id: staff.staffId }, data: { mfaLastUsedStep: null } });
      await http()
        .post('/staff/auth/login')
        .send({ email: staff.email, password: staff.password, code: staffCode(staff.secret) })
        .expect(401);
      const locked = await prisma.staffAccount.findUniqueOrThrow({ where: { id: staff.staffId } });
      expect(locked.mfaLockedUntil?.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);

      const failures = await prisma.auditEvent.count({
        where: { staffActorId: staff.staffId, action: 'ACCESS_DENIED', resourceType: 'STAFF_SESSION' },
      });
      expect(failures).toBeGreaterThanOrEqual(11);
    });

    it('issues 30-minute sessions bound to a session row; logout and expiry end them', async () => {
      const staff = await createStaff(app, prisma, [StaffRole.SUPPORT], 'session');
      const payload = new JwtService().decode(staff.token) as { exp: number; iat: number; aud: string; typ: string };
      expect(payload.exp - payload.iat).toBe(30 * 60);
      expect(payload).toMatchObject({ aud: 'femme-staff', typ: 'staff' });

      await http().get('/staff/auth/me').set(staffBearer(staff.token)).expect(200);
      await http().post('/staff/auth/logout').set(staffBearer(staff.token)).expect(204);
      await http().get('/staff/auth/me').set(staffBearer(staff.token)).expect(401);

      const second = await staffLogin(app, prisma, staff);
      await prisma.staffSession.updateMany({ where: { staffId: staff.staffId, revokedAt: null }, data: { expiresAt: new Date(Date.now() - 1_000) } });
      await http().get('/staff/auth/me').set(staffBearer(second)).expect(401);
    });

    it('stops a disabled staff member and a revoked role immediately', async () => {
      const admin = await createStaff(app, prisma, [StaffRole.ADMIN], 'admin');
      const support = await createStaff(app, prisma, [StaffRole.SUPPORT], 'support');
      const patient = await createVerifiedAccount(app, prisma);

      await http().get('/staff/support/accounts').query({ email: patient.email }).set(staffBearer(support.token)).expect(200);

      await http()
        .post(`/staff/admin/staff/${support.staffId}/roles/revoke`)
        .set(staffBearer(admin.token))
        .send({ role: 'SUPPORT', reason: 'Moved to another team' })
        .expect(200);
      await http().get('/staff/support/accounts').query({ email: patient.email }).set(staffBearer(support.token)).expect(403);

      await http()
        .post(`/staff/admin/staff/${support.staffId}/disable`)
        .set(staffBearer(admin.token))
        .send({ reason: 'Left the organisation' })
        .expect(200);
      await http().get('/staff/auth/me').set(staffBearer(support.token)).expect(401);
      await http()
        .post('/staff/auth/login')
        .send({ email: support.email, password: support.password, code: staffCode(support.secret, 1) })
        .expect(401);
    });
  });

  describe('token isolation', () => {
    it('patient APIs reject staff tokens and staff APIs reject patient tokens', async () => {
      const staff = await createStaff(app, prisma, [StaffRole.SECURITY, StaffRole.SUPPORT, StaffRole.ADMIN], 'iso');
      const patient = await createVerifiedAccount(app, prisma);
      const patientToken = (await login(app, patient)).accessToken;

      for (const path of ['/auth/sessions', '/consent/centre', '/health/events', '/auth/mfa']) {
        await http().get(path).set(staffBearer(staff.token)).expect(401);
      }

      for (const path of ['/staff/auth/me', '/staff/admin/staff', '/staff/access-grants', '/staff/consent-policies']) {
        await http().get(path).set(staffBearer(patientToken)).expect(401);
      }
    });

    it('rejects tokens with the wrong secret, audience or type even if otherwise valid', async () => {
      const staff = await createStaff(app, prisma, [StaffRole.SECURITY], 'forge');
      const session = await prisma.staffSession.findFirstOrThrow({ where: { staffId: staff.staffId, revokedAt: null } });
      const jwt = new JwtService();
      const base = { sub: staff.staffId, sid: session.id, typ: 'staff' };
      const issuer = process.env.AUTH_ISSUER ?? 'femme-api';

      const forged = [
        // Signed with the patient secret.
        await jwt.signAsync(base, { secret: process.env.JWT_ACCESS_SECRET!, audience: 'femme-staff', issuer, expiresIn: '5m' }),
        // Staff secret, patient audience.
        await jwt.signAsync(base, { secret: process.env.STAFF_JWT_SECRET!, audience: 'femme-platform', issuer, expiresIn: '5m' }),
        // Staff secret and audience, wrong type.
        await jwt.signAsync({ ...base, typ: 'patient' }, { secret: process.env.STAFF_JWT_SECRET!, audience: 'femme-staff', issuer, expiresIn: '5m' }),
      ];

      for (const token of forged) {
        await http().get('/staff/auth/me').set(staffBearer(token)).expect(401);
      }

      // A staff-shaped token signed with the staff secret is never a patient token.
      const patientShaped = await jwt.signAsync(
        { sub: staff.staffId, email: staff.email, sid: session.id },
        { secret: process.env.STAFF_JWT_SECRET!, audience: 'femme-platform', issuer, expiresIn: '5m' },
      );
      await http().get('/auth/sessions').set(staffBearer(patientShaped)).expect(401);
    });
  });

  it('keeps passwords, TOTP secrets, tokens and justifications out of logs in staff flows', async () => {
    const lines: string[] = [];
    const logger = new JsonLogger({ level: 'debug', write: (line) => lines.push(line) });
    app.useLogger(logger);
    Logger.overrideLogger(logger);

    try {
      const admin = await createStaff(app, prisma, [StaffRole.ADMIN, StaffRole.SECURITY], 'logs');
      const email = `logged.${randomUUID()}@staff.femme.test`;
      const sentAfter = new Date(Date.now() - 1_000);
      await http().post('/staff/admin/staff').set(staffBearer(admin.token)).send({ email, displayName: 'Logged', roles: ['SUPPORT'], reason: 'Logging review fixture' }).expect(201);
      const invitation = extractVerificationToken(await waitForEmail(email, INVITATION_SUBJECT, sentAfter));
      const password = `Staff-Logged-${randomUUID()}`;
      const accepted = await http().post('/staff/auth/invitations/accept').send({ token: invitation, password }).expect(200);
      await http().post('/staff/auth/login').send({ email, password: 'Wrong-Password-123456', code: '000000' }).expect(401);

      const patient = await createVerifiedAccount(app, prisma);
      const justification = `Logging review justification ${randomUUID()} for incident handling`;
      await http()
        .post('/staff/access-grants/emergency')
        .set(staffBearer(admin.token))
        .send({ subjectUserId: patient.userId, scopes: ['LAB_RESULTS'], justification, durationMinutes: 5 })
        .expect(201);

      const secrets = [admin.password, admin.token, base32Encode(admin.secret), invitation, password, accepted.body.secret, accepted.body.enrolmentToken, justification];
      expect(lines.length).toBeGreaterThan(0);

      for (const line of lines) {
        for (const secret of secrets) {
          expect(line).not.toContain(secret);
        }
      }

      await prisma.staffAccessGrant.deleteMany({ where: { subjectUserId: patient.userId } });
    } finally {
      Logger.overrideLogger(true);
    }
  });
});
