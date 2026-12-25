
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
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
  AuditAction,
  BleedingIntensity,
  SharePermissionStatus,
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

interface CycleRecordResponse {
  id: string;
  userId: string;
  periodStart: string;
  periodEnd: string | null;
  bleedingIntensity: BleedingIntensity | null;
  cycleNotes: string | null;
  source: string;
  verification: string;
}

describe('Cycle Records PostgreSQL E2E', () => {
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
      .set('User-Agent', `FEMME-Cycle-Records-${label}`)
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

  async function createCycleRecord(
    overrides: Record<string, unknown> = {},
  ): Promise<CycleRecordResponse> {
    const response = await request(app.getHttpServer())
      .post('/health/cycles')
      .set(authorization(owner.accessToken))
      .send({
        periodStart: '2026-01-01',
        periodEnd: '2026-01-05',
        bleedingIntensity: BleedingIntensity.MEDIUM,
        ...overrides,
      })
      .expect(201);

    return response.body as CycleRecordResponse;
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
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);

    owner = await createVerifiedUser('owner');
    doctor = await createVerifiedUser('doctor');
  }, 60_000);

  beforeEach(async () => {
    await cleanupRecords();
  });

  afterEach(async () => {
    await cleanupRecords();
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

  describe('POST /health/cycles', () => {
    it('creates a cycle record for the authenticated owner', async () => {
      const response = await request(app.getHttpServer())
        .post('/health/cycles')
        .set(authorization(owner.accessToken))
        .send({
          periodStart: '2026-01-01',
          periodEnd: '2026-01-05',
          bleedingIntensity: BleedingIntensity.MEDIUM,
          cycleNotes: 'Patient-entered cycle notes',
        })
        .expect(201);

      expect(response.body).toMatchObject({
        userId: owner.id,
        bleedingIntensity: BleedingIntensity.MEDIUM,
        cycleNotes: 'Patient-entered cycle notes',
        source: 'USER_ENTERED',
        verification: 'UNVERIFIED',
      });

      const stored = await prisma.cycleRecord.findUnique({
        where: { id: response.body.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);

      const auditEvents = await getAuditEvents(response.body.id);

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.ACCESS_GRANTED,
      );

      expect(response.body.periodStart).toBe('2026-01-01');
      expect(response.body.periodEnd).toBe('2026-01-05');

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.CREATE,
      );
    });

    it('rejects timestamp-formatted calendar dates', async () => {
      await request(app.getHttpServer())
        .post('/health/cycles')
        .set(authorization(owner.accessToken))
        .send({
          periodStart: '2026-01-01T00:00:00.000Z',
        })
        .expect(400);
    });

    it('rejects impossible calendar dates', async () => {
      await request(app.getHttpServer())
        .post('/health/cycles')
        .set(authorization(owner.accessToken))
        .send({
          periodStart: '2026-02-29',
        })
        .expect(400);
    });

    it('accepts a valid leap-day calendar date', async () => {
      const record = await createCycleRecord({
        periodStart: '2028-02-29',
        periodEnd: '2028-03-05',
      });

      expect(record.periodStart).toBe('2028-02-29');
      expect(record.periodEnd).toBe('2028-03-05');
    });

    it('supports all registered bleeding intensity values', async () => {
      for (const intensity of Object.values(BleedingIntensity)) {
        const record = await createCycleRecord({
          bleedingIntensity: intensity,
        });

        expect(record.bleedingIntensity).toBe(intensity);
      }
    });

    it('allows an ongoing period without an end date', async () => {
      const record = await createCycleRecord({
        periodEnd: null,
      });

      expect(record.periodEnd).toBeNull();
    });

    it('allows omitted optional cycle details', async () => {
      const record = await createCycleRecord({
        periodEnd: null,
        bleedingIntensity: null,
      });

      expect(record.bleedingIntensity).toBeNull();
    });

    it('rejects periodEnd earlier than periodStart', async () => {
      await request(app.getHttpServer())
        .post('/health/cycles')
        .set(authorization(owner.accessToken))
        .send({
          periodStart: '2026-01-05',
          periodEnd: '2026-01-01',
        })
        .expect(400);
    });

    it('rejects client-supplied ownership and provenance', async () => {
      await request(app.getHttpServer())
        .post('/health/cycles')
        .set(authorization(owner.accessToken))
        .send({
          periodStart: '2026-01-01',
          userId: doctor.id,
          source: 'CLINICIAN_ENTERED',
          verification: 'CLINICIAN_CONFIRMED',
        })
        .expect(400);
    });

    it('rejects an invalid bleeding intensity', async () => {
      await request(app.getHttpServer())
        .post('/health/cycles')
        .set(authorization(owner.accessToken))
        .send({
          periodStart: '2026-01-01',
          bleedingIntensity: 'EXTREME',
        })
        .expect(400);
    });

    it('rejects unauthenticated requests', async () => {
      await request(app.getHttpServer())
        .post('/health/cycles')
        .send({
          periodStart: '2026-01-01',
        })
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // LIST
  // ---------------------------------------------------------

  describe('GET /health/cycles', () => {
    it('returns only the authenticated owner’s cycle records', async () => {
      await createCycleRecord();
      await createCycleRecord({
        periodStart: '2026-02-01',
        periodEnd: '2026-02-05',
      });

      const response = await request(app.getHttpServer())
        .get('/health/cycles')
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toHaveLength(2);

      expect(response.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            periodStart: '2026-01-01',
            periodEnd: '2026-01-05',
          }),
          expect.objectContaining({
            periodStart: '2026-02-01',
            periodEnd: '2026-02-05',
          }),
        ]),
      );

      expect(
        response.body.every(
          (record: CycleRecordResponse) =>
            record.userId === owner.id,
        ),
      ).toBe(true);
    });

    it('does not return another user’s cycle records', async () => {
      await createCycleRecord();

      const response = await request(app.getHttpServer())
        .get('/health/cycles')
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body).toEqual([]);
    });

    it('rejects unauthenticated requests', async () => {
      await request(app.getHttpServer())
        .get('/health/cycles')
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // READ
  // ---------------------------------------------------------

  describe('GET /health/cycles/:id', () => {
    it('allows the owner to read their cycle record', async () => {
      const record = await createCycleRecord();

      const response = await request(app.getHttpServer())
        .get(`/health/cycles/${record.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.id).toBe(record.id);
      expect(response.body.userId).toBe(owner.id);
      expect(response.body.periodStart).toBe('2026-01-01');
      expect(response.body.periodEnd).toBe('2026-01-05');
    });

    it('denies another user without a sharing permission', async () => {
      const record = await createCycleRecord();

      await request(app.getHttpServer())
        .get(`/health/cycles/${record.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const auditEvents = await getAuditEvents(record.id);

      expect(
        auditEvents.some(
          (event) => event.action === AuditAction.ACCESS_DENIED,
        ),
      ).toBe(true);
    });

    it('allows a healthcare recipient with active REPRODUCTIVE_HEALTH permission', async () => {
      const record = await createCycleRecord();

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(`/health/cycles/${record.id}`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.id).toBe(record.id);
      expect(response.body.userId).toBe(owner.id);

      const auditEvents = await getAuditEvents(record.id);

      expect(
        auditEvents.some(
          (event) =>
            event.action === AuditAction.ACCESS_GRANTED &&
            event.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('denies a recipient without the REPRODUCTIVE_HEALTH scope', async () => {
      const record = await createCycleRecord();

      await createClinicalCarePermission({
        scopes: ['CONDITIONS'],
      });

      await request(app.getHttpServer())
        .get(`/health/cycles/${record.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const auditEvents = await getAuditEvents(record.id);

      expect(
        auditEvents.some(
          (event) =>
            event.action === AuditAction.ACCESS_DENIED &&
            event.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('denies a recipient whose permission has expired', async () => {
      const record = await createCycleRecord();

      await createClinicalCarePermission({
        expiresAt: new Date(Date.now() - 60_000),
      });

      await request(app.getHttpServer())
        .get(`/health/cycles/${record.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('does not disclose whether an inaccessible record exists', async () => {
      const record = await createCycleRecord();

      const inaccessible = await request(app.getHttpServer())
        .get(`/health/cycles/${record.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const missing = await request(app.getHttpServer())
        .get('/health/cycles/nonexistent-cycle-record-id')
        .set(authorization(doctor.accessToken))
        .expect(404);

      expect(inaccessible.body.message).toBe(missing.body.message);
    });
  });

  // ---------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------

  describe('PATCH /health/cycles/:id', () => {
    it('allows the owner to update their cycle record', async () => {
      const record = await createCycleRecord();

      const response = await request(app.getHttpServer())
        .patch(`/health/cycles/${record.id}`)
        .set(authorization(owner.accessToken))
        .send({
          bleedingIntensity: BleedingIntensity.HEAVY,
          cycleNotes: 'Updated cycle notes',
        })
        .expect(200);

      expect(response.body.bleedingIntensity).toBe(
        BleedingIntensity.HEAVY,
      );

      expect(response.body.cycleNotes).toBe(
        'Updated cycle notes',
      );
      expect(response.body.periodStart).toBe('2026-01-01');
      expect(response.body.periodEnd).toBe('2026-01-05');

      const auditEvents = await getAuditEvents(record.id);

      expect(
        auditEvents.some(
          (event) => event.action === AuditAction.UPDATE,
        ),
      ).toBe(true);
    });

    it('does not allow a healthcare recipient to update a cycle record', async () => {
      const record = await createCycleRecord();

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .patch(`/health/cycles/${record.id}`)
        .set(authorization(doctor.accessToken))
        .send({
          cycleNotes: 'Unauthorized update',
        })
        .expect(404);

      const stored = await prisma.cycleRecord.findUnique({
        where: { id: record.id },
      });

      expect(stored?.cycleNotes).toBeNull();
    });

    it('rejects an empty update', async () => {
      const record = await createCycleRecord();

      await request(app.getHttpServer())
        .patch(`/health/cycles/${record.id}`)
        .set(authorization(owner.accessToken))
        .send({})
        .expect(400);
    });

    it('rejects a start date later than the existing end date', async () => {
      const record = await createCycleRecord();

      await request(app.getHttpServer())
        .patch(`/health/cycles/${record.id}`)
        .set(authorization(owner.accessToken))
        .send({
          periodStart: '2026-01-06',
        })
        .expect(400);

      const stored = await prisma.cycleRecord.findUnique({
        where: { id: record.id },
      });

      expect(stored?.periodStart.toISOString()).toBe(
        '2026-01-01T00:00:00.000Z',
      );
    });

    it('allows clearing the period end date', async () => {
      const record = await createCycleRecord();

      const response = await request(app.getHttpServer())
        .patch(`/health/cycles/${record.id}`)
        .set(authorization(owner.accessToken))
        .send({
          periodEnd: null,
        })
        .expect(200);

      expect(response.body.periodEnd).toBeNull();

      const stored = await prisma.cycleRecord.findUnique({
        where: { id: record.id },
      });

      expect(stored?.periodEnd).toBeNull();
    });

    it('rejects attempts to change ownership or provenance', async () => {
      const record = await createCycleRecord();

      await request(app.getHttpServer())
        .patch(`/health/cycles/${record.id}`)
        .set(authorization(owner.accessToken))
        .send({
          cycleNotes: 'Updated notes',
          userId: doctor.id,
          source: 'CLINICIAN_ENTERED',
          verification: 'CLINICIAN_CONFIRMED',
        })
        .expect(400);

      const stored = await prisma.cycleRecord.findUnique({
        where: { id: record.id },
      });

      expect(stored?.userId).toBe(owner.id);
      expect(stored?.source).toBe('USER_ENTERED');
      expect(stored?.verification).toBe('UNVERIFIED');
    });
    it('rejects timestamp-formatted dates during updates', async () => {
      const record = await createCycleRecord();

      await request(app.getHttpServer())
        .patch(`/health/cycles/${record.id}`)
        .set(authorization(owner.accessToken))
        .send({
          periodStart: '2026-01-02T00:00:00.000Z',
        })
        .expect(400);
    });
  });

  // ---------------------------------------------------------
  // DELETE
  // ---------------------------------------------------------

  describe('DELETE /health/cycles/:id', () => {
    it('allows the owner to delete their cycle record', async () => {
      const record = await createCycleRecord();

      const response = await request(app.getHttpServer())
        .delete(`/health/cycles/${record.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toEqual({
        id: record.id,
        deleted: true,
      });

      const stored = await prisma.cycleRecord.findUnique({
        where: { id: record.id },
      });

      expect(stored).toBeNull();

      const auditEvents = await getAuditEvents(record.id);

      expect(
        auditEvents.some(
          (event) => event.action === AuditAction.DELETE,
        ),
      ).toBe(true);
    });

    it('does not allow a healthcare recipient to delete a cycle record', async () => {
      const record = await createCycleRecord();

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .delete(`/health/cycles/${record.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const stored = await prisma.cycleRecord.findUnique({
        where: { id: record.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);
    });
  });

  // ---------------------------------------------------------
  // AUDIT PRIVACY
  // ---------------------------------------------------------

  describe('Audit privacy', () => {
    it('does not store cycle notes or menstrual details in audit metadata', async () => {
      const record = await createCycleRecord({
        cycleNotes: 'Sensitive menstrual health notes',
      });

      const auditEvents = await getAuditEvents(record.id);

      const serialized = JSON.stringify(
        auditEvents.map((event) => event.metadata),
      );

      expect(serialized).not.toContain(
        'Sensitive menstrual health notes',
      );
    });
  });
});
