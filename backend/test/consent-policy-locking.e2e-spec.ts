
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
  vi,
} from 'vitest';

import {
  AccountStatus,
  AuditAction,
} from '../src/generated/prisma/client.js';

import {
  ConsentPolicyStatus,
  ConsentType,
} from '../src/generated/prisma/enums.js';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { ConsentPolicyLifecycleService } from '../src/modules/consent/consent-policy-lifecycle.service.js';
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

describe('Consent Policy PostgreSQL locking (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let consentService: ConsentService;
  let policyLifecycle: ConsentPolicyLifecycleService;
  let auditService: AuditService;

  let actorId: string;

  const createdUserIds: string[] = [];
  const createdPolicyIds: string[] = [];

  async function createUser(): Promise<string> {
    const user = await prisma.user.create({
      data: {
        email: `policy-lock.${randomUUID()}@femme.test`,
        passwordHash: 'e2e-test-hash-not-a-real-password',
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    createdUserIds.push(user.id);
    return user.id;
  }

  async function createPolicy(options?: {
    purposeKey?: string;
    version?: string;
    status?: ConsentPolicyStatus;
  }) {
    const policy = await prisma.consentPolicy.create({
      data: {
        type: ConsentType.AI_PROCESSING,
        purposeKey:
          options?.purposeKey ?? `policy_lock_${randomUUID()}`,
        version: options?.version ?? '1.0',
        title: 'FEMME Policy Lock Test',
        summary: 'Test-only consent policy.',
        policyText: 'This is test-only policy text.',
        status: options?.status ?? ConsentPolicyStatus.DRAFT,
        effectiveAt:
          options?.status === ConsentPolicyStatus.ACTIVE
            ? new Date(Date.now() - 1000)
            : null,
        retiredAt: null,
      },
    });

    createdPolicyIds.push(policy.id);
    return policy;
  }

  function createPolicyLockKey(
    type: string,
    purposeKey: string,
  ): string {
    return JSON.stringify([
      'femme:consent-policy',
      type,
      purposeKey,
    ]);
  }

  async function acquirePolicyLock(
    type: string,
    purposeKey: string,
  ) {
    const acquired = createSignal();
    const release = createSignal();

    const transaction = prisma.$transaction(
      async (tx) => {
        const lockKey = createPolicyLockKey(
          type,
          purposeKey,
        );

        await tx.$queryRaw<{ acquired: number }[]>`
          WITH lock_acquisition AS MATERIALIZED (
            SELECT pg_advisory_xact_lock(
              hashtextextended(${lockKey}, 0)
            )
          )
          SELECT 1::int AS acquired
          FROM lock_acquisition
        `;

        acquired.resolve();

        // Deliberately hold the lock until the test releases it.
        await release.promise;
      },
      {
        maxWait: 5000,
        timeout: 15000,
      },
    );

    void transaction.catch(acquired.reject);

    await acquired.promise;

    return {
      release: release.resolve,
      done: transaction,
    };
  }

  /**
   * Acquires the policy lock, retires the policy in the
   * same transaction, and holds the uncommitted update.
   *
   * Used to verify that grant/check operations wait and then
   * observe the committed retired state.
   */
  async function holdPolicyRetirement(
    policy: {
      id: string;
      type: ConsentType;
      purposeKey: string;
    },
  ) {
    const updated = createSignal();
    const release = createSignal();

    const transaction = prisma.$transaction(
      async (tx) => {
        const lockKey = createPolicyLockKey(
          policy.type,
          policy.purposeKey,
        );

        await tx.$queryRaw<{ acquired: number }[]>`
          WITH lock_acquisition AS MATERIALIZED (
            SELECT pg_advisory_xact_lock(
              hashtextextended(${lockKey}, 0)
            )
          )
          SELECT 1::int AS acquired
          FROM lock_acquisition
        `;

        const now = new Date();

        await tx.consentPolicy.update({
          where: { id: policy.id },
          data: {
            status: ConsentPolicyStatus.RETIRED,
            retiredAt: now,
          },
        });

        await auditService.record(
          {
            subjectId: null,
            actorId,
            action: AuditAction.UPDATE,
            resourceType: 'CONSENT_POLICY',
            resourceId: policy.id,
            metadata: {
              decision: 'RETIRED',
              purposeKey: policy.purposeKey,
            },
          },
          tx,
        );

        updated.resolve();

        // Keep the policy update uncommitted.
        await release.promise;
      },
      {
        maxWait: 5000,
        timeout: 15000,
      },
    );

    void transaction.catch(updated.reject);

    await updated.promise;

    return {
      release: release.resolve,
      done: transaction,
    };
  }

  async function waitForAdvisoryLockWait(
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
          AND wait_event = 'advisory'
          AND query ILIKE '%pg_advisory_xact_lock%'
      `;

      if ((rows[0]?.waiting ?? 0) > 0) {
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    throw new Error(
      'Timed out waiting for PostgreSQL consent-policy advisory-lock contention.',
    );
  }

  beforeAll(async () => {
    app = await createTestApp();

    prisma = app.get(PrismaService);
    consentService = app.get(ConsentService);
    policyLifecycle = app.get(ConsentPolicyLifecycleService);
    auditService = app.get(AuditService);
  });

  beforeEach(async () => {
    actorId = await createUser();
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

    if (createdPolicyIds.length > 0) {
      await prisma.consentPolicy.deleteMany({
        where: {
          id: { in: [...createdPolicyIds] },
        },
      });

      createdPolicyIds.length = 0;
    }

    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('makes policy retirement wait until an existing policy lock is released', async () => {
    const policy = await createPolicy({
      status: ConsentPolicyStatus.ACTIVE,
    });

    const holder = await acquirePolicyLock(
      policy.type,
      policy.purposeKey,
    );

    let retirementSettled = false;

    const retirementPromise = policyLifecycle
      .retirePolicy(policy.id, actorId)
      .then(
        (result) => {
          retirementSettled = true;
          return result;
        },
        (error: unknown) => {
          retirementSettled = true;
          throw error;
        },
      );

    void retirementPromise.catch(() => undefined);

    try {
      await waitForAdvisoryLockWait();

      expect(retirementSettled).toBe(false);

      const current = await prisma.consentPolicy.findUnique({
        where: { id: policy.id },
      });

      expect(current?.status).toBe(ConsentPolicyStatus.ACTIVE);
    } finally {
      holder.release();
    }

    await holder.done;

    const retired = await retirementPromise;

    expect(retired.status).toBe(ConsentPolicyStatus.RETIRED);
    expect(retired.retiredAt).not.toBeNull();
  });

  it('prevents a grant from succeeding after policy retirement commits', async () => {
    const policy = await createPolicy({
      status: ConsentPolicyStatus.ACTIVE,
    });

    const holder = await holdPolicyRetirement(policy);

    let grantSettled = false;

    const grantPromise = consentService
      .grantConsent(actorId, {
        policyId: policy.id,
        accepted: true,
      })
      .then(
        (result) => {
          grantSettled = true;
          return result;
        },
        (error: unknown) => {
          grantSettled = true;
          throw error;
        },
      );

    void grantPromise.catch(() => undefined);

    try {
      await waitForAdvisoryLockWait();

      expect(grantSettled).toBe(false);
    } finally {
      holder.release();
    }

    await holder.done;

    await expect(grantPromise).rejects.toThrow(
      'Active consent policy not found',
    );

    const count = await prisma.healthConsent.count({
      where: {
        userId: actorId,
        policyId: policy.id,
      },
    });

    expect(count).toBe(0);

    const current = await prisma.consentPolicy.findUnique({
      where: { id: policy.id },
    });

    expect(current?.status).toBe(ConsentPolicyStatus.RETIRED);
  });

  it('makes authorization wait for policy retirement and then deny consent', async () => {
    const policy = await createPolicy({
      status: ConsentPolicyStatus.ACTIVE,
    });

    await consentService.grantConsent(actorId, {
      policyId: policy.id,
      accepted: true,
    });

    const holder = await holdPolicyRetirement(policy);

    let checkSettled = false;

    const checkPromise = consentService
      .checkConsent(
        actorId,
        policy.type,
        policy.purposeKey,
      )
      .then(
        (result) => {
          checkSettled = true;
          return result;
        },
        (error: unknown) => {
          checkSettled = true;
          throw error;
        },
      );

    void checkPromise.catch(() => undefined);

    try {
      await waitForAdvisoryLockWait();

      expect(checkSettled).toBe(false);
    } finally {
      holder.release();
    }

    await holder.done;

    const result = await checkPromise;

    expect(result).toEqual({
      authorized: false,
      reason: 'NO_ACTIVE_POLICY',
    });
  });

  it('allows only one active version after simultaneous policy activations', async () => {
    const purposeKey = `competing_${randomUUID()}`;

    const original = await createPolicy({
      purposeKey,
      version: '1.0',
      status: ConsentPolicyStatus.ACTIVE,
    });

    const firstDraft = await createPolicy({
      purposeKey,
      version: '2.0',
      status: ConsentPolicyStatus.DRAFT,
    });

    const secondDraft = await createPolicy({
      purposeKey,
      version: '3.0',
      status: ConsentPolicyStatus.DRAFT,
    });

    const [firstActivation, secondActivation] = await Promise.all([
      policyLifecycle.activatePolicy(
        firstDraft.id,
        actorId,
      ),
      policyLifecycle.activatePolicy(
        secondDraft.id,
        actorId,
      ),
    ]);

    expect(firstActivation.status).toBe(
      ConsentPolicyStatus.ACTIVE,
    );

    expect(secondActivation.status).toBe(
      ConsentPolicyStatus.ACTIVE,
    );

    const policies = await prisma.consentPolicy.findMany({
      where: {
        type: ConsentType.AI_PROCESSING,
        purposeKey,
      },
    });

    const activePolicies = policies.filter(
      (item) => item.status === ConsentPolicyStatus.ACTIVE,
    );

    const retiredPolicies = policies.filter(
      (item) => item.status === ConsentPolicyStatus.RETIRED,
    );

    expect(activePolicies).toHaveLength(1);
    expect(retiredPolicies).toHaveLength(2);

    expect(retiredPolicies.map((item) => item.id)).toContain(
      original.id,
    );

    expect(
      [firstDraft.id, secondDraft.id],
    ).toContain(activePolicies[0].id);
  });

  it('rolls back policy activation when audit recording fails', async () => {
    const policy = await createPolicy({
      status: ConsentPolicyStatus.DRAFT,
    });

    const auditSpy = vi
      .spyOn(auditService, 'record')
      .mockRejectedValueOnce(
        new Error('SIMULATED_POLICY_AUDIT_FAILURE'),
      );

    await expect(
      policyLifecycle.activatePolicy(policy.id, actorId),
    ).rejects.toThrow('SIMULATED_POLICY_AUDIT_FAILURE');

    const current = await prisma.consentPolicy.findUnique({
      where: { id: policy.id },
    });

    expect(current?.status).toBe(ConsentPolicyStatus.DRAFT);
    expect(current?.effectiveAt).toBeNull();

    expect(auditSpy).toHaveBeenCalledOnce();
  });
});
