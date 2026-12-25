
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import {
  AuditAction,
  ConditionStatus,
  RecordSource,
  SharePermissionStatus,
  VerificationStatus,
} from '../src/generated/prisma/client.js';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createTestApp } from './helpers/create-test-app.js';
import {
  extractVerificationToken,
  waitForVerificationEmail,
} from './helpers/mailpit.js';
import {
  createTestAccount,
  type TestAccount,
} from './helpers/test-account.js';

interface TestUser {
  id: string;
  email: string;
  accessToken: string;
}

interface MedicalConditionResponse {
  id: string;
  userId: string;
  name: string;
  code: string | null;
  description: string | null;
  status: ConditionStatus;
  diagnosedAt: string | null;
  resolvedAt: string | null;
  source: RecordSource;
  verification: VerificationStatus;
}

describe('Medical Conditions PostgreSQL E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let owner: TestUser;
  let doctor: TestUser;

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

    // Register using the real identity API.
    await request(app.getHttpServer())
      .post('/auth/register')
      .send(account)
      .expect(201);

    // Retrieve the real verification email.
    const email = await waitForVerificationEmail(
      account.email,
      registrationStartedAt,
    );

    const verificationToken = extractVerificationToken(email);

    // Verify the account.
    await request(app.getHttpServer())
      .post('/auth/verify-email')
      .send({ token: verificationToken })
      .expect(201);

    // Authenticate using the actual login endpoint.
    const loginResponse = await request(app.getHttpServer())
      .post('/auth/login')
      .set('User-Agent', `FEMME-Medical-Conditions-${label}`)
      .send(account)
      .expect(200);

    const accessToken = loginResponse.body.accessToken;

    expect(accessToken).toEqual(expect.any(String));

    const user = await prisma.user.findUnique({
      where: { email: account.email },
      select: { id: true, email: true },
    });

    expect(user).not.toBeNull();

    return {
      id: user!.id,
      email: user!.email,
      accessToken,
    };
  }

  async function createCondition(
    name = 'PCOS',
  ): Promise<MedicalConditionResponse> {
    const response = await request(app.getHttpServer())
      .post('/health/conditions')
      .set(authorization(owner.accessToken))
      .send({
        name,
        description: 'E2E test condition',
      })
      .expect(201);

    return response.body as MedicalConditionResponse;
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
        scopes: overrides.scopes ?? ['CONDITIONS'],
        purposeKey: 'CLINICAL_CARE',
        purposeDescription: 'Patient-authorized E2E clinical care',
        status: overrides.status ?? SharePermissionStatus.ACTIVE,
        grantedAt: new Date(),
        acceptedAt: new Date(),
        expiresAt: overrides.expiresAt ?? null,
      },
    });
  }

  async function getAuditEvents(resourceId: string) {
    return prisma.auditEvent.findMany({
      where: { resourceId },
      orderBy: { occurredAt: 'asc' },
    });
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);

    owner = await createVerifiedUser('owner');
    doctor = await createVerifiedUser('doctor');
  }, 60_000);

  beforeEach(async () => {
    await prisma.medicalCondition.deleteMany({
      where: { userId: owner.id },
    });
  });

  afterAll(async () => {
    try {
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
  // CREATE
  // ---------------------------------------------------------

  describe('POST /health/conditions', () => {
    it('creates a condition for the authenticated owner', async () => {
      const response = await request(app.getHttpServer())
        .post('/health/conditions')
        .set(authorization(owner.accessToken))
        .send({
          name: 'PCOS',
          description: 'Patient-entered health history',
          status: ConditionStatus.UNDER_INVESTIGATION,
        })
        .expect(201);

      expect(response.body).toMatchObject({
        userId: owner.id,
        name: 'PCOS',
        description: 'Patient-entered health history',
        status: ConditionStatus.UNDER_INVESTIGATION,
        source: RecordSource.USER_ENTERED,
        verification: VerificationStatus.UNVERIFIED,
      });

      const stored = await prisma.medicalCondition.findUnique({
        where: { id: response.body.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);

      const auditEvents = await getAuditEvents(response.body.id);

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.ACCESS_GRANTED,
      );

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.CREATE,
      );
    });

    it('defaults new conditions to UNDER_INVESTIGATION', async () => {
      const condition = await createCondition();

      expect(condition.status).toBe(
        ConditionStatus.UNDER_INVESTIGATION,
      );
    });

    it('rejects client-supplied ownership and provenance fields', async () => {
      await request(app.getHttpServer())
        .post('/health/conditions')
        .set(authorization(owner.accessToken))
        .send({
          name: 'PCOS',
          userId: doctor.id,
          source: RecordSource.CLINICIAN_ENTERED,
          verification: VerificationStatus.CLINICIAN_CONFIRMED,
        })
        .expect(400);
    });

    it('rejects unauthenticated requests', async () => {
      await request(app.getHttpServer())
        .post('/health/conditions')
        .send({ name: 'PCOS' })
        .expect(401);
    });

    it('rejects an invalid date sequence', async () => {
      await request(app.getHttpServer())
        .post('/health/conditions')
        .set(authorization(owner.accessToken))
        .send({
          name: 'PCOS',
          diagnosedAt: '2025-01-01T00:00:00.000Z',
          resolvedAt: '2024-01-01T00:00:00.000Z',
        })
        .expect(400);
    });
  });

  // ---------------------------------------------------------
  // LIST
  // ---------------------------------------------------------

  describe('GET /health/conditions', () => {
    it('returns only the authenticated owner’s conditions', async () => {
      await createCondition('PCOS');
      await createCondition('Endometriosis');

      const response = await request(app.getHttpServer())
        .get('/health/conditions')
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toHaveLength(2);

      expect(
        response.body.every(
          (condition: MedicalConditionResponse) =>
            condition.userId === owner.id,
        ),
      ).toBe(true);

      expect(
        response.body.map(
          (condition: MedicalConditionResponse) => condition.name,
        ).sort(),
      ).toEqual(['Endometriosis', 'PCOS']);
    });

    it('does not return another user’s conditions', async () => {
      await createCondition('PCOS');

      const response = await request(app.getHttpServer())
        .get('/health/conditions')
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body).toEqual([]);
    });

    it('rejects unauthenticated requests', async () => {
      await request(app.getHttpServer())
        .get('/health/conditions')
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // READ
  // ---------------------------------------------------------

  describe('GET /health/conditions/:id', () => {
    it('allows the owner to read their own condition', async () => {
      const condition = await createCondition();

      const response = await request(app.getHttpServer())
        .get(`/health/conditions/${condition.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.id).toBe(condition.id);
      expect(response.body.userId).toBe(owner.id);
      expect(response.body.name).toBe('PCOS');
    });

    it('denies a different user without a sharing permission', async () => {
      const condition = await createCondition();

      await request(app.getHttpServer())
        .get(`/health/conditions/${condition.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const auditEvents = await getAuditEvents(condition.id);

      expect(
        auditEvents.some(
          (event) => event.action === AuditAction.ACCESS_DENIED,
        ),
      ).toBe(true);
    });

    it('allows a healthcare recipient with active accepted CONDITIONS permission', async () => {
      const condition = await createCondition();

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(`/health/conditions/${condition.id}`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.id).toBe(condition.id);
      expect(response.body.userId).toBe(owner.id);

      const auditEvents = await getAuditEvents(condition.id);

      expect(
        auditEvents.some(
          (event) =>
            event.action === AuditAction.ACCESS_GRANTED &&
            event.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('denies a healthcare recipient without the CONDITIONS scope', async () => {
      const condition = await createCondition();

      await createClinicalCarePermission({
        scopes: ['PROFILE'],
      });

      await request(app.getHttpServer())
        .get(`/health/conditions/${condition.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const auditEvents = await getAuditEvents(condition.id);

      expect(
        auditEvents.some(
          (event) =>
            event.action === AuditAction.ACCESS_DENIED &&
            event.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('denies a healthcare recipient whose permission has expired', async () => {
      const condition = await createCondition();

      await createClinicalCarePermission({
        expiresAt: new Date(Date.now() - 60_000),
      });

      await request(app.getHttpServer())
        .get(`/health/conditions/${condition.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('does not disclose whether an inaccessible condition exists', async () => {
      const condition = await createCondition();

      const inaccessible = await request(app.getHttpServer())
        .get(`/health/conditions/${condition.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const missing = await request(app.getHttpServer())
        .get('/health/conditions/nonexistent-condition-id')
        .set(authorization(doctor.accessToken))
        .expect(404);

      expect(inaccessible.body.message).toBe(missing.body.message);
    });
  });

  // ---------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------

  describe('PATCH /health/conditions/:id', () => {
    it('allows the owner to update their condition', async () => {
      const condition = await createCondition();

      const response = await request(app.getHttpServer())
        .patch(`/health/conditions/${condition.id}`)
        .set(authorization(owner.accessToken))
        .send({
          name: 'PCOS - updated',
          status: ConditionStatus.MANAGED,
        })
        .expect(200);

      expect(response.body.name).toBe('PCOS - updated');
      expect(response.body.status).toBe(ConditionStatus.MANAGED);
      expect(response.body.userId).toBe(owner.id);

      const auditEvents = await getAuditEvents(condition.id);

      expect(
        auditEvents.some(
          (event) => event.action === AuditAction.UPDATE,
        ),
      ).toBe(true);
    });

    it('prevents a healthcare recipient from updating a condition', async () => {
      const condition = await createCondition();

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .patch(`/health/conditions/${condition.id}`)
        .set(authorization(doctor.accessToken))
        .send({
          name: 'Unauthorized modification',
        })
        .expect(404);

      const stored = await prisma.medicalCondition.findUnique({
        where: { id: condition.id },
      });

      expect(stored?.name).toBe('PCOS');

      const auditEvents = await getAuditEvents(condition.id);

      expect(
        auditEvents.some(
          (event) =>
            event.action === AuditAction.ACCESS_DENIED &&
            event.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('rejects an empty update', async () => {
      const condition = await createCondition();

      await request(app.getHttpServer())
        .patch(`/health/conditions/${condition.id}`)
        .set(authorization(owner.accessToken))
        .send({})
        .expect(400);
    });

    it('rejects attempts to change ownership or verification provenance', async () => {
      const condition = await createCondition();

      await request(app.getHttpServer())
        .patch(`/health/conditions/${condition.id}`)
        .set(authorization(owner.accessToken))
        .send({
          name: 'Updated name',
          userId: doctor.id,
          source: RecordSource.CLINICIAN_ENTERED,
          verification: VerificationStatus.CLINICIAN_CONFIRMED,
        })
        .expect(400);

      const stored = await prisma.medicalCondition.findUnique({
        where: { id: condition.id },
      });

      expect(stored?.userId).toBe(owner.id);
      expect(stored?.source).toBe(RecordSource.USER_ENTERED);
      expect(stored?.verification).toBe(
        VerificationStatus.UNVERIFIED,
      );
    });
  });

  // ---------------------------------------------------------
  // DELETE
  // ---------------------------------------------------------

  describe('DELETE /health/conditions/:id', () => {
    it('allows the owner to delete their condition', async () => {
      const condition = await createCondition();

      const response = await request(app.getHttpServer())
        .delete(`/health/conditions/${condition.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toEqual({
        id: condition.id,
        deleted: true,
      });

      const stored = await prisma.medicalCondition.findUnique({
        where: { id: condition.id },
      });

      expect(stored).toBeNull();

      const auditEvents = await getAuditEvents(condition.id);

      expect(
        auditEvents.some(
          (event) => event.action === AuditAction.DELETE,
        ),
      ).toBe(true);
    });

    it('prevents a healthcare recipient from deleting a condition', async () => {
      const condition = await createCondition();

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .delete(`/health/conditions/${condition.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const stored = await prisma.medicalCondition.findUnique({
        where: { id: condition.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);

      const auditEvents = await getAuditEvents(condition.id);

      expect(
        auditEvents.some(
          (event) =>
            event.action === AuditAction.ACCESS_DENIED &&
            event.actorId === doctor.id,
        ),
      ).toBe(true);
    });
  });
});
