
import type { INestApplication } from '@nestjs/common';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';

import { AccountStatus } from '../src/generated/prisma/client.js';
import {
  ConsentPolicyStatus,
  ConsentStatus,
  ConsentType,
} from '../src/generated/prisma/enums.js';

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

describe('Consent PostgreSQL deterministic locking (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let consentService: ConsentService;

  const createdUserIds: string[] = [];
  const createdPolicyIds: string[] = [];

  async function createUser(): Promise<string> {
    const user = await prisma.user.create({
      data: {
        email: `consent-lock.${crypto.randomUUID()}@femme.test`,
        passwordHash: 'e2e-test-hash-not-a-real-password',
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    createdUserIds.push(user.id);
    return user.id;
  }

  async function createPolicy() {
    const policy = await prisma.consentPolicy.create({
      data: {
        type: ConsentType.AI_PROCESSING,
        purposeKey: `consent_lock_${crypto.randomUUID()}`,
        version: '1.0',
        title: 'FEMME Consent Lock Test',
        summary: 'Test-only consent policy.',
        policyText: 'This is test-only policy text.',
        status: ConsentPolicyStatus.ACTIVE,
        effectiveAt: new Date(Date.now() - 1000),
        retiredAt: null,
      },
    });

    createdPolicyIds.push(policy.id);
    return policy;
  }

  function createLockKey(
    userId: string,
    type: string,
    purposeKey: string,
  ): string {
    return JSON.stringify([
      'femme:consent',
      userId,
      type,
      purposeKey,
    ]);
  }

  /**
   * Acquires the exact advisory lock used by ConsentService
   * and deliberately holds it until release() is called.
   */
  async function holdConsentLock(lockKey: string) {
    const acquired = createSignal();
    const release = createSignal();

    const transaction = prisma.$transaction(
      async (tx) => {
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

        // Keep the transaction and advisory lock alive.
        await release.promise;
      },
      {
        maxWait: 5000,
        timeout: 15000,
      },
    );

    // Propagate transaction failure to the acquisition signal.
    void transaction.catch((error: unknown) => {
      acquired.reject(error);
    });

    await acquired.promise;

    return {
      release: release.resolve,
      done: transaction,
    };
  }

  /**
   * Waits until PostgreSQL itself reports a session blocked
   * on an advisory lock.
   *
   * This proves actual database lock contention rather than
   * merely assuming that Promise.all caused an overlap.
   */
  async function waitForAdvisoryLockWait(
    timeoutMs = 4000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      const rows = await prisma.$queryRaw<
        Array<{ waiting: number }>
      >`
        SELECT COUNT(*)::int AS waiting
        FROM pg_stat_activity
        WHERE datname = current_database()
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
      'Timed out waiting for PostgreSQL advisory-lock contention.',
    );
  }

  /**
   * Starts an operation while the same consent lock is held
   * by another transaction, verifies that it blocks, then
   * releases the lock and returns the operation result.
   */
  async function expectOperationToWait<T>(
    userId: string,
    type: string,
    purposeKey: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    const lockKey = createLockKey(
      userId,
      type,
      purposeKey,
    );

    const holder = await holdConsentLock(lockKey);

    let operationSettled = false;

    const operationPromise = operation().then(
      (result) => {
        operationSettled = true;
        return result;
      },
      (error: unknown) => {
        operationSettled = true;
        throw error;
      },
    );

    // Attach a rejection handler while the lock is held.
    void operationPromise.catch(() => undefined);

    try {
      // Wait for PostgreSQL to confirm that the operation
      // really is blocked on the advisory lock.
      await waitForAdvisoryLockWait();

      expect(operationSettled).toBe(false);
    } finally {
      // Always release the lock, even if an assertion fails.
      holder.release();
      await holder.done;
    }

    return operationPromise;
  }

  beforeAll(async () => {
    app = await createTestApp();

    prisma = app.get(PrismaService);
    consentService = app.get(ConsentService);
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
  });

  afterAll(async () => {
    await app?.close();
  });

  it('blocks a consent grant until the existing advisory lock is released', async () => {
    const userId = await createUser();
    const policy = await createPolicy();

    const result = await expectOperationToWait(
      userId,
      policy.type,
      policy.purposeKey,
      () =>
        consentService.grantConsent(userId, {
          policyId: policy.id,
          accepted: true,
        }),
    );

    expect(result.status).toBe(ConsentStatus.GRANTED);
    expect(result.policyId).toBe(policy.id);

    const count = await prisma.healthConsent.count({
      where: {
        userId,
        policyId: policy.id,
      },
    });

    expect(count).toBe(1);
  });

  it('blocks a consent authorization check until the advisory lock is released', async () => {
    const userId = await createUser();
    const policy = await createPolicy();

    await consentService.grantConsent(userId, {
      policyId: policy.id,
      accepted: true,
    });

    const result = await expectOperationToWait(
      userId,
      policy.type,
      policy.purposeKey,
      () =>
        consentService.checkConsent(
          userId,
          policy.type,
          policy.purposeKey,
        ),
    );

    expect(result.authorized).toBe(true);

    if (result.authorized) {
      expect(result.reason).toBe('CONSENT_ACTIVE');
    }
  });

  it('blocks consent withdrawal until the advisory lock is released', async () => {
    const userId = await createUser();
    const policy = await createPolicy();

    const grant = await consentService.grantConsent(userId, {
      policyId: policy.id,
      accepted: true,
    });

    const withdrawal = await expectOperationToWait(
      userId,
      policy.type,
      policy.purposeKey,
      () =>
        consentService.withdrawConsent(
          userId,
          grant.id,
        ),
    );

    expect(withdrawal.status).toBe(ConsentStatus.WITHDRAWN);

    const finalCheck = await consentService.checkConsent(
      userId,
      policy.type,
      policy.purposeKey,
    );

    expect(finalCheck.authorized).toBe(false);

    if (!finalCheck.authorized) {
      expect(finalCheck.reason).toBe('CONSENT_NOT_GRANTED');
    }
  });
});
