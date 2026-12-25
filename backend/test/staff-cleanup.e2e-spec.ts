import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AuditAction, StaffAccountStatus, StaffRole } from '../src/generated/prisma/client.js';
import { createVerifiedAccount } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { expectDbError } from './helpers/db-error.js';
import { registeredTestStaff, removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff } from './helpers/staff-flow.js';

/**
 * TD-58: staff accounts created by e2e suites are removed in teardown. Only
 * test-owned accounts (registered by createStaff, or invited by one) and the
 * evidence referencing them are removed; the append-only guards stay in force
 * for everyone else; and teardown runs even when a test fails.
 */
describe('Staff test cleanup (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 60_000);

  afterAll(async () => {
    try {
      if (prisma) {
        await removeTestStaff(prisma);
        await prisma.user.deleteMany({ where: { id: { in: users } } });
      }
    } finally {
      await app?.close();
    }
  });

  /** A staff account that is not registered for cleanup (a stand-in for a shared fixture). */
  async function unregisteredStaff(label: string) {
    return prisma.staffAccount.create({
      data: { email: `${label}.${Date.now()}.${Math.random().toString(16).slice(2)}@staff.femme.test`, displayName: `E2E ${label}`, passwordHash: 'not-used', status: StaffAccountStatus.ACTIVE },
    });
  }

  const review = (reviewerId: string) =>
    prisma.staffAccessReview.create({
      data: { reviewerId, periodStart: new Date(Date.now() - 86_400_000), periodEnd: new Date(Date.now() - 1_000), snapshot: [], snapshotSha256: 'a'.repeat(64), findings: [] },
    });

  it('removes only test-owned accounts, the accounts they invited and the evidence that references them', async () => {
    const subject = await createVerifiedAccount(app, prisma);
    users.push(subject.userId);

    // Test-owned: created by createStaff (registered), signed in (audit events), with a role.
    const owned = await createStaff(app, prisma, [StaffRole.SECURITY], 'cleanupowned');
    expect(registeredTestStaff()).toContain(owned.staffId);
    const invitee = await prisma.staffAccount.create({
      data: { email: `invitee.${owned.staffId}@staff.femme.test`, displayName: 'E2E invitee', status: StaffAccountStatus.INVITED, invitedById: owned.staffId },
    });
    await review(owned.staffId);
    await prisma.staffAccessGrant.create({
      data: {
        kind: 'ORDINARY', status: 'PENDING_APPROVAL', requestedById: owned.staffId, subjectUserId: subject.userId, scopes: ['CONDITIONS'],
        justification: 'E2E cleanup check: grant requested by a test-owned account', durationMinutes: 30,
      },
    });
    expect(await prisma.auditEvent.count({ where: { staffActorId: owned.staffId } })).toBeGreaterThan(0);

    // Not registered: must survive untouched, with its own evidence.
    const fixture = await unregisteredStaff('cleanupfixture');
    await prisma.staffRoleAssignment.create({ data: { staffId: fixture.id, role: StaffRole.SUPPORT, reason: 'E2E unregistered fixture role' } });
    const fixtureEvent = await prisma.auditEvent.create({ data: { staffActorId: fixture.id, action: AuditAction.ACCESS_GRANTED, resourceType: 'E2E_FIXTURE', resourceId: fixture.id } });
    const fixtureReview = await review(fixture.id);
    const unrelatedEvents = await prisma.auditEvent.count({ where: { staffActorId: null } });

    const removed = await removeTestStaff(prisma, [owned.staffId]);
    expect(removed.sort()).toEqual([owned.staffId, invitee.id].sort());
    expect(registeredTestStaff()).not.toContain(owned.staffId);

    for (const id of [owned.staffId, invitee.id]) {
      expect(await prisma.staffAccount.findUnique({ where: { id } })).toBeNull();
      expect(await prisma.auditEvent.count({ where: { staffActorId: id } })).toBe(0);
      expect(await prisma.staffRoleAssignment.count({ where: { OR: [{ staffId: id }, { grantedById: id }, { revokedById: id }] } })).toBe(0);
      expect(await prisma.staffAccessReview.count({ where: { reviewerId: id } })).toBe(0);
      expect(await prisma.staffAccessGrant.count({ where: { OR: [{ requestedById: id }, { approvedById: id }] } })).toBe(0);
      expect(await prisma.staffSession.count({ where: { staffId: id } })).toBe(0);
    }

    expect(await prisma.staffAccount.findUnique({ where: { id: fixture.id } })).not.toBeNull();
    expect(await prisma.staffRoleAssignment.count({ where: { staffId: fixture.id } })).toBe(1);
    expect(await prisma.auditEvent.findUnique({ where: { id: fixtureEvent.id } })).not.toBeNull();
    expect(await prisma.staffAccessReview.findUnique({ where: { id: fixtureReview.id } })).not.toBeNull();
    expect(await prisma.auditEvent.count({ where: { staffActorId: null } })).toBeGreaterThanOrEqual(unrelatedEvents);

    // The append-only guards are still in force outside the cleanup transaction.
    const guards = await prisma.$queryRaw<{ tgname: string; tgenabled: string }[]>`
      SELECT tgname, tgenabled::text FROM pg_trigger WHERE tgname IN ('StaffAccessReview_guard', 'AuditEvent_guard') ORDER BY tgname`;
    expect(guards).toEqual([
      { tgname: 'AuditEvent_guard', tgenabled: 'O' },
      { tgname: 'StaffAccessReview_guard', tgenabled: 'O' },
    ]);
    await expectDbError(prisma.auditEvent.delete({ where: { id: fixtureEvent.id } }), /Audit events are append-only/);
    await expectDbError(prisma.staffAccessReview.delete({ where: { id: fixtureReview.id } }), /Staff access reviews are append-only evidence/);
    const [{ purge }] = await prisma.$queryRaw<{ purge: string | null }[]>`SELECT current_setting('femme.audit_retention_purge', true) AS purge`;
    expect(purge === null || purge === '' || purge === 'off').toBe(true);

    // The fixture is this test's own data: remove it explicitly.
    expect(await removeTestStaff(prisma, [fixture.id])).toEqual([fixture.id]);
    expect(await prisma.staffAccount.findUnique({ where: { id: fixture.id } })).toBeNull();
  });

  it('removes nothing for unknown ids or an empty list', async () => {
    const before = await prisma.staffAccount.count();
    expect(await removeTestStaff(prisma, [])).toEqual([]);
    expect(await removeTestStaff(prisma, ['no-such-staff-account'])).toEqual([]);
    expect(await prisma.staffAccount.count()).toBe(before);
  });

  it('runs teardown when a test fails: a failing suite leaves no staff account behind', () => {
    const dir = mkdtempSync(join(tmpdir(), 'femme-staff-cleanup-'));
    const out = join(dir, 'staff-id');
    try {
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('VITEST')));
      const result = spawnSync(
        process.execPath,
        ['--env-file=.env.e2e', './node_modules/vitest/vitest.mjs', 'run', '--config', 'test/fixtures/vitest.staff-cleanup-fixture.config.ts'],
        { cwd: join(import.meta.dirname, '..'), env: { ...env, FEMME_STAFF_CLEANUP_FIXTURE_OUT: out }, encoding: 'utf8', timeout: 150_000 },
      );
      const output = `${result.stdout}${result.stderr}`;
      expect(result.status, output).not.toBe(0);
      expect(output).toMatch(/Deliberate failure: teardown must still remove the staff account/);
      expect(output).toMatch(/1 failed/);

      const staffId = readFileSync(out, 'utf8');
      expect(staffId).toMatch(/^c[a-z0-9]{20,}$/);
      return Promise.all([
        prisma.staffAccount.findUnique({ where: { id: staffId } }),
        prisma.auditEvent.count({ where: { staffActorId: staffId } }),
        prisma.staffRoleAssignment.count({ where: { staffId } }),
      ]).then(([account, events, roles]) => {
        expect(account).toBeNull();
        expect(events).toBe(0);
        expect(roles).toBe(0);
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 180_000);
});
