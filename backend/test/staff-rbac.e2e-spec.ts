import { randomUUID } from 'node:crypto';

import { RequestMethod, type INestApplication } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { HealthEventType, StaffRole } from '../src/generated/prisma/client.js';
import { JwtAuthGuard } from '../src/modules/authentication/guards/jwt-auth.guard.js';
import { STAFF_PERMISSION_KEY, StaffAuthGuard } from '../src/modules/staff/staff-auth.guard.js';
import { ROLE_PERMISSIONS, type StaffPermission } from '../src/modules/staff/staff-permissions.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { expectDbError } from './helpers/db-error.js';

interface DiscoveredRoute {
  method: string;
  path: string;
  permissions: StaffPermission[] | undefined;
  guards: unknown[];
}

const METHOD_NAMES: Record<number, string> = {
  [RequestMethod.GET]: 'get',
  [RequestMethod.POST]: 'post',
  [RequestMethod.PUT]: 'put',
  [RequestMethod.DELETE]: 'delete',
  [RequestMethod.PATCH]: 'patch',
};

/** Every HTTP route registered in the application, from controller metadata. */
function discoverRoutes(app: INestApplication): DiscoveredRoute[] {
  const routes: DiscoveredRoute[] = [];

  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as (new (...args: never[]) => unknown) | undefined;
      if (!controller) continue;

      const base = String(Reflect.getMetadata('path', controller) ?? '');
      const classGuards = (Reflect.getMetadata('__guards__', controller) as unknown[]) ?? [];

      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = controller.prototype[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;

        const method = Reflect.getMetadata('method', handler) as number | undefined;
        const path = Reflect.getMetadata('path', handler) as string | undefined;
        if (method === undefined || path === undefined) continue;

        const full = `/${[base, path].filter((part) => part && part !== '/').join('/')}`.replace(/\/+/g, '/');
        routes.push({
          method: METHOD_NAMES[method],
          path: full,
          permissions: Reflect.getMetadata(STAFF_PERMISSION_KEY, handler) as StaffPermission[] | undefined,
          guards: [...classGuards, ...((Reflect.getMetadata('__guards__', handler) as unknown[]) ?? [])],
        });
      }
    }
  }

  return routes;
}

const concrete = (path: string) => path.replace(/:[A-Za-z]+/g, 'nonexistent000000000000');

/**
 * Role matrix and staff administration (GOV-001, GOV-002, IDN-079, SEC-003,
 * SEC-042 mechanism, ADR-037). The matrix is generated from the live route
 * table, so a new route cannot escape it.
 */
describe('Staff RBAC and administration (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let routes: DiscoveredRoute[];
  const byRole = new Map<StaffRole | 'NONE', TestStaff>();

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    routes = discoverRoutes(app);

    for (const role of Object.values(StaffRole)) {
      byRole.set(role, await createStaff(app, prisma, [role], role.toLowerCase()));
    }
    byRole.set('NONE', await createStaff(app, prisma, [], 'none'));
  }, 120_000);

  afterAll(async () => {
    try {
      // Runs even when a test or beforeAll failed (TD-58).
      if (prisma) await removeTestStaff(prisma);
    } finally {
      await app?.close();
    }
  });

  describe('generated role × route matrix', () => {
    it('declares a permission on every staff resource route (deny by default)', () => {
      const staffRoutes = routes.filter((route) => route.path.startsWith('/staff/'));
      const authenticated = staffRoutes.filter((route) => route.guards.includes(StaffAuthGuard));
      expect(authenticated.length).toBeGreaterThan(20);

      for (const route of authenticated) {
        const selfService = route.path === '/staff/auth/logout' || route.path === '/staff/auth/me';
        expect(selfService || (route.permissions?.length ?? 0) > 0, `${route.method} ${route.path}`).toBe(true);
      }

      // Every staff route is either public sign-in/enrolment or staff-authenticated.
      for (const route of staffRoutes) {
        const isPublicAuth = /^\/staff\/auth\/(login|invitations\/(accept|confirm))$/.test(route.path);
        expect(isPublicAuth || route.guards.includes(StaffAuthGuard), `${route.method} ${route.path}`).toBe(true);
      }
    });

    it('allows each role exactly its permissions on every staff route', async () => {
      const permissioned = routes.filter((route) => route.permissions?.length);
      let checked = 0;

      for (const route of permissioned) {
        for (const [role, staff] of byRole) {
          const held = role === 'NONE' ? [] : ROLE_PERMISSIONS[role];
          const allowed = route.permissions!.some((permission) => held.includes(permission));
          const response = await http()[route.method as 'get'](concrete(route.path)).set(staffBearer(staff.token)).send({});

          if (allowed) {
            expect([401, 403], `${role} ${route.method} ${route.path} -> ${response.status}`).not.toContain(response.status);
          } else {
            expect(response.status, `${role} ${route.method} ${route.path}`).toBe(403);
            expect(response.body.error).toBe('STAFF_PERMISSION_DENIED');
          }
          checked += 1;
        }
      }

      expect(checked).toBe(permissioned.length * byRole.size);
    }, 120_000);

    it('rejects patient tokens on every staff route, and staff tokens on every patient route', async () => {
      const patient = await createVerifiedAccount(app, prisma);
      const patientToken = (await login(app, patient)).accessToken;
      const allRoles = await createStaff(app, prisma, Object.values(StaffRole), 'all');

      for (const route of routes.filter((candidate) => candidate.guards.includes(StaffAuthGuard))) {
        const response = await http()[route.method as 'get'](concrete(route.path)).set(staffBearer(patientToken)).send({});
        expect(response.status, `patient -> ${route.method} ${route.path}`).toBe(401);
      }

      const patientRoutes = routes.filter((candidate) => candidate.guards.includes(JwtAuthGuard));
      expect(patientRoutes.length).toBeGreaterThan(40);

      for (const route of patientRoutes) {
        const response = await http()[route.method as 'get'](concrete(route.path)).set(staffBearer(allRoles.token)).send({});
        expect(response.status, `staff -> ${route.method} ${route.path}`).toBe(401);
      }
    }, 120_000);

    it('has no staff route that reads health records or resets patient MFA or passwords', () => {
      const staffPaths = routes.filter((route) => route.path.startsWith('/staff/')).map((route) => route.path);

      for (const path of staffPaths) {
        expect(path).not.toMatch(/health|record|document|symptom|cycle|medication|measurement|timeline|mfa|password-reset/i);
      }

      // No role carries a health-data permission.
      for (const permissions of Object.values(ROLE_PERMISSIONS)) {
        for (const permission of permissions) {
          // e.g. HEALTH_READ, MEDICAL_RECORDS, DOCUMENT_VIEW, RECORD_READ would all be refused here.
          expect(permission).not.toMatch(/HEALTH|MEDICAL|DOCUMENT|RECORDS|RECORD_READ/);
        }
      }
    });
  });

  describe('role administration', () => {
    it('refuses self-administration and audits role changes with a reason', async () => {
      const admin = await createStaff(app, prisma, [StaffRole.ADMIN], 'self');
      const target = await createStaff(app, prisma, [], 'target');

      const self = await http()
        .post(`/staff/admin/staff/${admin.staffId}/roles`)
        .set(staffBearer(admin.token))
        .send({ role: 'SECURITY', reason: 'Trying to grant myself security' })
        .expect(403);
      expect(self.body.error).toBe('STAFF_SELF_ADMINISTRATION_REFUSED');

      await http()
        .post(`/staff/admin/staff/${target.staffId}/roles`)
        .set(staffBearer(admin.token))
        .send({ role: 'SUPPORT', reason: 'Joining the support rota' })
        .expect(201);

      const audit = await prisma.auditEvent.findFirst({
        where: { staffActorId: admin.staffId, resourceType: 'STAFF_ROLE' },
      });
      expect(audit?.metadata).toMatchObject({ operation: 'staff_role_granted', staffId: target.staffId, role: 'SUPPORT', reason: 'Joining the support rota' });

      // Assignments cannot be edited in place.
      const assignment = await prisma.staffRoleAssignment.findFirstOrThrow({ where: { staffId: target.staffId, role: 'SUPPORT' } });
      await expectDbError(
        prisma.staffRoleAssignment.update({ where: { id: assignment.id }, data: { role: 'ADMIN' } }),
      /immutable/);
    });

    it('grants a role only once under concurrent requests', async () => {
      const [adminA, adminB] = [await createStaff(app, prisma, [StaffRole.ADMIN], 'ca'), await createStaff(app, prisma, [StaffRole.ADMIN], 'cb')];
      const target = await createStaff(app, prisma, [], 'concurrent');

      const results = await Promise.all(
        [adminA, adminB].map((admin) =>
          http()
            .post(`/staff/admin/staff/${target.staffId}/roles`)
            .set(staffBearer(admin.token))
            .send({ role: 'SECURITY', reason: 'Concurrent grant test case' }),
        ),
      );

      expect(results.map((result) => result.status).sort((a, b) => a - b)).toEqual([201, 409]);
      expect(await prisma.staffRoleAssignment.count({ where: { staffId: target.staffId, role: 'SECURITY', revokedAt: null } })).toBe(1);
    });

    it('never removes the last active administrator, even when two admins revoke each other concurrently', async () => {
      const adminA = await createStaff(app, prisma, [StaffRole.ADMIN], 'lasta');
      const adminB = await createStaff(app, prisma, [StaffRole.ADMIN], 'lastb');

      // Isolate: disable every other active administrator fixture in the test database.
      await prisma.staffAccount.updateMany({
        where: { id: { notIn: [adminA.staffId, adminB.staffId] }, status: 'ACTIVE', roles: { some: { role: 'ADMIN', revokedAt: null } } },
        data: { status: 'DISABLED' },
      });

      const results = await Promise.all([
        http().post(`/staff/admin/staff/${adminB.staffId}/roles/revoke`).set(staffBearer(adminA.token)).send({ role: 'ADMIN', reason: 'Mutual revocation race' }),
        http().post(`/staff/admin/staff/${adminA.staffId}/roles/revoke`).set(staffBearer(adminB.token)).send({ role: 'ADMIN', reason: 'Mutual revocation race' }),
      ]);

      const statuses = results.map((result) => result.status).sort((a, b) => a - b);
      // One may succeed; the other must find itself the last admin (409) or no longer authorised (403).
      expect(statuses[0]).toBe(200);
      expect([403, 409]).toContain(statuses[1]);

      const remaining = await prisma.staffRoleAssignment.count({
        where: { role: 'ADMIN', revokedAt: null, staff: { status: 'ACTIVE' } },
      });
      expect(remaining).toBe(1);
    });
  });

  describe('support tools (GOV-002, IDN-079)', () => {
    it('shows account and security state only — never health data — and audits every action', async () => {
      const support = byRole.get(StaffRole.SUPPORT)!;
      const patient = await createVerifiedAccount(app, prisma);
      const session = await login(app, patient);
      const title = `Private migraine note ${randomUUID()}`;
      await http()
        .post('/health/events')
        .set({ Authorization: `Bearer ${session.accessToken}` })
        .send({ type: HealthEventType.SYMPTOM, title, occurredAt: '2026-01-10T10:00:00.000Z' })
        .expect(201);

      const lookup = await http().get('/staff/support/accounts').query({ email: patient.email }).set(staffBearer(support.token)).expect(200);
      expect(Object.keys(lookup.body).sort()).toEqual(
        ['activeSessions', 'createdAt', 'deleted', 'email', 'emailVerified', 'id', 'lastLoginAt', 'lockedDown', 'lockedDownAt', 'mfaEnabled', 'recoveryHoldActive', 'status'].sort(),
      );
      expect(JSON.stringify(lookup.body)).not.toContain(title);

      await http().post(`/staff/support/accounts/${patient.userId}/suspend`).set(staffBearer(support.token)).send({ reason: 'Fraud report under review' }).expect(200);
      await http().get('/auth/sessions').set({ Authorization: `Bearer ${session.accessToken}` }).expect(401);
      await http().post('/auth/login').send({ email: patient.email, password: patient.password }).expect(401);

      await http().post(`/staff/support/accounts/${patient.userId}/reactivate`).set(staffBearer(support.token)).send({ reason: 'Fraud report cleared' }).expect(200);
      const again = await login(app, patient);

      await http().post(`/staff/support/accounts/${patient.userId}/revoke-sessions`).set(staffBearer(support.token)).send({ reason: 'User reported a lost phone' }).expect(200);
      await http().get('/auth/sessions').set({ Authorization: `Bearer ${again.accessToken}` }).expect(401);

      const locked = await http().post(`/staff/support/accounts/${patient.userId}/lockdown`).set(staffBearer(support.token)).send({ reason: 'Confirmed account compromise' }).expect(200);
      expect(locked.body.lockedDown).toBe(true);

      const audits = await prisma.auditEvent.findMany({ where: { staffActorId: support.staffId, resourceId: patient.userId }, orderBy: { occurredAt: 'asc' } });
      expect(audits.map((audit) => (audit.metadata as { operation: string }).operation)).toEqual([
        'support_account_lookup',
        'support_account_suspended',
        'support_account_reactivated',
        'support_sessions_revoked',
        'account_lockdown',
      ]);
      expect(audits[4].actorId).toBeNull();
      expect(audits[4].metadata).toMatchObject({ initiatedBy: 'staff', staffReason: 'Confirmed account compromise' });
      expect(JSON.stringify(audits)).not.toContain(title);
    });
  });

  describe('consent-policy administration through the staff API (ADR-040)', () => {
    it('imports, activates and retires reviewed text with the staff member recorded', async () => {
      // Fresh admin: the last-admin test disables other admin fixtures.
      const admin = await createStaff(app, prisma, [StaffRole.ADMIN], 'policyadmin');
      const version = `api-${randomUUID().slice(0, 8)}`;

      const imported = await http()
        .post('/staff/consent-policies/import-reviewed')
        .set(staffBearer(admin.token))
        .send({
          purposeKey: 'RESEARCH',
          version,
          title: 'Research',
          summary: 'Use of your information in approved research.',
          policyText: 'Reviewed research policy text for the M1.4 staff API test.',
          approvedBy: 'counsel.reviewer',
          reviewReference: 'LEGAL-M14-001',
          reason: 'Reviewed research policy received from counsel',
        })
        .expect(201);
      expect(imported.body).toMatchObject({ status: 'DRAFT', reviewStatus: 'LEGALLY_REVIEWED' });

      await http().post(`/staff/consent-policies/${imported.body.id}/activate`).set(staffBearer(admin.token)).send({ reason: 'Publishing reviewed research policy' }).expect(200);
      await http().post(`/staff/consent-policies/${imported.body.id}/retire`).set(staffBearer(admin.token)).send({ reason: 'Test cleanup of research policy' }).expect(200);

      const audits = await prisma.auditEvent.findMany({ where: { resourceId: imported.body.id }, orderBy: { occurredAt: 'asc' } });
      expect(audits.map((audit) => (audit.metadata as { decision: string }).decision)).toEqual(['REVIEWED_POLICY_IMPORTED', 'ACTIVATED', 'RETIRED']);
      for (const audit of audits) {
        expect(audit.staffActorId).toBe(admin.staffId);
        expect(audit.metadata).toMatchObject({ channel: 'staff-api', operator: `staff:${admin.staffId}` });
      }
    });
  });

  describe('access review evidence (SEC-042 mechanism)', () => {
    it('is overdue until recorded, requires every staff account, and cannot be edited', async () => {
      const security = byRole.get(StaffRole.SECURITY)!;
      const periodStart = new Date(Date.now() - 90 * 24 * 3_600_000).toISOString();
      const periodEnd = new Date(Date.now() - 1_000).toISOString();

      const snapshot = await http().get('/staff/access-reviews/snapshot').query({ periodStart, periodEnd }).set(staffBearer(security.token)).expect(200);

      const incomplete = snapshot.body.slice(1).map((entry: { staffId: string }) => ({ staffId: entry.staffId, decision: 'KEEP' }));
      await http().post('/staff/access-reviews').set(staffBearer(security.token)).send({ periodStart, periodEnd, findings: incomplete }).expect(400);

      const findings = snapshot.body.map((entry: { staffId: string }) => ({ staffId: entry.staffId, decision: 'KEEP' }));
      const recorded = await http()
        .post('/staff/access-reviews')
        .set(staffBearer(security.token))
        .send({ periodStart, periodEnd, findings, notes: 'Quarterly review (test evidence only).' })
        .expect(201);
      expect(recorded.body.snapshotSha256).toMatch(/^[a-f0-9]{64}$/);

      const status = await http().get('/staff/access-reviews/status').set(staffBearer(security.token)).expect(200);
      expect(status.body).toMatchObject({ overdue: false, lastReview: { id: recorded.body.id } });

      await expectDbError(prisma.staffAccessReview.update({ where: { id: recorded.body.id }, data: { notes: 'edited' } }), /append-only/);
      await expectDbError(prisma.staffAccessReview.delete({ where: { id: recorded.body.id } }), /append-only/);
    });
  });
});
