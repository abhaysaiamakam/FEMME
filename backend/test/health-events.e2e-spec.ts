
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
  ConditionStatus,
  HealthEventType,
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

interface HealthEventResponse {
  id: string;
  userId: string;
  conditionId: string | null;
  type: HealthEventType;
  title: string;
  description: string | null;
  occurredAt: string;
  source: string;
  verification: string;
  metadata: unknown;
}

describe('Health Events PostgreSQL E2E', () => {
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
      .set('User-Agent', `FEMME-Health-Events-${label}`)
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

  async function createCondition(userId: string) {
    return prisma.medicalCondition.create({
      data: {
        ...WORKFLOW_PROVENANCE.patientStructuredEntry,
        userId,
        name: 'E2E linked condition',
        status: ConditionStatus.UNDER_INVESTIGATION,
      },
    });
  }

  async function createEvent(
    title = 'Headache episode',
    overrides: Record<string, unknown> = {},
  ): Promise<HealthEventResponse> {
    const response = await request(app.getHttpServer())
      .post('/health/events')
      .set(authorization(owner.accessToken))
      .send({
        type: HealthEventType.SYMPTOM,
        title,
        occurredAt: '2026-01-10T10:00:00.000Z',
        ...overrides,
      })
      .expect(201);

    return response.body as HealthEventResponse;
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
        scopes: overrides.scopes ?? ['HEALTH_TIMELINE'],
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
    await prisma.healthEvent.deleteMany({
      where: {
        userId: { in: [owner.id, doctor.id] },
      },
    });

    await prisma.medicalCondition.deleteMany({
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
    await prisma.healthEvent.deleteMany({
      where: {
        userId: { in: [owner.id, doctor.id] },
      },
    });

    await prisma.medicalCondition.deleteMany({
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

  describe('POST /health/events', () => {
    it('creates an event for the authenticated owner', async () => {
      const response = await request(app.getHttpServer())
        .post('/health/events')
        .set(authorization(owner.accessToken))
        .send({
          type: HealthEventType.SYMPTOM,
          title: 'Headache episode',
          description: 'Patient-entered symptom history',
          occurredAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(201);

      expect(response.body).toMatchObject({
        userId: owner.id,
        type: HealthEventType.SYMPTOM,
        title: 'Headache episode',
        description: 'Patient-entered symptom history',
      });

      const stored = await prisma.healthEvent.findUnique({
        where: { id: response.body.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);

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

    it('supports all registered health event types', async () => {
      const types = Object.values(HealthEventType);

      for (const type of types) {
        const event = await createEvent(`${type} event`, { type });

        expect(event.type).toBe(type);
      }
    });

    it('creates an event linked to the owner’s condition', async () => {
      const condition = await createCondition(owner.id);

      const event = await createEvent('PCOS assessment', {
        type: HealthEventType.DIAGNOSIS,
        conditionId: condition.id,
      });

      expect(event.conditionId).toBe(condition.id);
    });

    it('rejects a condition belonging to another user', async () => {
      const doctorCondition = await createCondition(doctor.id);

      await request(app.getHttpServer())
        .post('/health/events')
        .set(authorization(owner.accessToken))
        .send({
          type: HealthEventType.SYMPTOM,
          title: 'Unauthorized condition link',
          occurredAt: '2026-01-10T10:00:00.000Z',
          conditionId: doctorCondition.id,
        })
        .expect(400);

      expect(
        await prisma.healthEvent.count({
          where: { userId: owner.id },
        }),
      ).toBe(0);
    });

    it('rejects a nonexistent condition ID', async () => {
      await request(app.getHttpServer())
        .post('/health/events')
        .set(authorization(owner.accessToken))
        .send({
          type: HealthEventType.SYMPTOM,
          title: 'Invalid condition reference',
          occurredAt: '2026-01-10T10:00:00.000Z',
          conditionId: 'nonexistent-condition-id',
        })
        .expect(400);
    });

    it('rejects client-supplied owner and provenance fields', async () => {
      await request(app.getHttpServer())
        .post('/health/events')
        .set(authorization(owner.accessToken))
        .send({
          type: HealthEventType.DIAGNOSIS,
          title: 'PCOS',
          occurredAt: '2026-01-10T10:00:00.000Z',
          userId: doctor.id,
          source: 'CLINICIAN_ENTERED',
          verification: 'CLINICIAN_CONFIRMED',
        })
        .expect(400);
    });

    it('rejects unauthenticated requests', async () => {
      await request(app.getHttpServer())
        .post('/health/events')
        .send({
          type: HealthEventType.SYMPTOM,
          title: 'Headache',
          occurredAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(401);
    });

    it('rejects invalid event types', async () => {
      await request(app.getHttpServer())
        .post('/health/events')
        .set(authorization(owner.accessToken))
        .send({
          type: 'INVALID_EVENT_TYPE',
          title: 'Invalid event',
          occurredAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(400);
    });

    it('rejects oversized metadata', async () => {
      await request(app.getHttpServer())
        .post('/health/events')
        .set(authorization(owner.accessToken))
        .send({
          type: HealthEventType.OTHER,
          title: 'Oversized metadata',
          occurredAt: '2026-01-10T10:00:00.000Z',
          metadata: {
            content: 'x'.repeat(17_000),
          },
        })
        .expect(400);
    });
  });

  // ---------------------------------------------------------
  // LIST
  // ---------------------------------------------------------

  describe('GET /health/events', () => {
    it('returns only the authenticated owner’s events', async () => {
      await createEvent('Headache');
      await createEvent('Appointment', {
        type: HealthEventType.APPOINTMENT,
      });

      const response = await request(app.getHttpServer())
        .get('/health/events')
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toHaveLength(2);

      expect(
        response.body.every(
          (event: HealthEventResponse) =>
            event.userId === owner.id,
        ),
      ).toBe(true);
    });

    it('does not return another user’s events', async () => {
      await createEvent('Owner event');

      const response = await request(app.getHttpServer())
        .get('/health/events')
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body).toEqual([]);
    });

    it('rejects unauthenticated requests', async () => {
      await request(app.getHttpServer())
        .get('/health/events')
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // READ
  // ---------------------------------------------------------

  describe('GET /health/events/:id', () => {
    it('allows the owner to read their event', async () => {
      const event = await createEvent();

      const response = await request(app.getHttpServer())
        .get(`/health/events/${event.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.id).toBe(event.id);
      expect(response.body.userId).toBe(owner.id);
    });

    it('denies another user without a sharing permission', async () => {
      const event = await createEvent();

      await request(app.getHttpServer())
        .get(`/health/events/${event.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const auditEvents = await getAuditEvents(event.id);

      expect(
        auditEvents.some(
          (audit) => audit.action === AuditAction.ACCESS_DENIED,
        ),
      ).toBe(true);
    });

    it('allows a healthcare recipient with active HEALTH_TIMELINE permission', async () => {
      const event = await createEvent();

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(`/health/events/${event.id}`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.id).toBe(event.id);
      expect(response.body.userId).toBe(owner.id);

      const auditEvents = await getAuditEvents(event.id);

      expect(
        auditEvents.some(
          (audit) =>
            audit.action === AuditAction.ACCESS_GRANTED &&
            audit.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('denies a recipient without the HEALTH_TIMELINE scope', async () => {
      const event = await createEvent();

      await createClinicalCarePermission({
        scopes: ['CONDITIONS'],
      });

      await request(app.getHttpServer())
        .get(`/health/events/${event.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const auditEvents = await getAuditEvents(event.id);

      expect(
        auditEvents.some(
          (audit) =>
            audit.action === AuditAction.ACCESS_DENIED &&
            audit.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('denies a recipient whose permission has expired', async () => {
      const event = await createEvent();

      await createClinicalCarePermission({
        expiresAt: new Date(Date.now() - 60_000),
      });

      await request(app.getHttpServer())
        .get(`/health/events/${event.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('does not disclose whether an inaccessible event exists', async () => {
      const event = await createEvent();

      const inaccessible = await request(app.getHttpServer())
        .get(`/health/events/${event.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const missing = await request(app.getHttpServer())
        .get('/health/events/nonexistent-event-id')
        .set(authorization(doctor.accessToken))
        .expect(404);

      expect(inaccessible.body.message).toBe(missing.body.message);
    });
  });

  // ---------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------

  describe('PATCH /health/events/:id', () => {
    it('allows the owner to update their event', async () => {
      const event = await createEvent();

      const response = await request(app.getHttpServer())
        .patch(`/health/events/${event.id}`)
        .set(authorization(owner.accessToken))
        .send({
          title: 'Updated headache event',
          description: 'Updated patient-entered description',
        })
        .expect(200);

      expect(response.body.title).toBe('Updated headache event');
      expect(response.body.description).toBe(
        'Updated patient-entered description',
      );

      const auditEvents = await getAuditEvents(event.id);

      expect(
        auditEvents.some(
          (audit) => audit.action === AuditAction.UPDATE,
        ),
      ).toBe(true);
    });

    it('does not allow a healthcare recipient to update an event', async () => {
      const event = await createEvent();

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .patch(`/health/events/${event.id}`)
        .set(authorization(doctor.accessToken))
        .send({
          title: 'Unauthorized modification',
        })
        .expect(404);

      const stored = await prisma.healthEvent.findUnique({
        where: { id: event.id },
      });

      expect(stored?.title).toBe('Headache episode');
    });

    it('rejects an empty update', async () => {
      const event = await createEvent();

      await request(app.getHttpServer())
        .patch(`/health/events/${event.id}`)
        .set(authorization(owner.accessToken))
        .send({})
        .expect(400);
    });

    it('rejects a condition belonging to another user during update', async () => {
      const event = await createEvent();
      const doctorCondition = await createCondition(doctor.id);

      await request(app.getHttpServer())
        .patch(`/health/events/${event.id}`)
        .set(authorization(owner.accessToken))
        .send({
          conditionId: doctorCondition.id,
        })
        .expect(400);

      const stored = await prisma.healthEvent.findUnique({
        where: { id: event.id },
      });

      expect(stored?.conditionId).toBeNull();
    });

    it('allows the owner to detach an existing condition', async () => {
      const condition = await createCondition(owner.id);

      const event = await createEvent('Linked event', {
        conditionId: condition.id,
      });

      const response = await request(app.getHttpServer())
        .patch(`/health/events/${event.id}`)
        .set(authorization(owner.accessToken))
        .send({
          conditionId: null,
        })
        .expect(200);

      expect(response.body.conditionId).toBeNull();
    });

    it('rejects attempts to change ownership or provenance', async () => {
      const event = await createEvent();

      await request(app.getHttpServer())
        .patch(`/health/events/${event.id}`)
        .set(authorization(owner.accessToken))
        .send({
          title: 'Updated title',
          userId: doctor.id,
          source: 'CLINICIAN_ENTERED',
          verification: 'CLINICIAN_CONFIRMED',
        })
        .expect(400);

      const stored = await prisma.healthEvent.findUnique({
        where: { id: event.id },
      });

      expect(stored?.userId).toBe(owner.id);
      expect(stored?.source).toBe('USER_ENTERED');
      expect(stored?.verification).toBe('UNVERIFIED');
    });
  });

  // ---------------------------------------------------------
  // DELETE
  // ---------------------------------------------------------

  describe('DELETE /health/events/:id', () => {
    it('allows the owner to delete their event', async () => {
      const event = await createEvent();

      const response = await request(app.getHttpServer())
        .delete(`/health/events/${event.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toEqual({
        id: event.id,
        deleted: true,
      });

      const stored = await prisma.healthEvent.findUnique({
        where: { id: event.id },
      });

      expect(stored).toBeNull();

      const auditEvents = await getAuditEvents(event.id);

      expect(
        auditEvents.some(
          (audit) => audit.action === AuditAction.DELETE,
        ),
      ).toBe(true);
    });

    it('does not allow a healthcare recipient to delete an event', async () => {
      const event = await createEvent();

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .delete(`/health/events/${event.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const stored = await prisma.healthEvent.findUnique({
        where: { id: event.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);
    });
  });

  // ---------------------------------------------------------
  // AUDIT PRIVACY
  // ---------------------------------------------------------

  describe('Audit privacy', () => {
    it('does not store health descriptions or event metadata in audit records', async () => {
      const event = await createEvent('Sensitive event title', {
        description: 'Sensitive health description',
        metadata: {
          privateDetail: 'Sensitive metadata value',
        },
      });

      const auditEvents = await getAuditEvents(event.id);

      const serialized = JSON.stringify(
        auditEvents.map((audit) => audit.metadata),
      );

      expect(serialized).not.toContain('Sensitive event title');
      expect(serialized).not.toContain('Sensitive health description');
      expect(serialized).not.toContain('Sensitive metadata value');
    });
  });
});
 