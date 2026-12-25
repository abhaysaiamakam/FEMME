
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import {
  AccountStatus,
  AuditAction,
  SharePermissionStatus,
  ConsentType,
} from '../src/generated/prisma/client.js';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { PermissionLifecycleService } from '../src/modules/access-control/permission-lifecycle.service.js';
import { createTestApp } from './helpers/create-test-app.js';

function createSignal() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;

  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

describe('Permission PostgreSQL deterministic locking (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessControl: AccessControlService;
  let permissionLifecycle: PermissionLifecycleService;
  let auditService: AuditService;

  let ownerId: string;
  let recipientId: string;

  const createdUserIds: string[] = [];

  async function createUser(label: string): Promise<string> {
    const user = await prisma.user.create({
      data: {
        email: `${label}.${randomUUID()}@femme.test`,
        passwordHash: 'e2e-test-hash-not-a-real-password',
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    createdUserIds.push(user.id);
    return user.id;
  }

  async function createActivePermission() {
    return prisma.sharePermission.create({
      data: {
        ownerId,
        recipientId,
        scopes: ['LAB_RESULTS'],
        purposeKey: 'CLINICAL_CARE',
        purposeDescription: 'Deterministic permission lock test',
        status: SharePermissionStatus.ACTIVE,
        grantedAt: new Date(),
        acceptedAt: new Date(),
        expiresAt: null,
      },
    });
  }

  function authorizationRequest(resourceId: string) {
    return {
      actorId: recipientId,
      ownerId,
      resourceType: 'LAB_RESULT',
      resourceId,
      action: 'READ' as const,
      requiredScope: 'LAB_RESULTS' as const,
      purpose: 'CLINICAL_CARE' as const,
    };
  }

  /**
   * Wait until PostgreSQL reports a session actually blocked
   * on a SharePermission row-lock query.
   */
  async function waitForPermissionLockWait(
    timeoutMs = 5000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      const rows = await prisma.$queryRaw<
        Array<{ waiting: number }>
      >`
        SELECT COUNT(*)::int AS waiting
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND pid <> pg_backend_pid()
          AND wait_event_type = 'Lock'
          AND cardinality(pg_blocking_pids(pid)) > 0
          AND query ILIKE '%SharePermission%'
          AND query ILIKE '%FOR UPDATE%'
      `;

      if ((rows[0]?.waiting ?? 0) > 0) {
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    throw new Error(
      'Timed out waiting for PostgreSQL SharePermission row-lock contention.',
    );
  }

  beforeAll(async () => {
    app = await createTestApp();

    prisma = app.get(PrismaService);
    accessControl = app.get(AccessControlService);
    permissionLifecycle = app.get(PermissionLifecycleService);
    auditService = app.get(AuditService);
  });

  beforeEach(async () => {
    ownerId = await createUser('permission-owner');
    recipientId = await createUser('permission-recipient');
  });

  afterEach(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: {
          id: { in: [...createdUserIds] },
        },
      });

      createdUserIds.length = 0;
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  it('makes revocation wait when authorization acquired the permission lock first', async () => {
    const permission = await createActivePermission();

    const lockAcquired = createSignal();
    const releaseAuthorization = createSignal();

    // Authorization acquires the real SharePermission row lock.
    // Keep its transaction open after authorization succeeds.
    const authorizationTransaction = prisma.$transaction(
      async (tx) => {
        const decision = await accessControl.authorize(
          tx,
          authorizationRequest(`lab-${randomUUID()}`),
        );

        lockAcquired.resolve();

        await releaseAuthorization.promise;

        return decision;
      },
      {
        maxWait: 5000,
        timeout: 15000,
      },
    );

    void authorizationTransaction.catch(lockAcquired.reject);

    await lockAcquired.promise;

    let revocationSettled = false;

    const revocationPromise = permissionLifecycle
      .revokePermission(ownerId, permission.id)
      .then(
        (result) => {
          revocationSettled = true;
          return result;
        },
        (error: unknown) => {
          revocationSettled = true;
          throw error;
        },
      );

    try {
      // Verify that the revocation operation genuinely blocks
      // behind the authorization transaction.
      await waitForPermissionLockWait();

      expect(revocationSettled).toBe(false);

      const current = await prisma.sharePermission.findUnique({
        where: { id: permission.id },
      });

      // Revocation has not committed yet.
      expect(current?.status).toBe(SharePermissionStatus.ACTIVE);
    } finally {
      // Always release the authorization transaction.
      releaseAuthorization.resolve();
    }

    const authorization = await authorizationTransaction;
    const revokedPermission = await revocationPromise;

    expect(authorization.authorized).toBe(true);
    expect(revokedPermission.status).toBe(
      SharePermissionStatus.REVOKED,
    );
    expect(revokedPermission.revokedAt).not.toBeNull();
  });

  it('makes authorization wait for an uncommitted revocation and then deny access', async () => {
    const permission = await createActivePermission();

    const revocationApplied = createSignal();
    const releaseRevocation = createSignal();

    // Simulate the transactional revocation update while
    // deliberately holding the same row lock used by the
    // production PermissionLifecycleService.
    const revocationTransaction = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "SharePermission"
          WHERE "id" = ${permission.id}
          FOR UPDATE
        `;

        const updated = await tx.sharePermission.update({
          where: { id: permission.id },
          data: {
            status: SharePermissionStatus.REVOKED,
            revokedAt: new Date(),
          },
        });

        await auditService.record(
          {
            subjectId: ownerId,
            actorId: ownerId,
            action: AuditAction.REVOKE_ACCESS,
            resourceType: 'SHARE_PERMISSION',
            resourceId: permission.id,
            metadata: {
              decision: 'REVOKED',
              previousStatus: SharePermissionStatus.ACTIVE,
            },
          },
          tx,
        );

        revocationApplied.resolve();

        // Keep the revocation uncommitted while authorization
        // attempts to acquire the same row lock.
        await releaseRevocation.promise;

        return updated;
      },
      {
        maxWait: 5000,
        timeout: 15000,
      },
    );

    void revocationTransaction.catch(revocationApplied.reject);

    await revocationApplied.promise;

    let authorizationSettled = false;

    const authorizationTransaction = prisma.$transaction(
      async (tx) =>
        accessControl.authorize(
          tx,
          authorizationRequest(`lab-${randomUUID()}`),
        ),
      {
        maxWait: 5000,
        timeout: 15000,
      },
    ).then(
      (result) => {
        authorizationSettled = true;
        return result;
      },
      (error: unknown) => {
        authorizationSettled = true;
        throw error;
      },
    );

    try {
      // Authorization first reads the previously committed
      // permission state, then blocks on SELECT FOR UPDATE.
      await waitForPermissionLockWait();

      expect(authorizationSettled).toBe(false);
    } finally {
      // The revocation transaction now commits.
      releaseRevocation.resolve();
    }

    await revocationTransaction;

    // The authorization transaction must reread the updated row.
    const decision = await authorizationTransaction;

    expect(decision).toEqual({
      authorized: false,
      reason: 'PERMISSION_REVOKED',
    });

    const current = await prisma.sharePermission.findUnique({
      where: { id: permission.id },
    });

    expect(current?.status).toBe(SharePermissionStatus.REVOKED);
  });

  it('makes repeated revocation idempotent without duplicate audit events', async () => {
    const permission = await createActivePermission();

    const first = await permissionLifecycle.revokePermission(
      ownerId,
      permission.id,
    );

    const second = await permissionLifecycle.revokePermission(
      ownerId,
      permission.id,
    );

    expect(first.status).toBe(SharePermissionStatus.REVOKED);
    expect(second.status).toBe(SharePermissionStatus.REVOKED);

    expect(second.revokedAt).toEqual(first.revokedAt);

    const auditCount = await prisma.auditEvent.count({
      where: {
        actorId: ownerId,
        action: AuditAction.REVOKE_ACCESS,
        resourceType: 'SHARE_PERMISSION',
        resourceId: permission.id,
      },
    });

    expect(auditCount).toBe(1);
  });

  it('prevents a different user from revoking another owner permission', async () => {
    const permission = await createActivePermission();

    const unauthorizedOwnerId = await createUser(
      'unauthorized-owner',
    );

    await expect(
      permissionLifecycle.revokePermission(
        unauthorizedOwnerId,
        permission.id,
      ),
    ).rejects.toThrow('Sharing permission not found');

    const current = await prisma.sharePermission.findUnique({
      where: { id: permission.id },
    });

    expect(current?.status).toBe(SharePermissionStatus.ACTIVE);

    const auditCount = await prisma.auditEvent.count({
      where: {
        action: AuditAction.REVOKE_ACCESS,
        resourceType: 'SHARE_PERMISSION',
        resourceId: permission.id,
      },
    });

    expect(auditCount).toBe(0);
  });
});
