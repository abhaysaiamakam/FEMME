
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import {
  ConsentPolicyStatus,
  ConsentType,
} from '../src/generated/prisma/enums.js';

import { createTestApp } from './helpers/create-test-app.js';
import {
  extractVerificationToken,
  waitForVerificationEmail,
} from './helpers/mailpit.js';
import {
  createTestAccount,
  type TestAccount,
} from './helpers/test-account.js';

interface AuthenticatedAccount {
  account: TestAccount;
  userId: string;
  accessToken: string;
}

describe('Consent Engine (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let owner: AuthenticatedAccount;
  let otherUser: AuthenticatedAccount;

  const accounts: TestAccount[] = [];
  const policyIds: string[] = [];

  async function createAuthenticatedAccount(): Promise<AuthenticatedAccount> {
    const account = createTestAccount();
    accounts.push(account);

    const registrationStartedAt = new Date();

    await request(app.getHttpServer())
      .post('/auth/register')
      .send(account)
      .expect(201);

    const email = await waitForVerificationEmail(
      account.email,
      registrationStartedAt,
    );

    const token = extractVerificationToken(email);

    await request(app.getHttpServer())
      .post('/auth/verify-email')
      .send({ token })
      .expect(201);

    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send(account)
      .expect(200);

    const user = await prisma.user.findUnique({
      where: { email: account.email },
      select: { id: true },
    });

    if (!user) {
      throw new Error('Verified test user was not found.');
    }

    return {
      account,
      userId: user.id,
      accessToken: login.body.accessToken,
    };
  }

  async function createPolicy(options?: {
    purposeKey?: string;
    version?: string;
    status?: ConsentPolicyStatus;
    effectiveAt?: Date;
    retiredAt?: Date | null;
  }) {
    const policy = await prisma.consentPolicy.create({
      data: {
        type: ConsentType.AI_PROCESSING,
        purposeKey:
          options?.purposeKey ?? `e2e_${randomUUID()}`,
        version: options?.version ?? '1.0',
        title: 'FEMME E2E Consent Policy',
        summary: 'Test policy for consent acceptance.',
        policyText:
          'This is test-only policy text. It is not a production consent policy.',
        status: options?.status ?? ConsentPolicyStatus.ACTIVE,
        effectiveAt:
          options?.effectiveAt ?? new Date(Date.now() - 1000),
        retiredAt: options?.retiredAt ?? null,
      },
    });

    policyIds.push(policy.id);
    return policy;
  }

  function authorized(token: string) {
    return { Authorization: `Bearer ${token}` };
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);

    owner = await createAuthenticatedAccount();
    otherUser = await createAuthenticatedAccount();
  });

  afterAll(async () => {
    try {
      for (const account of accounts) {
        await prisma.user.deleteMany({
          where: { email: account.email },
        });
      }

      await prisma.consentPolicy.deleteMany({
        where: { id: { in: policyIds } },
      });
    } finally {
      await app.close();
    }
  });

  it('rejects unauthenticated policy access', async () => {
    await request(app.getHttpServer())
      .get('/consent/policies')
      .expect(401);
  });

  it('lists active policies but does not expose draft policies', async () => {
    const activePolicy = await createPolicy();

    const draftPolicy = await createPolicy({
      status: ConsentPolicyStatus.DRAFT,
    });

    const response = await request(app.getHttpServer())
      .get('/consent/policies')
      .set(authorized(owner.accessToken))
      .expect(200);

    const returnedIds = response.body.map(
      (policy: { id: string }) => policy.id,
    );

    expect(returnedIds).toContain(activePolicy.id);
    expect(returnedIds).not.toContain(draftPolicy.id);
  });

  it('requires explicit acceptance before granting consent', async () => {
    const policy = await createPolicy();

    await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({ policyId: policy.id })
      .expect(400);

    await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({
        policyId: policy.id,
        accepted: false,
      })
      .expect(400);
  });

  it('rejects consent grants against draft policies', async () => {
    const policy = await createPolicy({
      status: ConsentPolicyStatus.DRAFT,
    });

    await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({
        policyId: policy.id,
        accepted: true,
      })
      .expect(404);
  });

  it('grants consent and authorizes only the correct purpose', async () => {
    const policy = await createPolicy();

    const grant = await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({
        policyId: policy.id,
        accepted: true,
      })
      .expect(201);

    expect(grant.body.status).toBe('GRANTED');
    expect(grant.body.userId).toBe(owner.userId);
    expect(grant.body.policyId).toBe(policy.id);

    const allowed = await request(app.getHttpServer())
      .get('/consent/check')
      .query({
        type: ConsentType.AI_PROCESSING,
        purposeKey: policy.purposeKey,
      })
      .set(authorized(owner.accessToken))
      .expect(200);

    expect(allowed.body.authorized).toBe(true);
    expect(allowed.body.reason).toBe('CONSENT_ACTIVE');

    const denied = await request(app.getHttpServer())
      .get('/consent/check')
      .query({
        type: ConsentType.AI_PROCESSING,
        purposeKey: 'different_unapproved_purpose',
      })
      .set(authorized(owner.accessToken))
      .expect(200);

    expect(denied.body.authorized).toBe(false);
  });

  it('does not create duplicate grants for the same active policy', async () => {
    const policy = await createPolicy();

    const first = await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({
        policyId: policy.id,
        accepted: true,
      })
      .expect(201);

    const second = await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({
        policyId: policy.id,
        accepted: true,
      })
      .expect(201);

    expect(second.body.id).toBe(first.body.id);

    const count = await prisma.healthConsent.count({
      where: {
        userId: owner.userId,
        policyId: policy.id,
      },
    });

    expect(count).toBe(1);
  });

  it('serializes simultaneous consent grants without creating duplicates', async () => {
    const policy = await createPolicy();

    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post('/consent/grant')
        .set(authorized(owner.accessToken))
        .send({
          policyId: policy.id,
          accepted: true,
        }),

      request(app.getHttpServer())
        .post('/consent/grant')
        .set(authorized(owner.accessToken))
        .send({
          policyId: policy.id,
          accepted: true,
        }),
    ]);

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    expect(first.body.id).toBe(second.body.id);

    const count = await prisma.healthConsent.count({
      where: {
        userId: owner.userId,
        policyId: policy.id,
      },
    });

    expect(count).toBe(1);
  });

  it('withdraws consent while preserving the original grant history', async () => {
    const policy = await createPolicy();

    const grant = await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({
        policyId: policy.id,
        accepted: true,
      })
      .expect(201);

    const withdrawal = await request(app.getHttpServer())
      .post(`/consent/${grant.body.id}/withdraw`)
      .set(authorized(owner.accessToken))
      .expect(201);

    expect(withdrawal.body.status).toBe('WITHDRAWN');

    const history = await request(app.getHttpServer())
      .get('/consent/me')
      .set(authorized(owner.accessToken))
      .expect(200);

    const decisions = history.body.filter(
      (decision: { purposeKey: string }) =>
        decision.purposeKey === policy.purposeKey,
    );

    expect(decisions).toHaveLength(2);

    expect(
      decisions.map((decision: { status: string }) => decision.status),
    ).toContain('GRANTED');

    expect(
      decisions.map((decision: { status: string }) => decision.status),
    ).toContain('WITHDRAWN');

    const check = await request(app.getHttpServer())
      .get('/consent/check')
      .query({
        type: ConsentType.AI_PROCESSING,
        purposeKey: policy.purposeKey,
      })
      .set(authorized(owner.accessToken))
      .expect(200);

    expect(check.body.authorized).toBe(false);
  });

  it('serializes simultaneous withdrawals so only one succeeds', async () => {
    const policy = await createPolicy();

    const grant = await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({
        policyId: policy.id,
        accepted: true,
      })
      .expect(201);

    const withdrawalUrl = `/consent/${grant.body.id}/withdraw`;

    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post(withdrawalUrl)
        .set(authorized(owner.accessToken)),

      request(app.getHttpServer())
        .post(withdrawalUrl)
        .set(authorized(owner.accessToken)),
    ]);

    expect([first.status, second.status].sort()).toEqual([
      201,
      409,
    ]);

    const history = await prisma.healthConsent.findMany({
      where: {
        userId: owner.userId,
        purposeKey: policy.purposeKey,
      },
    });

    expect(
      history.filter((item) => item.status === 'GRANTED'),
    ).toHaveLength(1);

    expect(
      history.filter((item) => item.status === 'WITHDRAWN'),
    ).toHaveLength(1);
  });

  it('orders concurrent authorization checks against consent withdrawal', async () => {
    const policy = await createPolicy();

    const grant = await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({
        policyId: policy.id,
        accepted: true,
      })
      .expect(201);

    const [checkDuringWithdrawal, withdrawal] = await Promise.all([
      request(app.getHttpServer())
        .get('/consent/check')
        .query({
          type: ConsentType.AI_PROCESSING,
          purposeKey: policy.purposeKey,
        })
        .set(authorized(owner.accessToken)),

      request(app.getHttpServer())
        .post(`/consent/${grant.body.id}/withdraw`)
        .set(authorized(owner.accessToken)),
    ]);

    expect(checkDuringWithdrawal.status).toBe(200);
    expect(withdrawal.status).toBe(201);

    // The in-flight check may run before or after withdrawal
    // acquires the advisory lock.
    expect(typeof checkDuringWithdrawal.body.authorized).toBe(
      'boolean',
    );

    // Once withdrawal commits, subsequent checks must deny.
    const finalCheck = await request(app.getHttpServer())
      .get('/consent/check')
      .query({
        type: ConsentType.AI_PROCESSING,
        purposeKey: policy.purposeKey,
      })
      .set(authorized(owner.accessToken))
      .expect(200);

    expect(finalCheck.body.authorized).toBe(false);
    expect(finalCheck.body.reason).toBe('CONSENT_NOT_GRANTED');
  });

  it('does not allow one user to withdraw another user consent', async () => {
    const policy = await createPolicy();

    const grant = await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({
        policyId: policy.id,
        accepted: true,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/consent/${grant.body.id}/withdraw`)
      .set(authorized(otherUser.accessToken))
      .expect(404);

    const original = await prisma.healthConsent.findUnique({
      where: { id: grant.body.id },
    });

    expect(original?.status).toBe('GRANTED');
  });

  it('denies expired consent', async () => {
    const policy = await createPolicy();

    const grant = await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({
        policyId: policy.id,
        accepted: true,
      })
      .expect(201);

    await prisma.healthConsent.update({
      where: { id: grant.body.id },
      data: {
        expiresAt: new Date(Date.now() - 1000),
      },
    });

    const check = await request(app.getHttpServer())
      .get('/consent/check')
      .query({
        type: ConsentType.AI_PROCESSING,
        purposeKey: policy.purposeKey,
      })
      .set(authorized(owner.accessToken))
      .expect(200);

    expect(check.body.authorized).toBe(false);
    expect(check.body.reason).toBe('CONSENT_EXPIRED');
  });

  it('requires re-consent when the active policy version changes', async () => {
    const purposeKey = `versioned_${randomUUID()}`;

    const oldPolicy = await createPolicy({
      purposeKey,
      version: '1.0',
    });

    const grant = await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({
        policyId: oldPolicy.id,
        accepted: true,
      })
      .expect(201);

    await prisma.consentPolicy.update({
      where: { id: oldPolicy.id },
      data: {
        retiredAt: new Date(),
      },
    });

    await createPolicy({
      purposeKey,
      version: '2.0',
    });

    const check = await request(app.getHttpServer())
      .get('/consent/check')
      .query({
        type: ConsentType.AI_PROCESSING,
        purposeKey,
      })
      .set(authorized(owner.accessToken))
      .expect(200);

    expect(check.body.authorized).toBe(false);
    expect(check.body.reason).toBe('RECONSENT_REQUIRED');

    expect(grant.body.policyVersion).toBe('1.0');
  });

  it('writes an audit event for consent decisions', async () => {
    const policy = await createPolicy();

    const grant = await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorized(owner.accessToken))
      .send({
        policyId: policy.id,
        accepted: true,
      })
      .expect(201);

    const audit = await prisma.auditEvent.findFirst({
      where: {
        actorId: owner.userId,
        resourceType: 'HEALTH_CONSENT',
        resourceId: grant.body.id,
        action: 'CONSENT_CHANGE',
      },
    });

    expect(audit).not.toBeNull();
    expect(audit?.metadata).toMatchObject({
      decision: 'GRANTED',
      purposeKey: policy.purposeKey,
    });
  });
});
