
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
  MeasurementType,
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

interface MeasurementResponse {
  id: string;
  userId: string;
  type: MeasurementType;
  value: string | number;
  unit: string;
  measuredAt: string;
  source: string;
  verification: string;
  metadata: unknown;
}

describe('Measurements PostgreSQL E2E', () => {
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

  async function createVerifiedUser(
    label: string,
  ): Promise<TestUser> {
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
      .set('User-Agent', `FEMME-Measurements-${label}`)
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

  async function createMeasurement(
    overrides: Record<string, unknown> = {},
  ): Promise<MeasurementResponse> {
    const response = await request(app.getHttpServer())
      .post('/health/measurements')
      .set(authorization(owner.accessToken))
      .send({
        type: MeasurementType.WEIGHT,
        value: 64.25,
        unit: 'kg',
        measuredAt: '2026-01-10T10:00:00.000Z',
        ...overrides,
      })
      .expect(201);

    return response.body as MeasurementResponse;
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
        scopes: overrides.scopes ?? ['MEASUREMENTS'],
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
    await prisma.measurement.deleteMany({
      where: {
        userId: { in: [owner.id, doctor.id] },
      },
    });

    await prisma.sharePermission.deleteMany({
      where: {
        ownerId: owner.id,
        recipientId: doctor.id,
      },
    });
  });

  afterEach(async () => {
    await prisma.measurement.deleteMany({
      where: {
        userId: { in: [owner.id, doctor.id] },
      },
    });

    await prisma.sharePermission.deleteMany({
      where: {
        ownerId: owner.id,
        recipientId: doctor.id,
      },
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

  describe('POST /health/measurements', () => {
    it('creates a measurement for the authenticated owner', async () => {
      const response = await request(app.getHttpServer())
        .post('/health/measurements')
        .set(authorization(owner.accessToken))
        .send({
          type: MeasurementType.WEIGHT,
          value: 64.25,
          unit: 'kg',
          measuredAt: '2026-01-10T10:00:00.000Z',
          metadata: {
            context: 'morning',
            device: 'digital-scale',
          },
        })
        .expect(201);

      expect(response.body).toMatchObject({
        userId: owner.id,
        type: MeasurementType.WEIGHT,
        unit: 'kg',
        source: 'USER_ENTERED',
        verification: 'UNVERIFIED',
      });

      const stored = await prisma.measurement.findUnique({
        where: { id: response.body.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);
      expect(stored?.value.toString()).toBe('64.25');
      expect(stored?.metadata).toEqual({
        context: 'morning',
        device: 'digital-scale',
      });

      expect(stored?.source).toBe('USER_ENTERED');
      expect(stored?.verification).toBe('UNVERIFIED');

      const auditEvents = await getAuditEvents(response.body.id);

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.ACCESS_GRANTED,
      );

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.CREATE,
      );
    });

    it('supports every single-component measurement type with compatible units', async () => {
      // Blood-pressure components are covered by the paired workflow below (ADR-044).
      const measurements: Array<{
        type: MeasurementType;
        unit: string;
      }> = [
        { type: MeasurementType.WEIGHT, unit: 'kg' },
        { type: MeasurementType.HEIGHT, unit: 'cm' },
        {
          type: MeasurementType.BODY_TEMPERATURE,
          unit: '°C',
        },
        {
          type: MeasurementType.BLOOD_GLUCOSE,
          unit: 'mg/dL',
        },
        { type: MeasurementType.HEART_RATE, unit: 'bpm' },
        { type: MeasurementType.OTHER, unit: 'custom-unit' },
      ];

      for (const item of measurements) {
        const record = await createMeasurement({
          ...item,
          value: 10,
        });

        expect(record.type).toBe(item.type);
        expect(record.unit).toBe(item.unit);
      }

      expect(
        await prisma.measurement.count({
          where: { userId: owner.id },
        }),
      ).toBe(measurements.length);
    });

    it('refuses standalone systolic and diastolic readings', async () => {
      for (const type of [
        MeasurementType.BLOOD_PRESSURE_SYSTOLIC,
        MeasurementType.BLOOD_PRESSURE_DIASTOLIC,
      ]) {
        const response = await request(app.getHttpServer())
          .post('/health/measurements')
          .set(authorization(owner.accessToken))
          .send({
            type,
            value: 120,
            unit: 'mmHg',
            measuredAt: '2026-01-10T10:00:00.000Z',
          })
          .expect(400);

        expect(response.body.message).toMatch(/systolic\/diastolic pair/);
      }

      expect(
        await prisma.measurement.count({
          where: { userId: owner.id },
        }),
      ).toBe(0);
    });

    it('accepts supported alternative units', async () => {
      const alternatives = [
        {
          type: MeasurementType.WEIGHT,
          value: 140,
          unit: 'lb',
        },
        {
          type: MeasurementType.HEIGHT,
          value: 1.65,
          unit: 'm',
        },
        {
          type: MeasurementType.BODY_TEMPERATURE,
          value: 98.6,
          unit: '°F',
        },
        {
          type: MeasurementType.BLOOD_GLUCOSE,
          value: 5.5,
          unit: 'mmol/L',
        },
      ];

      for (const item of alternatives) {
        const record = await createMeasurement(item);

        expect(record.unit).toBe(item.unit);
      }
    });

    it('rejects a unit that does not match the measurement type', async () => {
      await request(app.getHttpServer())
        .post('/health/measurements')
        .set(authorization(owner.accessToken))
        .send({
          type: MeasurementType.WEIGHT,
          value: 64,
          unit: 'cm',
          measuredAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(400);

      expect(
        await prisma.measurement.count({
          where: { userId: owner.id },
        }),
      ).toBe(0);
    });

    it('rejects an unsupported standard unit', async () => {
      await request(app.getHttpServer())
        .post('/health/measurements')
        .set(authorization(owner.accessToken))
        .send({
          type: MeasurementType.HEART_RATE,
          value: 70,
          unit: 'kg',
          measuredAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(400);
    });

    it('rejects invalid measurement types', async () => {
      await request(app.getHttpServer())
        .post('/health/measurements')
        .set(authorization(owner.accessToken))
        .send({
          type: 'INVALID_MEASUREMENT',
          value: 64,
          unit: 'kg',
          measuredAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(400);
    });

    it('rejects zero and negative measurement values', async () => {
      for (const value of [0, -1]) {
        await request(app.getHttpServer())
          .post('/health/measurements')
          .set(authorization(owner.accessToken))
          .send({
            type: MeasurementType.WEIGHT,
            value,
            unit: 'kg',
            measuredAt: '2026-01-10T10:00:00.000Z',
          })
          .expect(400);
      }
    });

    it('rejects values with more than four decimal places', async () => {
      await request(app.getHttpServer())
        .post('/health/measurements')
        .set(authorization(owner.accessToken))
        .send({
          type: MeasurementType.WEIGHT,
          value: 64.12345,
          unit: 'kg',
          measuredAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(400);
    });

    it('rejects values outside the Decimal column range', async () => {
      await request(app.getHttpServer())
        .post('/health/measurements')
        .set(authorization(owner.accessToken))
        .send({
          type: MeasurementType.WEIGHT,
          value: 100000000,
          unit: 'kg',
          measuredAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(400);
    });

    it('rejects oversized metadata', async () => {
      await request(app.getHttpServer())
        .post('/health/measurements')
        .set(authorization(owner.accessToken))
        .send({
          type: MeasurementType.WEIGHT,
          value: 64,
          unit: 'kg',
          measuredAt: '2026-01-10T10:00:00.000Z',
          metadata: {
            content: 'x'.repeat(17_000),
          },
        })
        .expect(400);
    });

    it('rejects client-supplied ownership and provenance fields', async () => {
      await request(app.getHttpServer())
        .post('/health/measurements')
        .set(authorization(owner.accessToken))
        .send({
          type: MeasurementType.WEIGHT,
          value: 64,
          unit: 'kg',
          measuredAt: '2026-01-10T10:00:00.000Z',
          userId: doctor.id,
          source: 'CLINICIAN_ENTERED',
          verification: 'CLINICIAN_CONFIRMED',
        })
        .expect(400);
    });

    it('rejects unauthenticated requests', async () => {
      await request(app.getHttpServer())
        .post('/health/measurements')
        .send({
          type: MeasurementType.WEIGHT,
          value: 64,
          unit: 'kg',
          measuredAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // LIST AND FILTERS
  // ---------------------------------------------------------

  describe('GET /health/measurements', () => {
    it('returns only the authenticated owner’s measurements', async () => {
      await createMeasurement();

      await request(app.getHttpServer())
        .post('/health/measurements')
        .set(authorization(doctor.accessToken))
        .send({
          type: MeasurementType.HEIGHT,
          value: 170,
          unit: 'cm',
          measuredAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(201);

      const response = await request(app.getHttpServer())
        .get('/health/measurements')
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].userId).toBe(owner.id);
      expect(response.body.nextCursor).toBeNull();
    });

    it('does not return another user’s measurements', async () => {
      await createMeasurement();

      const response = await request(app.getHttpServer())
        .get('/health/measurements')
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.data).toEqual([]);
      expect(response.body.nextCursor).toBeNull();
    });

    it('filters measurements by type', async () => {
      await createMeasurement({
        type: MeasurementType.WEIGHT,
        unit: 'kg',
      });

      await createMeasurement({
        type: MeasurementType.HEART_RATE,
        value: 72,
        unit: 'bpm',
      });

      const response = await request(app.getHttpServer())
        .get('/health/measurements')
        .query({ type: MeasurementType.HEART_RATE })
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].type).toBe(
        MeasurementType.HEART_RATE,
      );
    });

    it('filters measurements by date range', async () => {
      await createMeasurement({
        measuredAt: '2026-01-05T10:00:00.000Z',
      });

      await createMeasurement({
        measuredAt: '2026-01-15T10:00:00.000Z',
      });

      await createMeasurement({
        measuredAt: '2026-02-15T10:00:00.000Z',
      });

      const response = await request(app.getHttpServer())
        .get('/health/measurements')
        .query({
          from: '2026-01-10T00:00:00.000Z',
          to: '2026-01-31T23:59:59.999Z',
        })
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].measuredAt).toBe(
        '2026-01-15T10:00:00.000Z',
      );
    });

    it('rejects an invalid date range', async () => {
      await request(app.getHttpServer())
        .get('/health/measurements')
        .query({
          from: '2026-02-01T00:00:00.000Z',
          to: '2026-01-01T00:00:00.000Z',
        })
        .set(authorization(owner.accessToken))
        .expect(400);
    });

    it('supports cursor pagination', async () => {
      await createMeasurement({
        measuredAt: '2026-01-10T10:00:00.000Z',
      });

      await createMeasurement({
        measuredAt: '2026-01-11T10:00:00.000Z',
      });

      await createMeasurement({
        measuredAt: '2026-01-12T10:00:00.000Z',
      });

      const firstPage = await request(app.getHttpServer())
        .get('/health/measurements')
        .query({ limit: 2 })
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(firstPage.body.data).toHaveLength(2);
      expect(firstPage.body.nextCursor).toEqual(expect.any(String));

      const secondPage = await request(app.getHttpServer())
        .get('/health/measurements')
        .query({
          limit: 2,
          cursor: firstPage.body.nextCursor,
        })
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(secondPage.body.data).toHaveLength(1);
      expect(secondPage.body.nextCursor).toBeNull();

      const firstIds = firstPage.body.data.map(
        (item: MeasurementResponse) => item.id,
      );

      const secondIds = secondPage.body.data.map(
        (item: MeasurementResponse) => item.id,
      );

      expect(firstIds).not.toContain(secondIds[0]);
    });

    it('rejects an invalid pagination cursor', async () => {
      await createMeasurement();

      await request(app.getHttpServer())
        .get('/health/measurements')
        .query({ cursor: 'nonexistent-measurement-id' })
        .set(authorization(owner.accessToken))
        .expect(400);
    });

    it('rejects invalid pagination limits', async () => {
      await request(app.getHttpServer())
        .get('/health/measurements')
        .query({ limit: 101 })
        .set(authorization(owner.accessToken))
        .expect(400);
    });

    it('rejects unauthenticated requests', async () => {
      await request(app.getHttpServer())
        .get('/health/measurements')
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // SHARED COLLECTION ACCESS
  // ---------------------------------------------------------

  describe('GET /health/measurements/shared/:ownerId', () => {
    it('allows a clinician with active MEASUREMENTS permission', async () => {
      await createMeasurement();
      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(`/health/measurements/shared/${owner.id}`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].userId).toBe(owner.id);
      expect(response.body.data[0].type).toBe(
        MeasurementType.WEIGHT,
      );

      const auditEvents = await getAuditEvents(owner.id);

      expect(
        auditEvents.some(
          (audit) =>
            audit.action === AuditAction.ACCESS_GRANTED &&
            audit.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('denies a clinician without a sharing permission', async () => {
      await createMeasurement();

      await request(app.getHttpServer())
        .get(`/health/measurements/shared/${owner.id}`)
        .set(authorization(doctor.accessToken))
        .expect(403);
    });

    it('denies a clinician without the MEASUREMENTS scope', async () => {
      await createMeasurement();

      await createClinicalCarePermission({
        scopes: ['LAB_RESULTS'],
      });

      await request(app.getHttpServer())
        .get(`/health/measurements/shared/${owner.id}`)
        .set(authorization(doctor.accessToken))
        .expect(403);
    });

    it('denies a clinician with an expired permission', async () => {
      await createMeasurement();

      await createClinicalCarePermission({
        expiresAt: new Date(Date.now() - 60_000),
      });

      await request(app.getHttpServer())
        .get(`/health/measurements/shared/${owner.id}`)
        .set(authorization(doctor.accessToken))
        .expect(403);
    });
  });

  // ---------------------------------------------------------
  // READ ONE
  // ---------------------------------------------------------

  describe('GET /health/measurements/:id', () => {
    it('allows the owner to read their measurement', async () => {
      const measurement = await createMeasurement();

      const response = await request(app.getHttpServer())
        .get(`/health/measurements/${measurement.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.id).toBe(measurement.id);
      expect(response.body.userId).toBe(owner.id);
    });

    it('denies another user without a sharing permission', async () => {
      const measurement = await createMeasurement();

      await request(app.getHttpServer())
        .get(`/health/measurements/${measurement.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('allows a clinician with active MEASUREMENTS permission', async () => {
      const measurement = await createMeasurement();

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(`/health/measurements/${measurement.id}`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.id).toBe(measurement.id);
      expect(response.body.userId).toBe(owner.id);
    });

    it('denies a clinician without MEASUREMENTS scope', async () => {
      const measurement = await createMeasurement();

      await createClinicalCarePermission({
        scopes: ['MEDICATIONS'],
      });

      await request(app.getHttpServer())
        .get(`/health/measurements/${measurement.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('denies a clinician with an expired permission', async () => {
      const measurement = await createMeasurement();

      await createClinicalCarePermission({
        expiresAt: new Date(Date.now() - 60_000),
      });

      await request(app.getHttpServer())
        .get(`/health/measurements/${measurement.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('does not disclose whether an inaccessible measurement exists', async () => {
      const measurement = await createMeasurement();

      const inaccessible = await request(app.getHttpServer())
        .get(`/health/measurements/${measurement.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const missing = await request(app.getHttpServer())
        .get('/health/measurements/nonexistent-measurement-id')
        .set(authorization(doctor.accessToken))
        .expect(404);

      expect(inaccessible.body.message).toBe(missing.body.message);
    });
  });

  // ---------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------

  describe('PATCH /health/measurements/:id', () => {
    it('allows the owner to update their measurement', async () => {
      const measurement = await createMeasurement();

      const response = await request(app.getHttpServer())
        .patch(`/health/measurements/${measurement.id}`)
        .set(authorization(owner.accessToken))
        .send({
          value: 65.5,
          measuredAt: '2026-01-11T10:00:00.000Z',
        })
        .expect(200);

      expect(Number(response.body.value)).toBe(65.5);

      const stored = await prisma.measurement.findUnique({
        where: { id: measurement.id },
      });

      expect(stored?.value.toString()).toBe('65.5');

      const auditEvents = await getAuditEvents(measurement.id);

      expect(
        auditEvents.some(
          (audit) => audit.action === AuditAction.UPDATE,
        ),
      ).toBe(true);
    });

    it('allows the owner to update a compatible type and unit', async () => {
      const measurement = await createMeasurement();

      const response = await request(app.getHttpServer())
        .patch(`/health/measurements/${measurement.id}`)
        .set(authorization(owner.accessToken))
        .send({
          type: MeasurementType.HEIGHT,
          value: 165,
          unit: 'cm',
        })
        .expect(200);

      expect(response.body.type).toBe(
        MeasurementType.HEIGHT,
      );
      expect(response.body.unit).toBe('cm');
    });

    it('rejects an incompatible unit during update', async () => {
      const measurement = await createMeasurement();

      await request(app.getHttpServer())
        .patch(`/health/measurements/${measurement.id}`)
        .set(authorization(owner.accessToken))
        .send({
          unit: 'cm',
        })
        .expect(400);

      const stored = await prisma.measurement.findUnique({
        where: { id: measurement.id },
      });

      expect(stored?.unit).toBe('kg');
    });

    it('rejects an empty update', async () => {
      const measurement = await createMeasurement();

      await request(app.getHttpServer())
        .patch(`/health/measurements/${measurement.id}`)
        .set(authorization(owner.accessToken))
        .send({})
        .expect(400);
    });

    it('allows the owner to clear metadata', async () => {
      const measurement = await createMeasurement({
        metadata: { context: 'morning' },
      });

      const response = await request(app.getHttpServer())
        .patch(`/health/measurements/${measurement.id}`)
        .set(authorization(owner.accessToken))
        .send({ metadata: null })
        .expect(200);

      const stored = await prisma.measurement.findUnique({
        where: { id: measurement.id },
      });

      expect(stored?.metadata).toBeNull();
      expect(response.body.metadata).toBeNull();
    });

    it('does not allow a clinician to update a measurement', async () => {
      const measurement = await createMeasurement();

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .patch(`/health/measurements/${measurement.id}`)
        .set(authorization(doctor.accessToken))
        .send({ value: 90 })
        .expect(404);

      const stored = await prisma.measurement.findUnique({
        where: { id: measurement.id },
      });

      expect(stored?.value.toString()).toBe('64.25');
    });

    it('rejects attempts to change ownership or provenance', async () => {
      const measurement = await createMeasurement();

      await request(app.getHttpServer())
        .patch(`/health/measurements/${measurement.id}`)
        .set(authorization(owner.accessToken))
        .send({
          value: 65,
          userId: doctor.id,
          source: 'CLINICIAN_ENTERED',
          verification: 'CLINICIAN_CONFIRMED',
        })
        .expect(400);

      const stored = await prisma.measurement.findUnique({
        where: { id: measurement.id },
      });

      expect(stored?.userId).toBe(owner.id);
      expect(stored?.source).toBe('USER_ENTERED');
      expect(stored?.verification).toBe('UNVERIFIED');
    });
  });

  // ---------------------------------------------------------
  // DELETE
  // ---------------------------------------------------------

  describe('DELETE /health/measurements/:id', () => {
    it('allows the owner to delete their measurement', async () => {
      const measurement = await createMeasurement();

      const response = await request(app.getHttpServer())
        .delete(`/health/measurements/${measurement.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toEqual({
        id: measurement.id,
        deleted: true,
      });

      const stored = await prisma.measurement.findUnique({
        where: { id: measurement.id },
      });

      expect(stored).toBeNull();

      const auditEvents = await getAuditEvents(measurement.id);

      expect(
        auditEvents.some(
          (audit) => audit.action === AuditAction.DELETE,
        ),
      ).toBe(true);
    });

    it('does not allow a clinician to delete a measurement', async () => {
      const measurement = await createMeasurement();

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .delete(`/health/measurements/${measurement.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const stored = await prisma.measurement.findUnique({
        where: { id: measurement.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);
    });
  });

  // ---------------------------------------------------------
  // AUDIT PRIVACY
  // ---------------------------------------------------------

  // ---------------------------------------------------------
  // BLOOD PRESSURE (one reading, two components; ADR-044)
  // ---------------------------------------------------------

  describe('Blood-pressure pairs', () => {
    interface BloodPressureResponse {
      pairingId: string;
      measuredAt: string;
      unit: string;
      revision: number;
      systolic: MeasurementResponse & { pairingId: string; revision: number };
      diastolic: MeasurementResponse & { pairingId: string; revision: number };
    }

    async function createPair(
      overrides: Record<string, unknown> = {},
    ): Promise<BloodPressureResponse> {
      const response = await request(app.getHttpServer())
        .post('/health/measurements/blood-pressure')
        .set(authorization(owner.accessToken))
        .send({
          systolic: 120,
          diastolic: 80,
          unit: 'mmHg',
          measuredAt: '2026-01-10T08:00:00.000Z',
          ...overrides,
        })
        .expect(201);

      return response.body as BloodPressureResponse;
    }

    async function storedPair(pairingId: string) {
      return prisma.measurement.findMany({
        where: { pairingId },
        orderBy: { type: 'asc' },
      });
    }

    it('records both components atomically under one pairing', async () => {
      const pair = await createPair();

      expect(pair.pairingId).toMatch(/^bp_/);
      expect(pair.revision).toBe(1);
      expect(pair.unit).toBe('mmHg');
      expect(pair.systolic).toMatchObject({
        type: MeasurementType.BLOOD_PRESSURE_SYSTOLIC,
        pairingId: pair.pairingId,
        unit: 'mmHg',
        measuredAt: '2026-01-10T08:00:00.000Z',
        revision: 1,
      });
      expect(Number(pair.systolic.value)).toBe(120);
      expect(pair.diastolic).toMatchObject({
        type: MeasurementType.BLOOD_PRESSURE_DIASTOLIC,
        pairingId: pair.pairingId,
        measuredAt: '2026-01-10T08:00:00.000Z',
      });
      expect(Number(pair.diastolic.value)).toBe(80);
      expect((pair.systolic as unknown as { provenance: { informationClass: string } }).provenance.informationClass).toBe('USER_REPORTED');

      const rows = await storedPair(pair.pairingId);
      expect(rows).toHaveLength(2);
      expect(new Set(rows.map((row) => row.userId))).toEqual(new Set([owner.id]));
    });

    it('rejects implausible, incomplete or mis-united readings and stores nothing', async () => {
      const invalid: Array<Record<string, unknown>> = [
        { systolic: 80, diastolic: 80 },
        { systolic: 70, diastolic: 90 },
        { systolic: undefined },
        { diastolic: undefined },
        { unit: 'kPa' },
        { systolic: 0 },
      ];

      for (const body of invalid) {
        await request(app.getHttpServer())
          .post('/health/measurements/blood-pressure')
          .set(authorization(owner.accessToken))
          .send({
            systolic: 120,
            diastolic: 80,
            unit: 'mmHg',
            measuredAt: '2026-01-10T08:00:00.000Z',
            ...body,
          })
          .expect(400);
      }

      expect(await prisma.measurement.count({ where: { userId: owner.id } })).toBe(0);
    });

    it('refuses to correct or delete one component through the generic routes', async () => {
      const pair = await createPair();

      await request(app.getHttpServer())
        .patch(`/health/measurements/${pair.systolic.id}`)
        .set(authorization(owner.accessToken))
        .send({ value: 150 })
        .expect(400);

      await request(app.getHttpServer())
        .delete(`/health/measurements/${pair.diastolic.id}`)
        .set(authorization(owner.accessToken))
        .expect(400);

      const rows = await storedPair(pair.pairingId);
      expect(rows.map((row) => Number(row.value))).toEqual([120, 80]);
      expect(rows.every((row) => row.revision === 1)).toBe(true);
    });

    it('refuses to turn a single-component measurement into a blood-pressure component', async () => {
      const weight = await createMeasurement();

      await request(app.getHttpServer())
        .patch(`/health/measurements/${weight.id}`)
        .set(authorization(owner.accessToken))
        .send({ type: MeasurementType.BLOOD_PRESSURE_SYSTOLIC, unit: 'mmHg' })
        .expect(400);

      const stored = await prisma.measurement.findUniqueOrThrow({ where: { id: weight.id } });
      expect(stored.type).toBe(MeasurementType.WEIGHT);
    });

    it('corrects the reading as a whole and keeps each component history', async () => {
      const pair = await createPair();

      const corrected = await request(app.getHttpServer())
        .patch(`/health/measurements/blood-pressure/${pair.pairingId}`)
        .set(authorization(owner.accessToken))
        .send({
          systolic: 135,
          expectedRevision: 1,
          revisionReason: 'USER_CORRECTION',
          revisionNote: 'Misread the monitor',
        })
        .expect(200);

      expect(corrected.body.revision).toBe(2);
      expect(Number(corrected.body.systolic.value)).toBe(135);
      expect(corrected.body.systolic.revision).toBe(2);
      expect(Number(corrected.body.diastolic.value)).toBe(80);
      expect(corrected.body.diastolic.revision).toBe(1);

      const [systolicRevision] = await prisma.recordRevision.findMany({
        where: { recordTable: 'Measurement', recordId: pair.systolic.id },
      });
      expect(systolicRevision).toMatchObject({
        revision: 1,
        actorKind: 'PATIENT',
        actorId: owner.id,
        reasonCode: 'USER_CORRECTION',
        note: 'Misread the monitor',
      });
      expect(Number((systolicRevision.snapshot as { value: unknown }).value)).toBe(120);
      expect(
        await prisma.recordRevision.count({
          where: { recordTable: 'Measurement', recordId: pair.diastolic.id },
        }),
      ).toBe(0);

      // Time belongs to the whole reading: both components move together.
      const moved = await request(app.getHttpServer())
        .patch(`/health/measurements/blood-pressure/${pair.pairingId}`)
        .set(authorization(owner.accessToken))
        .send({ measuredAt: '2026-01-10T09:30:00.000Z', expectedRevision: 2 })
        .expect(200);

      expect(moved.body.revision).toBe(4);
      expect(moved.body.measuredAt).toBe('2026-01-10T09:30:00.000Z');

      const rows = await storedPair(pair.pairingId);
      expect(rows.map((row) => row.measuredAt!.toISOString())).toEqual([
        '2026-01-10T09:30:00.000Z',
        '2026-01-10T09:30:00.000Z',
      ]);
      expect(
        await prisma.recordRevision.findMany({
          where: { recordId: { in: rows.map((row) => row.id) } },
          select: { reasonCode: true },
        }),
      ).toEqual(
        expect.arrayContaining([
          { reasonCode: 'USER_CORRECTION' },
          { reasonCode: 'USER_EDIT' },
        ]),
      );
    });

    it('refuses a stale or implausible correction and changes nothing', async () => {
      const pair = await createPair();

      const stale = await request(app.getHttpServer())
        .patch(`/health/measurements/blood-pressure/${pair.pairingId}`)
        .set(authorization(owner.accessToken))
        .send({ diastolic: 85, expectedRevision: 2 })
        .expect(409);
      expect(stale.body).toMatchObject({ statusCode: 409, error: 'REVISION_CONFLICT' });

      await request(app.getHttpServer())
        .patch(`/health/measurements/blood-pressure/${pair.pairingId}`)
        .set(authorization(owner.accessToken))
        .send({ diastolic: 125 })
        .expect(400);

      await request(app.getHttpServer())
        .patch(`/health/measurements/blood-pressure/${pair.pairingId}`)
        .set(authorization(owner.accessToken))
        .send({})
        .expect(400);

      const rows = await storedPair(pair.pairingId);
      expect(rows.map((row) => Number(row.value))).toEqual([120, 80]);
      expect(await prisma.recordRevision.count({ where: { recordId: { in: rows.map((row) => row.id) } } })).toBe(0);
    });

    it('lets an authorised clinician read the pair but never change it', async () => {
      const pair = await createPair();

      await request(app.getHttpServer())
        .get(`/health/measurements/blood-pressure/${pair.pairingId}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      await createClinicalCarePermission();

      const read = await request(app.getHttpServer())
        .get(`/health/measurements/blood-pressure/${pair.pairingId}`)
        .set(authorization(doctor.accessToken))
        .expect(200);
      expect(read.body.pairingId).toBe(pair.pairingId);

      await request(app.getHttpServer())
        .patch(`/health/measurements/blood-pressure/${pair.pairingId}`)
        .set(authorization(doctor.accessToken))
        .send({ systolic: 150 })
        .expect(404);

      await request(app.getHttpServer())
        .delete(`/health/measurements/blood-pressure/${pair.pairingId}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      expect(await storedPair(pair.pairingId)).toHaveLength(2);
    });

    it('does not distinguish an unknown pairing from an inaccessible one', async () => {
      const unknown = await request(app.getHttpServer())
        .get('/health/measurements/blood-pressure/bp_00000000-0000-4000-8000-000000000000')
        .set(authorization(owner.accessToken))
        .expect(404);

      const pair = await createPair();
      const hidden = await request(app.getHttpServer())
        .get(`/health/measurements/blood-pressure/${pair.pairingId}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      expect(hidden.body.message).toBe(unknown.body.message);
    });

    it('deletes both components and their history, keeping content-free audit events', async () => {
      const pair = await createPair();

      await request(app.getHttpServer())
        .patch(`/health/measurements/blood-pressure/${pair.pairingId}`)
        .set(authorization(owner.accessToken))
        .send({ systolic: 130, diastolic: 85 })
        .expect(200);

      const ids = [pair.systolic.id, pair.diastolic.id];
      expect(await prisma.recordRevision.count({ where: { recordId: { in: ids } } })).toBe(2);

      await request(app.getHttpServer())
        .delete(`/health/measurements/blood-pressure/${pair.pairingId}`)
        .set(authorization(owner.accessToken))
        .expect(200, { pairingId: pair.pairingId, deleted: true });

      expect(await storedPair(pair.pairingId)).toHaveLength(0);
      expect(await prisma.recordRevision.count({ where: { recordId: { in: ids } } })).toBe(0);

      for (const id of ids) {
        const events = await getAuditEvents(id);
        const deletion = events.find((event) => event.action === AuditAction.DELETE);
        expect(deletion?.metadata).toEqual({ operation: 'blood_pressure_deleted' });

        const serialized = JSON.stringify(events.map((event) => event.metadata));
        expect(serialized).not.toMatch(/\b(120|80|130|85)\b/);
        expect(serialized).not.toContain('mmHg');
        expect(serialized).not.toContain(pair.pairingId);
      }
    });
  });

  describe('Audit privacy', () => {
    it('does not store health values, units or metadata values in audit records', async () => {
      const measurement = await createMeasurement({
        value: 64.25,
        unit: 'kg',
        metadata: {
          privateDetail: 'Sensitive measurement context',
        },
      });

      const auditEvents = await getAuditEvents(measurement.id);

      const serialized = JSON.stringify(
        auditEvents.map((audit) => audit.metadata),
      );

      expect(serialized).not.toContain('64.25');
      expect(serialized).not.toContain('kg');
      expect(serialized).not.toContain(
        'Sensitive measurement context',
      );
    });
  });
});
