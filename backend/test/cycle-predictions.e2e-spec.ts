
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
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
import { CyclePredictionsModule } from '../src/modules/cycle-predictions/cycle-predictions.module.js';
import {
  AuditAction,
  CyclePredictionType,
  SharePermissionStatus,
} from '../src/generated/prisma/client.js';

import {
  ConsentPolicyStatus,
  ConsentType,
} from '../src/generated/prisma/enums.js';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { CyclePredictionsService } from '../src/modules/cycle-predictions/cycle-predictions.service.js';

import { createTestApp } from './helpers/create-test-app.js';
import {
  extractVerificationToken,
  waitForVerificationEmail,
} from './helpers/mailpit.js';
import {
  createTestAccount,
  type TestAccount,
} from './helpers/test-account.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';

interface TestUser {
  id: string;
  email: string;
  accessToken: string;
}

interface TestPolicy {
  id: string;
  purposeKey: string;
  version: string;
}

describe('Cycle Predictions PostgreSQL E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cyclePredictions: CyclePredictionsService;

  let owner: TestUser;
  let doctor: TestUser;
  let currentPolicy: TestPolicy;

  const accounts: TestAccount[] = [];

  function authorization(token: string) {
    return {
      Authorization: `Bearer ${token}`,
    };
  }

  async function createVerifiedUser(label: string): Promise<TestUser> {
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

    const verificationToken = extractVerificationToken(email);

    await request(app.getHttpServer())
      .post('/auth/verify-email')
      .send({ token: verificationToken })
      .expect(201);

    const loginResponse = await request(app.getHttpServer())
      .post('/auth/login')
      .set('User-Agent', `FEMME-Cycle-Predictions-${label}`)
      .send(account)
      .expect(200);

    expect(loginResponse.body.accessToken).toEqual(
      expect.any(String),
    );

    const user = await prisma.user.findUnique({
      where: { email: account.email },
      select: { id: true, email: true },
    });

    if (!user) {
      throw new Error('Verified test user was not found.');
    }

    return {
      id: user.id,
      email: user.email,
      accessToken: loginResponse.body.accessToken,
    };
  }

  async function createPolicy(
    status: ConsentPolicyStatus = ConsentPolicyStatus.ACTIVE,
  ): Promise<TestPolicy> {
    const policy = await prisma.consentPolicy.create({
      data: {
        type: ConsentType.AI_PROCESSING,
        purposeKey: 'CYCLE_PREDICTION',
        version: `e2e-${randomUUID()}`,
        title: 'FEMME Cycle Prediction E2E Policy',
        summary: 'Test-only cycle prediction consent policy.',
        policyText:
          'This is test-only policy text. It is not a production consent policy.',
        status,
        effectiveAt:
          status === ConsentPolicyStatus.ACTIVE
            ? new Date(Date.now() - 1000)
            : null,
        retiredAt: null,
      },
    });

    return {
      id: policy.id,
      purposeKey: policy.purposeKey,
      version: policy.version,
    };
  }

  async function grantPredictionConsent() {
    return request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorization(owner.accessToken))
      .send({
        policyId: currentPolicy.id,
        accepted: true,
      })
      .expect(201);
  }

  async function createCycleRecord(userId: string) {
    return prisma.cycleRecord.create({
      data: {
        ...WORKFLOW_PROVENANCE.patientStructuredEntry,
        userId,
        periodStart: new Date('2026-01-01T00:00:00.000Z'),
        periodEnd: new Date('2026-01-05T00:00:00.000Z'),
      },
    });
  }

  async function createClinicalCarePermission(
    overrides: {
      scopes?: string[];
      status?: SharePermissionStatus;
      expiresAt?: Date | null;
    } = {},
  ) {
    return prisma.sharePermission.create({
      data: {
        ownerId: owner.id,
        recipientId: doctor.id,
        scopes: overrides.scopes ?? ['REPRODUCTIVE_HEALTH'],
        purposeKey: 'CLINICAL_CARE',
        purposeDescription: 'Patient-authorized E2E clinical care',
        status: overrides.status ?? SharePermissionStatus.ACTIVE,
        grantedAt: new Date(),
        acceptedAt: new Date(),
        expiresAt: overrides.expiresAt ?? null,
      },
    });
  }

  async function generatePrediction(
    overrides: {
      type?: CyclePredictionType;
      predictedDate?: string;
      cycleRecordId?: string | null;
      confidence?: number | null;
      algorithmVersion?: string;
      metadata?: Record<string, unknown> | null;
    } = {},
  ) {
    return cyclePredictions.createPrediction(owner.id, {
      type: overrides.type ?? CyclePredictionType.NEXT_PERIOD,
      predictedDate:
        overrides.predictedDate ?? '2026-12-01',
      cycleRecordId: overrides.cycleRecordId,
      confidence: overrides.confidence ?? 0.85,
      algorithmVersion:
        overrides.algorithmVersion ?? 'cycle-engine-e2e-v1',
      metadata: overrides.metadata,
    });
  }

  async function getAuditEvents(resourceId: string) {
    return prisma.auditEvent.findMany({
      where: { resourceId },
      orderBy: { occurredAt: 'asc' },
    });
  }

  async function cleanupRecords() {
    if (!prisma || !owner || !doctor) {
      return;
    }

    await prisma.cyclePrediction.deleteMany({
      where: {
        userId: { in: [owner.id, doctor.id] },
      },
    });

    await prisma.cycleRecord.deleteMany({
      where: {
        userId: { in: [owner.id, doctor.id] },
      },
    });

    await prisma.sharePermission.deleteMany({
      where: {
        OR: [
          {
            ownerId: owner.id,
            recipientId: doctor.id,
          },
          {
            ownerId: doctor.id,
            recipientId: owner.id,
          },
        ],
      },
    });

    await prisma.healthConsent.deleteMany({
      where: {
        userId: owner.id,
        purposeKey: 'CYCLE_PREDICTION',
      },
    });

    if (currentPolicy?.id) {
      await prisma.consentPolicy.deleteMany({
        where: { id: currentPolicy.id },
      });

      currentPolicy = undefined as unknown as TestPolicy;
    }
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    cyclePredictions = app.get(CyclePredictionsService);

    owner = await createVerifiedUser('owner');
    doctor = await createVerifiedUser('doctor');
  }, 60_000);

  beforeEach(async () => {
    await cleanupRecords();
    currentPolicy = await createPolicy();
  });

  afterEach(async () => {
    await cleanupRecords();
  });

  afterAll(async () => {
    try {
      await cleanupRecords();

      if (accounts.length > 0) {
        await prisma.user.deleteMany({
          where: {
            email: {
              in: accounts.map((account) => account.email),
            },
          },
        });
      }
    } finally {
      await app?.close();
    }
  });

  // ---------------------------------------------------------
  // PREDICTION GENERATION AND CONSENT
  // ---------------------------------------------------------

  describe('Internal prediction generation', () => {
    it('rejects prediction generation without an active consent decision', async () => {
      await expect(
        generatePrediction(),
      ).rejects.toThrow('Cycle prediction not found');

      const count = await prisma.cyclePrediction.count({
        where: { userId: owner.id },
      });

      expect(count).toBe(0);

      const deniedEvents = await prisma.auditEvent.findMany({
        where: {
          actorId: owner.id,
          resourceType: 'CYCLE_PREDICTION',
          action: AuditAction.ACCESS_DENIED,
        },
      });

      expect(deniedEvents.length).toBeGreaterThan(0);

      expect(
        deniedEvents.some(
          (event) =>
            (event.metadata as Record<string, unknown> | null)?.reason ===
            'CONSENT_NOT_GRANTED',
        ),
      ).toBe(true);
    });

    it('rejects generation when no active policy exists', async () => {
      await prisma.consentPolicy.update({
        where: { id: currentPolicy.id },
        data: {
          status: ConsentPolicyStatus.DRAFT,
          effectiveAt: null,
        },
      });

      await grantPredictionConsent().catch(() => undefined);

      // A draft policy cannot produce a valid grant.
      await expect(
        generatePrediction(),
      ).rejects.toThrow('Cycle prediction not found');

      expect(
        await prisma.cyclePrediction.count({
          where: { userId: owner.id },
        }),
      ).toBe(0);
    });

    it('creates a prediction after explicit acceptance of the correct AI policy', async () => {
      await grantPredictionConsent();

      const prediction = await generatePrediction();

      expect(prediction.predictedDate).toBe('2026-12-01');
      expect(prediction.generatedAt).toBeInstanceOf(Date);
      expect(prediction).toMatchObject({
        userId: owner.id,
        cycleRecordId: null,
        type: CyclePredictionType.NEXT_PERIOD,
        algorithmVersion: 'cycle-engine-e2e-v1',
      });

      expect(String(prediction.confidence)).toBe('0.85');

      const stored = await prisma.cyclePrediction.findUnique({
        where: { id: prediction.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);

      const events = await getAuditEvents(prediction.id);

      expect(events.map((event) => event.action)).toContain(
        AuditAction.ACCESS_GRANTED,
      );

      expect(events.map((event) => event.action)).toContain(
        AuditAction.CREATE,
      );
    });

    it('rejects timestamp-formatted prediction dates', async () => {
      await grantPredictionConsent();

      await expect(
        generatePrediction({
          predictedDate: '2026-12-01T00:00:00.000Z',
        }),
      ).rejects.toThrow(
        'predictedDate must use the YYYY-MM-DD calendar date format',
      );
    });

    it('rejects impossible prediction dates', async () => {
      await grantPredictionConsent();

      await expect(
        generatePrediction({
          predictedDate: '2026-02-29',
        }),
      ).rejects.toThrow(
        'predictedDate must be a valid calendar date',
      );
    });

    it('accepts a valid leap-day prediction date', async () => {
      await grantPredictionConsent();

      const prediction = await generatePrediction({
        predictedDate: '2028-02-29',
      });

      expect(prediction.predictedDate).toBe('2028-02-29');
      expect(prediction.generatedAt).toBeInstanceOf(Date);
    });

    it('does not generate after prediction consent is withdrawn', async () => {
      const grant = await grantPredictionConsent();

      await request(app.getHttpServer())
        .post(`/consent/${grant.body.id}/withdraw`)
        .set(authorization(owner.accessToken))
        .expect(201);

      await expect(
        generatePrediction(),
      ).rejects.toThrow('Cycle prediction not found');

      expect(
        await prisma.cyclePrediction.count({
          where: { userId: owner.id },
        }),
      ).toBe(0);
    });

    it('rejects generation when consent has expired', async () => {
      const grant = await grantPredictionConsent();

      await prisma.healthConsent.update({
        where: { id: grant.body.id },
        data: {
          expiresAt: new Date(Date.now() - 60_000),
        },
      });

      await expect(
        generatePrediction(),
      ).rejects.toThrow('Cycle prediction not found');

      expect(
        await prisma.cyclePrediction.count({
          where: { userId: owner.id },
        }),
      ).toBe(0);
    });

    it('uses the dedicated CYCLE_PREDICTION consent purpose', async () => {
      await grantPredictionConsent();

      await generatePrediction();

      const history = await prisma.healthConsent.findMany({
        where: {
          userId: owner.id,
          purposeKey: 'CYCLE_PREDICTION',
        },
      });

      expect(history).toHaveLength(1);
      expect(history[0].type).toBe(ConsentType.AI_PROCESSING);
      expect(history[0].status).toBe('GRANTED');
    });

    it('does not treat consent for a different purpose as prediction consent', async () => {
      const otherPolicy = await prisma.consentPolicy.create({
        data: {
          type: ConsentType.AI_PROCESSING,
          purposeKey: 'AI_HEALTH_ASSISTANCE',
          version: `e2e-${randomUUID()}`,
          title: 'Other AI policy',
          summary: 'Test-only other purpose.',
          policyText: 'Test-only policy.',
          status: ConsentPolicyStatus.ACTIVE,
          effectiveAt: new Date(Date.now() - 1000),
        },
      });

      try {
        const grant = await request(app.getHttpServer())
          .post('/consent/grant')
          .set(authorization(owner.accessToken))
          .send({
            policyId: otherPolicy.id,
            accepted: true,
          })
          .expect(201);

        expect(grant.body.purposeKey).toBe('AI_HEALTH_ASSISTANCE');

        await expect(
          generatePrediction(),
        ).rejects.toThrow('Cycle prediction not found');

        expect(
          await prisma.cyclePrediction.count({
            where: { userId: owner.id },
          }),
        ).toBe(0);
      } finally {
        await prisma.healthConsent.deleteMany({
          where: {
            userId: owner.id,
            policyId: otherPolicy.id,
          },
        });

        await prisma.consentPolicy.delete({
          where: { id: otherPolicy.id },
        });
      }
    });

    it('rejects a linked cycle record belonging to another user', async () => {
      await grantPredictionConsent();

      const doctorCycle = await createCycleRecord(doctor.id);

      await expect(
        generatePrediction({
          cycleRecordId: doctorCycle.id,
        }),
      ).rejects.toThrow(
        'cycleRecordId must reference a cycle record',
      );

      expect(
        await prisma.cyclePrediction.count({
          where: { userId: owner.id },
        }),
      ).toBe(0);
    });

    it('allows a prediction linked to the owner’s cycle record', async () => {
      await grantPredictionConsent();

      const cycleRecord = await createCycleRecord(owner.id);

      const prediction = await generatePrediction({
        cycleRecordId: cycleRecord.id,
      });

      expect(prediction.cycleRecordId).toBe(cycleRecord.id);

      const stored = await prisma.cyclePrediction.findUnique({
        where: { id: prediction.id },
      });

      expect(stored?.cycleRecordId).toBe(cycleRecord.id);
    });

    it('stores prediction metadata without copying it into audit metadata', async () => {
      await grantPredictionConsent();

      const prediction = await generatePrediction({
        metadata: {
          internalDetails: 'Private prediction engine metadata',
        },
      });

      expect(prediction.metadata).toEqual({
        internalDetails: 'Private prediction engine metadata',
      });

      const events = await getAuditEvents(prediction.id);

      const auditMetadata = JSON.stringify(
        events.map((event) => event.metadata),
      );

      expect(auditMetadata).not.toContain(
        'Private prediction engine metadata',
      );

      expect(auditMetadata).not.toContain(
        '2026-12-01T00:00:00.000Z',
      );
      expect(auditMetadata).not.toContain('2026-12-01');
    });
  });

  // ---------------------------------------------------------
  // OWNER PREDICTION HISTORY
  // ---------------------------------------------------------

  describe('GET /health/cycle-predictions', () => {
    it('returns the authenticated owner’s prediction history', async () => {
      await grantPredictionConsent();

      await generatePrediction({
        type: CyclePredictionType.NEXT_PERIOD,
      });

      await generatePrediction({
        type: CyclePredictionType.OVULATION,
        predictedDate: '2026-12-10',
      });

      const response = await request(app.getHttpServer())
        .get('/health/cycle-predictions')
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toHaveLength(2);

      expect(
        response.body.map(
          (item: { predictedDate: string }) => item.predictedDate,
        ).sort(),
      ).toEqual(['2026-12-01', '2026-12-10']);

      expect(
        response.body.every(
          (item: { userId: string }) => item.userId === owner.id,
        ),
      ).toBe(true);
    });

    it('returns an empty history for another user', async () => {
      await grantPredictionConsent();

      await generatePrediction();

      const response = await request(app.getHttpServer())
        .get('/health/cycle-predictions')
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body).toEqual([]);
    });

    it('rejects unauthenticated requests', async () => {
      await request(app.getHttpServer())
        .get('/health/cycle-predictions')
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // INDIVIDUAL PREDICTION ACCESS
  // ---------------------------------------------------------

  describe('GET /health/cycle-predictions/:id', () => {
    it('allows the owner to read their prediction', async () => {
      await grantPredictionConsent();

      const prediction = await generatePrediction();

      const response = await request(app.getHttpServer())
        .get(`/health/cycle-predictions/${prediction.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.id).toBe(prediction.id);
      expect(response.body.userId).toBe(owner.id);
      expect(response.body.predictedDate).toBe('2026-12-01');
      expect(response.body.type).toBe(
        CyclePredictionType.NEXT_PERIOD,
      );
    });

    it('denies another user without a sharing permission', async () => {
      await grantPredictionConsent();

      const prediction = await generatePrediction();

      await request(app.getHttpServer())
        .get(`/health/cycle-predictions/${prediction.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const events = await getAuditEvents(prediction.id);

      expect(
        events.some(
          (event) =>
            event.action === AuditAction.ACCESS_DENIED &&
            event.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('allows a clinician with active REPRODUCTIVE_HEALTH permission', async () => {
      await grantPredictionConsent();

      const prediction = await generatePrediction();

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(`/health/cycle-predictions/${prediction.id}`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.id).toBe(prediction.id);
      expect(response.body.userId).toBe(owner.id);

      const events = await getAuditEvents(prediction.id);

      expect(
        events.some(
          (event) =>
            event.action === AuditAction.ACCESS_GRANTED &&
            event.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('denies a clinician without the REPRODUCTIVE_HEALTH scope', async () => {
      await grantPredictionConsent();

      const prediction = await generatePrediction();

      await createClinicalCarePermission({
        scopes: ['CONDITIONS'],
      });

      await request(app.getHttpServer())
        .get(`/health/cycle-predictions/${prediction.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('denies a clinician whose sharing permission has expired', async () => {
      await grantPredictionConsent();

      const prediction = await generatePrediction();

      await createClinicalCarePermission({
        expiresAt: new Date(Date.now() - 60_000),
      });

      await request(app.getHttpServer())
        .get(`/health/cycle-predictions/${prediction.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('does not disclose whether an inaccessible prediction exists', async () => {
      await grantPredictionConsent();

      const prediction = await generatePrediction();

      const inaccessible = await request(app.getHttpServer())
        .get(`/health/cycle-predictions/${prediction.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const missing = await request(app.getHttpServer())
        .get('/health/cycle-predictions/nonexistent-prediction-id')
        .set(authorization(doctor.accessToken))
        .expect(404);

      expect(inaccessible.body.message).toBe(missing.body.message);
    });
  });

  // ---------------------------------------------------------
  // PUBLIC API BOUNDARIES
  // ---------------------------------------------------------

  describe('Public API boundaries', () => {
    it('does not expose a public prediction-generation endpoint', async () => {
      await request(app.getHttpServer())
        .post('/health/cycle-predictions')
        .set(authorization(owner.accessToken))
        .send({
          type: CyclePredictionType.NEXT_PERIOD,
          predictedDate: '2026-12-01',
          confidence: 0.95,
          algorithmVersion: 'client-supplied-version',
        })
        .expect(404);
    });

    it('does not expose prediction update or deletion endpoints', async () => {
      await request(app.getHttpServer())
        .patch('/health/cycle-predictions/prediction-test-id')
        .set(authorization(owner.accessToken))
        .send({
          confidence: 1,
        })
        .expect(404);

      await request(app.getHttpServer())
        .delete('/health/cycle-predictions/prediction-test-id')
        .set(authorization(owner.accessToken))
        .expect(404);
    });
  });
});
