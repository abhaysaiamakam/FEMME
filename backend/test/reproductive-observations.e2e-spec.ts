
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
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';

interface TestUser {
  id: string;
  email: string;
  accessToken: string;
}

const BASE_OBSERVATION = {
  type: 'BASAL_BODY_TEMPERATURE',
  observedOn: '2026-01-10',
  numericValue: 36.5,
  temperatureUnit: 'CELSIUS',
  measurementMethod: 'ORAL',
};

describe('Reproductive Observations PostgreSQL E2E', () => {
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
      .set('User-Agent', `FEMME-Reproductive-Observations-${label}`)
      .send(account)
      .expect(200);

    const user = await prisma.user.findUnique({
      where: { email: account.email },
      select: { id: true, email: true },
    });

    expect(user).not.toBeNull();
    expect(loginResponse.body.accessToken).toEqual(expect.any(String));

    return {
      id: user!.id,
      email: user!.email,
      accessToken: loginResponse.body.accessToken,
    };
  }

  async function createObservation(
    overrides: Record<string, unknown> = {},
  ) {
    const response = await request(app.getHttpServer())
      .post('/health/reproductive-observations')
      .set(authorization(owner.accessToken))
      .send({
        ...BASE_OBSERVATION,
        ...overrides,
      })
      .expect(201);

    return response.body;
  }

  async function createCycleRecord(userId = owner.id) {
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

  async function getAuditEvents(resourceId: string) {
    return prisma.auditEvent.findMany({
      where: { resourceId },
      orderBy: { occurredAt: 'asc' },
    });
  }

  async function cleanupRecords() {
    if (!prisma || !owner || !doctor) return;

    // The CycleRecord relation uses onDelete: Restrict.
    // Delete observations before their linked cycle records.
    await prisma.reproductiveObservation.deleteMany({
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

  describe('POST /health/reproductive-observations', () => {
    it('creates a BBT observation with backend-controlled provenance', async () => {
      const response = await request(app.getHttpServer())
        .post('/health/reproductive-observations')
        .set(authorization(owner.accessToken))
        .send({
          ...BASE_OBSERVATION,
          notes: 'Morning temperature observation',
        })
        .expect(201);

      expect(response.body).toMatchObject({
        userId: owner.id,
        type: 'BASAL_BODY_TEMPERATURE',
        observedOn: '2026-01-10',
        numericValue: '36.5',
        temperatureUnit: 'CELSIUS',
        measurementMethod: 'ORAL',
        source: 'USER_ENTERED',
        verification: 'UNVERIFIED',
      });

      expect(response.body.id).toEqual(expect.any(String));

      const stored = await prisma.reproductiveObservation.findUnique({
        where: { id: response.body.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);
      expect(stored?.numericValue?.toString()).toBe('36.5');

      const events = await getAuditEvents(response.body.id);

      expect(events.map((event) => event.action)).toContain(
        AuditAction.CREATE,
      );

      expect(events.map((event) => event.action)).toContain(
        AuditAction.ACCESS_GRANTED,
      );
    });

    it('supports every registered observation category', async () => {
      const cases = [
        {
          type: 'BASAL_BODY_TEMPERATURE',
          numericValue: 36.5,
          temperatureUnit: 'CELSIUS',
          measurementMethod: 'ORAL',
        },
        {
          type: 'CERVICAL_MUCUS',
          valueCode: 'EGG_WHITE',
        },
        {
          type: 'CERVICAL_OBSERVATION',
          details: {
            position: 'HIGH',
            firmness: 'SOFT',
            openness: 'OPEN',
          },
        },
        {
          type: 'OVULATION_TEST',
          valueCode: 'POSITIVE',
        },
        {
          type: 'SPOTTING',
          valueCode: 'LIGHT',
        },
        {
          type: 'INTERMENSTRUAL_BLEEDING',
          valueCode: 'MODERATE',
        },
        {
          type: 'FERTILITY_INDICATOR',
          valueCode: 'PRESENT',
        },
        {
          type: 'OTHER',
          notes: 'Other reproductive observation',
        },
      ];

      for (const [index, payload] of cases.entries()) {
        const response = await request(app.getHttpServer())
          .post('/health/reproductive-observations')
          .set(authorization(owner.accessToken))
          .send({
            observedOn: `2026-01-${String(index + 1).padStart(2, '0')}`,
            ...payload,
          })
          .expect(201);

        expect(response.body.type).toBe(payload.type);
      }
    });

    it('rejects BBT without a numeric value', async () => {
      await request(app.getHttpServer())
        .post('/health/reproductive-observations')
        .set(authorization(owner.accessToken))
        .send({
          type: 'BASAL_BODY_TEMPERATURE',
          observedOn: '2026-01-10',
          temperatureUnit: 'CELSIUS',
          measurementMethod: 'ORAL',
        })
        .expect(400);
    });

    it('rejects invalid calendar dates', async () => {
      await request(app.getHttpServer())
        .post('/health/reproductive-observations')
        .set(authorization(owner.accessToken))
        .send({
          ...BASE_OBSERVATION,
          observedOn: '2026-02-29',
        })
        .expect(400);
    });

    it('rejects timestamp-formatted observedOn dates', async () => {
      await request(app.getHttpServer())
        .post('/health/reproductive-observations')
        .set(authorization(owner.accessToken))
        .send({
          ...BASE_OBSERVATION,
          observedOn: '2026-01-10T00:00:00.000Z',
        })
        .expect(400);
    });

    it('rejects an invalid timezone offset', async () => {
      await request(app.getHttpServer())
        .post('/health/reproductive-observations')
        .set(authorization(owner.accessToken))
        .send({
          ...BASE_OBSERVATION,
          observedAt: '2026-01-10T08:00:00+14:30',
        })
        .expect(400);
    });

    it('rejects client-supplied ownership and provenance', async () => {
      await request(app.getHttpServer())
        .post('/health/reproductive-observations')
        .set(authorization(owner.accessToken))
        .send({
          ...BASE_OBSERVATION,
          userId: doctor.id,
          source: 'CLINICIAN_ENTERED',
          verification: 'CLINICIAN_CONFIRMED',
        })
        .expect(400);
    });

    it('rejects category-incompatible fields', async () => {
      await request(app.getHttpServer())
        .post('/health/reproductive-observations')
        .set(authorization(owner.accessToken))
        .send({
          type: 'CERVICAL_MUCUS',
          observedOn: '2026-01-10',
          valueCode: 'EGG_WHITE',
          numericValue: 36.5,
        })
        .expect(400);
    });

    it('rejects unauthenticated requests', async () => {
      await request(app.getHttpServer())
        .post('/health/reproductive-observations')
        .send(BASE_OBSERVATION)
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // LIST
  // ---------------------------------------------------------

  describe('GET /health/reproductive-observations', () => {
    it('returns only the authenticated owner’s observations', async () => {
      await createObservation();

      await request(app.getHttpServer())
        .post('/health/reproductive-observations')
        .set(authorization(doctor.accessToken))
        .send({
          ...BASE_OBSERVATION,
          observedOn: '2026-01-11',
        })
        .expect(201);

      const response = await request(app.getHttpServer())
        .get('/health/reproductive-observations')
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].userId).toBe(owner.id);
    });

    it('supports type and date filters', async () => {
      await createObservation();

      await createObservation({
  type: 'CERVICAL_MUCUS',
  valueCode: 'CREAMY',
  numericValue: null,
  temperatureUnit: null,
  measurementMethod: null,
  observedOn: '2026-01-11',
});

      const response = await request(app.getHttpServer())
        .get('/health/reproductive-observations')
        .query({
          type: 'CERVICAL_MUCUS',
          from: '2026-01-11',
          to: '2026-01-11',
        })
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].type).toBe('CERVICAL_MUCUS');
    });

    it('supports signed cursor pagination', async () => {
      await createObservation({ observedOn: '2026-01-10' });
      await createObservation({ observedOn: '2026-01-11' });
      await createObservation({ observedOn: '2026-01-12' });

      const firstPage = await request(app.getHttpServer())
        .get('/health/reproductive-observations')
        .query({ limit: 1 })
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(firstPage.body.data).toHaveLength(1);
      expect(firstPage.body.pageInfo.hasMore).toBe(true);

      const cursor = firstPage.body.pageInfo.nextCursor;

      expect(cursor).toEqual(expect.any(String));

      const secondPage = await request(app.getHttpServer())
        .get('/health/reproductive-observations')
        .query({
          limit: 1,
          cursor,
        })
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(secondPage.body.data).toHaveLength(1);
      expect(secondPage.body.data[0].id).not.toBe(
        firstPage.body.data[0].id,
      );
    });

    it('rejects a tampered cursor', async () => {
      await createObservation({ observedOn: '2026-01-10' });
      await createObservation({ observedOn: '2026-01-11' });

      const firstPage = await request(app.getHttpServer())
        .get('/health/reproductive-observations')
        .query({ limit: 1 })
        .set(authorization(owner.accessToken))
        .expect(200);

      const cursor = firstPage.body.pageInfo.nextCursor as string;
      // Alter a decoded signature byte and re-encode (TD-84). Swapping the last base64url character could change only its
      // unused bits and leave the signature the same bytes, so the test passed or failed by chance.
      const [payload, signature] = cursor.split('.');
      const bytes = Buffer.from(signature, 'base64url');
      const altered = Buffer.from(bytes);
      altered[0] ^= 0x01;
      expect(altered.equals(bytes)).toBe(false);
      const tamperedCursor = `${payload}.${altered.toString('base64url')}`;

      await request(app.getHttpServer())
        .get('/health/reproductive-observations')
        .query({
          limit: 1,
          cursor: tamperedCursor,
        })
        .set(authorization(owner.accessToken))
        .expect(400);
    });

    it('rejects a cursor used with different filters', async () => {
      await createObservation({ observedOn: '2026-01-10' });
      await createObservation({ observedOn: '2026-01-11' });

      const firstPage = await request(app.getHttpServer())
        .get('/health/reproductive-observations')
        .query({ limit: 1 })
        .set(authorization(owner.accessToken))
        .expect(200);

      await request(app.getHttpServer())
        .get('/health/reproductive-observations')
        .query({
          limit: 1,
          cursor: firstPage.body.pageInfo.nextCursor,
          type: 'OVULATION_TEST',
        })
        .set(authorization(owner.accessToken))
        .expect(400);
    });

    it('rejects an inverted date range', async () => {
      await request(app.getHttpServer())
        .get('/health/reproductive-observations')
        .query({
          from: '2026-02-01',
          to: '2026-01-01',
        })
        .set(authorization(owner.accessToken))
        .expect(400);
    });
  });

  // ---------------------------------------------------------
  // READ
  // ---------------------------------------------------------

  describe('GET /health/reproductive-observations/:id', () => {
    it('allows the owner to read an observation', async () => {
      const observation = await createObservation();

      const response = await request(app.getHttpServer())
        .get(`/health/reproductive-observations/${observation.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.id).toBe(observation.id);
      expect(response.body.userId).toBe(owner.id);
    });

    it('denies another user without a sharing permission', async () => {
      const observation = await createObservation();

      await request(app.getHttpServer())
        .get(`/health/reproductive-observations/${observation.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('allows a clinician with active REPRODUCTIVE_HEALTH permission', async () => {
      const observation = await createObservation();
      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(`/health/reproductive-observations/${observation.id}`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.id).toBe(observation.id);
      expect(response.body.userId).toBe(owner.id);
    });

    it('denies a clinician without the required scope', async () => {
      const observation = await createObservation();

      await createClinicalCarePermission({
        scopes: ['MEASUREMENTS'],
      });

      await request(app.getHttpServer())
        .get(`/health/reproductive-observations/${observation.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });
  });

  // ---------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------

  describe('PATCH /health/reproductive-observations/:id', () => {
    it('allows the owner to update an observation', async () => {
      const observation = await createObservation();

      const response = await request(app.getHttpServer())
        .patch(`/health/reproductive-observations/${observation.id}`)
        .set(authorization(owner.accessToken))
        .send({
          numericValue: 36.7,
          observedOn: '2026-01-11',
        })
        .expect(200);

      expect(response.body.numericValue).toBe('36.7');
      expect(response.body.observedOn).toBe('2026-01-11');

      const events = await getAuditEvents(observation.id);

      expect(events.some((event) => event.action === AuditAction.UPDATE))
        .toBe(true);
    });

    it('validates the complete merged observation after an update', async () => {
      const observation = await createObservation();

      await request(app.getHttpServer())
        .patch(`/health/reproductive-observations/${observation.id}`)
        .set(authorization(owner.accessToken))
        .send({
          numericValue: null,
        })
        .expect(400);

      const stored = await prisma.reproductiveObservation.findUnique({
        where: { id: observation.id },
      });

      expect(stored?.numericValue?.toString()).toBe('36.5');
    });

    it('does not allow a clinician to update an observation', async () => {
      const observation = await createObservation();
      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .patch(`/health/reproductive-observations/${observation.id}`)
        .set(authorization(doctor.accessToken))
        .send({
          numericValue: 37,
        })
        .expect(404);

      const stored = await prisma.reproductiveObservation.findUnique({
        where: { id: observation.id },
      });

      expect(stored?.numericValue?.toString()).toBe('36.5');
    });

    it('rejects an empty update', async () => {
      const observation = await createObservation();

      await request(app.getHttpServer())
        .patch(`/health/reproductive-observations/${observation.id}`)
        .set(authorization(owner.accessToken))
        .send({})
        .expect(400);
    });

    it('allows clearing the optional cycle association', async () => {
      const cycle = await createCycleRecord();

      const observation = await createObservation({
        cycleRecordId: cycle.id,
      });

      const response = await request(app.getHttpServer())
        .patch(`/health/reproductive-observations/${observation.id}`)
        .set(authorization(owner.accessToken))
        .send({
          cycleRecordId: null,
        })
        .expect(200);

      expect(response.body.cycleRecordId).toBeNull();
    });

    it('rejects attempts to change type, ownership or provenance', async () => {
      const observation = await createObservation();

      await request(app.getHttpServer())
        .patch(`/health/reproductive-observations/${observation.id}`)
        .set(authorization(owner.accessToken))
        .send({
          type: 'CERVICAL_MUCUS',
          userId: doctor.id,
          source: 'CLINICIAN_ENTERED',
        })
        .expect(400);
    });
  });

  // ---------------------------------------------------------
  // CYCLE ASSOCIATION
  // ---------------------------------------------------------

  describe('Cycle association', () => {
    it('allows linking an observation to the owner’s cycle', async () => {
      const cycle = await createCycleRecord();

      const observation = await createObservation({
        cycleRecordId: cycle.id,
      });

      expect(observation.cycleRecordId).toBe(cycle.id);

      const stored = await prisma.reproductiveObservation.findUnique({
        where: { id: observation.id },
      });

      expect(stored?.cycleRecordId).toBe(cycle.id);
    });

    it('rejects linking an observation to another user’s cycle', async () => {
      const foreignCycle = await createCycleRecord(doctor.id);

      await request(app.getHttpServer())
        .post('/health/reproductive-observations')
        .set(authorization(owner.accessToken))
        .send({
          ...BASE_OBSERVATION,
          cycleRecordId: foreignCycle.id,
        })
        .expect(404);
    });
  });

  // ---------------------------------------------------------
  // DELETE
  // ---------------------------------------------------------

  describe('DELETE /health/reproductive-observations/:id', () => {
    it('allows the owner to delete an observation', async () => {
      const observation = await createObservation();

      const response = await request(app.getHttpServer())
        .delete(`/health/reproductive-observations/${observation.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toEqual({
        id: observation.id,
        deleted: true,
      });

      const stored = await prisma.reproductiveObservation.findUnique({
        where: { id: observation.id },
      });

      expect(stored).toBeNull();

      const events = await getAuditEvents(observation.id);

      expect(events.some((event) => event.action === AuditAction.DELETE))
        .toBe(true);
    });

    it('does not allow a clinician to delete an observation', async () => {
      const observation = await createObservation();
      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .delete(`/health/reproductive-observations/${observation.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const stored = await prisma.reproductiveObservation.findUnique({
        where: { id: observation.id },
      });

      expect(stored).not.toBeNull();
    });
  });

  // ---------------------------------------------------------
  // AUDIT PRIVACY
  // ---------------------------------------------------------

  describe('Audit privacy', () => {
    it('does not store observation values or notes in audit metadata', async () => {
      const sensitiveNote = 'Private reproductive health observation';
      const sensitiveValue = 36.5;

      const observation = await createObservation({
        notes: sensitiveNote,
        numericValue: sensitiveValue,
      });

      const events = await getAuditEvents(observation.id);

      const auditMetadata = JSON.stringify(
        events.map((event) => event.metadata),
      );

      expect(auditMetadata).not.toContain(sensitiveNote);
      expect(auditMetadata).not.toContain(String(sensitiveValue));
      expect(auditMetadata).toContain('numericValue');
      expect(auditMetadata).toContain('observedOn');
    });
  });
});
