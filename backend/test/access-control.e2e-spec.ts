
import { randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import type { INestApplication } from '@nestjs/common';

import {
  AccountStatus,
  AuditAction,
  SharePermissionStatus,
} from '../src/generated/prisma/client.js';

import { createTestApp } from './helpers/create-test-app.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';

describe('Access Control PostgreSQL E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessControl: AccessControlService;

  let ownerId: string;
  let recipientId: string;

  const createdUserIds: string[] = [];

  const createResourceId = () => `lab-${randomUUID()}`;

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

  async function createPermission(
    overrides: {
      status?: SharePermissionStatus;
      scopes?: string[];
      purposeKey?: string;
      expiresAt?: Date | null;
      revokedAt?: Date | null;
    } = {},
  ) {
    return prisma.sharePermission.create({
      data: {
        ownerId,
        recipientId,
        scopes: overrides.scopes ?? ['LAB_RESULTS'],
        purposeKey: overrides.purposeKey ?? 'CLINICAL_CARE',
        purposeDescription: 'E2E test authorization',
        status: overrides.status ?? SharePermissionStatus.ACTIVE,
        grantedAt: new Date(),
        acceptedAt: new Date(),
        expiresAt: overrides.expiresAt ?? null,
        revokedAt: overrides.revokedAt ?? null,
      },
    });
  }

  async function authorize(
    actorId: string,
    resourceId = createResourceId(),
    purpose: 'CLINICAL_CARE' | 'DOCUMENT_REVIEW' = 'CLINICAL_CARE',
  ) {
    return prisma.$transaction(async (tx) =>
      accessControl.authorize(tx, {
        actorId,
        ownerId,
        resourceType: 'LAB_RESULT',
        resourceId,
        action: 'READ',
        requiredScope: 'LAB_RESULTS',
        purpose,
      }),
    );
  }

  async function findAudit(resourceId: string) {
    return prisma.auditEvent.findMany({
      where: { resourceId },
      orderBy: { occurredAt: 'desc' },
    });
  }

  beforeAll(async () => {
    app = await createTestApp();

    prisma = app.get(PrismaService);
    accessControl = app.get(AccessControlService);
  });

  beforeEach(async () => {
    ownerId = await createUser('owner');
    recipientId = await createUser('recipient');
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

  it('allows the owner to access their own health resource', async () => {
    const resourceId = createResourceId();

    const result = await authorize(ownerId, resourceId);

    expect(result).toEqual({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    const auditEvents = await findAudit(resourceId);

    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0].action).toBe(AuditAction.ACCESS_GRANTED);
    expect(auditEvents[0].actorId).toBe(ownerId);
  });

  it('allows a recipient with an active, accepted permission and matching scope', async () => {
    await createPermission();

    const resourceId = createResourceId();

    const result = await authorize(recipientId, resourceId);

    expect(result).toEqual({
      authorized: true,
      reason: 'SHARED_PERMISSION',
      permissionId: expect.any(String),
    });

    const auditEvents = await findAudit(resourceId);

    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0].action).toBe(AuditAction.ACCESS_GRANTED);
    expect(auditEvents[0].actorId).toBe(recipientId);
  });

  it('denies a recipient whose permission does not include the requested scope', async () => {
    await createPermission({
      scopes: ['PROFILE'],
    });

    const resourceId = createResourceId();

    const result = await authorize(recipientId, resourceId);

    expect(result).toEqual({
      authorized: false,
      reason: 'SCOPE_NOT_GRANTED',
    });

    const auditEvents = await findAudit(resourceId);

    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0].action).toBe(AuditAction.ACCESS_DENIED);
  });

  it('denies a revoked permission', async () => {
    await createPermission({
      status: SharePermissionStatus.REVOKED,
      revokedAt: new Date(),
    });

    const resourceId = createResourceId();

    const result = await authorize(recipientId, resourceId);

    expect(result).toEqual({
      authorized: false,
      reason: 'PERMISSION_REVOKED',
    });

    const auditEvents = await findAudit(resourceId);

    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0].action).toBe(AuditAction.ACCESS_DENIED);
  });

  it('denies a permission that has expired', async () => {
    await createPermission({
      expiresAt: new Date(Date.now() - 60_000),
    });

    const resourceId = createResourceId();

    const result = await authorize(recipientId, resourceId);

    expect(result).toEqual({
      authorized: false,
      reason: 'PERMISSION_EXPIRED',
    });

    const auditEvents = await findAudit(resourceId);

    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0].action).toBe(AuditAction.ACCESS_DENIED);
  });

  it('denies a permission created for a different purpose', async () => {
    await createPermission({
      purposeKey: 'DOCUMENT_REVIEW',
    });

    const resourceId = createResourceId();

    const result = await authorize(
      recipientId,
      resourceId,
      'CLINICAL_CARE',
    );

    expect(result).toEqual({
      authorized: false,
      reason: 'PURPOSE_MISMATCH',
    });

    const auditEvents = await findAudit(resourceId);

    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0].action).toBe(AuditAction.ACCESS_DENIED);
  });

  it('denies a recipient when no sharing permission exists', async () => {
    const resourceId = createResourceId();

    const result = await authorize(recipientId, resourceId);

    expect(result).toEqual({
      authorized: false,
      reason: 'PERMISSION_NOT_FOUND',
    });

    const auditEvents = await findAudit(resourceId);

    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0].action).toBe(AuditAction.ACCESS_DENIED);
  });

  it('preserves denial audit events when the protected transaction rolls back', async () => {
    const resourceId = createResourceId();

    await expect(
      prisma.$transaction(async (tx) => {
        const result = await accessControl.authorize(tx, {
          actorId: recipientId,
          ownerId,
          resourceType: 'LAB_RESULT',
          resourceId,
          action: 'READ',
          requiredScope: 'LAB_RESULTS',
          purpose: 'CLINICAL_CARE',
        });

        expect(result).toEqual({
          authorized: false,
          reason: 'PERMISSION_NOT_FOUND',
        });

        throw new Error('SIMULATED_PROTECTED_OPERATION_ROLLBACK');
      }),
    ).rejects.toThrow('SIMULATED_PROTECTED_OPERATION_ROLLBACK');

    const auditEvents = await findAudit(resourceId);

    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0].action).toBe(AuditAction.ACCESS_DENIED);
    expect(auditEvents[0].actorId).toBe(recipientId);

    expect(auditEvents[0].metadata).toMatchObject({
      decision: 'DENIED',
      reason: 'PERMISSION_NOT_FOUND',
      purpose: 'CLINICAL_CARE',
      scope: 'LAB_RESULTS',
    });
  });
});
