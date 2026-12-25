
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
  MedicationFrequencyType,
  MedicationStatus,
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

interface TestMedication {
  id: string;
  userId: string;
  status: MedicationStatus;
}

interface TestSchedule {
  id: string;
  userId: string;
  medicationId: string;
  frequencyType: MedicationFrequencyType;
  timesOfDay: string[];
  daysOfWeek: number[];
  intervalDays: number | null;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  instructions: string | null;
  isActive: boolean;
}

describe('Medication Schedules PostgreSQL E2E', () => {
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

  function schedulePath(medicationId: string) {
    return `/health/medications/${medicationId}/schedules`;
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
      .set('User-Agent', `FEMME-Medication-Schedules-${label}`)
      .send(account)
      .expect(200);

    const accessToken = loginResponse.body.accessToken;

    expect(accessToken).toEqual(expect.any(String));

    const user = await prisma.user.findUnique({
      where: { email: account.email },
      select: {
        id: true,
        email: true,
      },
    });

    expect(user).not.toBeNull();

    return {
      id: user!.id,
      email: user!.email,
      accessToken,
    };
  }

  async function createMedication(
    user: TestUser,
    overrides: Record<string, unknown> = {},
  ): Promise<TestMedication> {
    const response = await request(app.getHttpServer())
      .post('/health/medications')
      .set(authorization(user.accessToken))
      .send({
        name: 'Schedule Test Medication',
        ...overrides,
      })
      .expect(201);

    return response.body as TestMedication;
  }

  async function createSchedule(
    user: TestUser,
    medicationId: string,
    overrides: Record<string, unknown> = {},
  ): Promise<TestSchedule> {
    const response = await request(app.getHttpServer())
      .post(schedulePath(medicationId))
      .set(authorization(user.accessToken))
      .send({
        frequencyType: MedicationFrequencyType.DAILY,
        timesOfDay: ['08:00', '20:00'],
        startsAt: '2026-01-01T08:00:00.000Z',
        timezone: 'Asia/Kolkata',
        ...overrides,
      })
      .expect(201);

    return response.body as TestSchedule;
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
        scopes: overrides.scopes ?? ['MEDICATIONS'],
        purposeKey: 'CLINICAL_CARE',
        purposeDescription: 'Patient-authorized medication schedule review',
        status: overrides.status ?? SharePermissionStatus.ACTIVE,
        grantedAt: new Date(),
        acceptedAt: new Date(),
        expiresAt: overrides.expiresAt ?? null,
      },
    });
  }

  async function getScheduleAuditEvents(scheduleId: string) {
    return prisma.auditEvent.findMany({
      where: {
        resourceId: scheduleId,
        resourceType: 'MEDICATION_SCHEDULE',
      },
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
    await prisma.medication.deleteMany({
      where: {
        userId: {
          in: [owner.id, doctor.id],
        },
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
  });

  afterAll(async () => {
    try {
      if (accounts.length > 0 && prisma) {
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

  describe('POST /health/medications/:medicationId/schedules', () => {
    it('creates and persists a daily schedule', async () => {
      const medication = await createMedication(owner);

      const response = await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.DAILY,
          timesOfDay: ['08:00', '20:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'Asia/Kolkata',
          instructions: 'Take with meals',
        })
        .expect(201);

      expect(response.body).toMatchObject({
        userId: owner.id,
        medicationId: medication.id,
        frequencyType: MedicationFrequencyType.DAILY,
        timesOfDay: ['08:00', '20:00'],
        daysOfWeek: [],
        intervalDays: null,
        timezone: 'Asia/Kolkata',
        instructions: 'Take with meals',
        isActive: true,
      });

      const stored = await prisma.medicationSchedule.findUnique({
        where: { id: response.body.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);
      expect(stored?.medicationId).toBe(medication.id);

      const auditEvents = await getScheduleAuditEvents(response.body.id);

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.CREATE,
      );
    });

    it('accepts a one-time schedule', async () => {
      const medication = await createMedication(owner);

      const schedule = await createSchedule(
        owner,
        medication.id,
        {
          frequencyType: MedicationFrequencyType.ONCE,
          timesOfDay: [],
          startsAt: '2026-01-01T08:30:00.000Z',
        },
      );

      expect(schedule.frequencyType).toBe(
        MedicationFrequencyType.ONCE,
      );
      expect(schedule.timesOfDay).toEqual([]);
    });

    it('accepts a weekly schedule with one weekday', async () => {
      const medication = await createMedication(owner);

      const schedule = await createSchedule(
        owner,
        medication.id,
        {
          frequencyType: MedicationFrequencyType.WEEKLY,
          timesOfDay: ['09:00'],
          daysOfWeek: [1],
        },
      );

      expect(schedule.daysOfWeek).toEqual([1]);
    });

    it('accepts a selected-days schedule', async () => {
      const medication = await createMedication(owner);

      const schedule = await createSchedule(
        owner,
        medication.id,
        {
          frequencyType: MedicationFrequencyType.SELECTED_DAYS,
          timesOfDay: ['08:00'],
          daysOfWeek: [1, 3, 5],
        },
      );

      expect(schedule.daysOfWeek).toEqual([1, 3, 5]);
    });

    it('accepts an every-N-days schedule', async () => {
      const medication = await createMedication(owner);

      const schedule = await createSchedule(
        owner,
        medication.id,
        {
          frequencyType: MedicationFrequencyType.EVERY_N_DAYS,
          timesOfDay: ['08:00'],
          intervalDays: 3,
        },
      );

      expect(schedule.intervalDays).toBe(3);
    });

    it('accepts an as-needed schedule', async () => {
      const medication = await createMedication(owner);

      const schedule = await createSchedule(
        owner,
        medication.id,
        {
          frequencyType: MedicationFrequencyType.AS_NEEDED,
          timesOfDay: [],
        },
      );

      expect(schedule.frequencyType).toBe(
        MedicationFrequencyType.AS_NEEDED,
      );
      expect(schedule.timesOfDay).toEqual([]);
    });

    it('rejects a daily schedule without times', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.DAILY,
          timesOfDay: [],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        })
        .expect(400);
    });

    it('rejects a weekly schedule without a weekday', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.WEEKLY,
          timesOfDay: ['08:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        })
        .expect(400);
    });

    it('rejects a weekly schedule with multiple weekdays', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.WEEKLY,
          timesOfDay: ['08:00'],
          daysOfWeek: [1, 3],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        })
        .expect(400);
    });

    it('rejects selected days without weekdays', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.SELECTED_DAYS,
          timesOfDay: ['08:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        })
        .expect(400);
    });

    it('rejects every-N-days without an interval', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.EVERY_N_DAYS,
          timesOfDay: ['08:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        })
        .expect(400);
    });

    it('rejects an as-needed schedule with fixed times', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.AS_NEEDED,
          timesOfDay: ['08:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        })
        .expect(400);
    });

    it('rejects invalid local time formats', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.DAILY,
          timesOfDay: ['25:90'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        })
        .expect(400);
    });

    it('rejects invalid IANA timezones', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.DAILY,
          timesOfDay: ['08:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'Mars/Olympus_Mons',
        })
        .expect(400);
    });

    it('rejects an end date earlier than the start date', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.DAILY,
          timesOfDay: ['08:00'],
          startsAt: '2026-02-10T00:00:00.000Z',
          endsAt: '2026-02-01T00:00:00.000Z',
          timezone: 'UTC',
        })
        .expect(400);
    });

    it('rejects creating schedules for a paused medication', async () => {
      const medication = await createMedication(owner, {
        status: MedicationStatus.PAUSED,
      });

      await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.DAILY,
          timesOfDay: ['08:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        })
        .expect(400);
    });

    it('rejects a schedule under another user medication', async () => {
      const medication = await createMedication(doctor);

      await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.DAILY,
          timesOfDay: ['08:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        })
        .expect(404);
    });

    it('rejects unauthenticated schedule creation', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .post(schedulePath(medication.id))
        .send({
          frequencyType: MedicationFrequencyType.DAILY,
          timesOfDay: ['08:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        })
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // LIST
  // ---------------------------------------------------------

  describe('GET /health/medications/:medicationId/schedules', () => {
    it("returns schedules for the owner's medication", async () => {
      const medication = await createMedication(owner);

      const created = await createSchedule(
        owner,
        medication.id,
      );

      const response = await request(app.getHttpServer())
        .get(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toHaveLength(1);
      expect(response.body[0].id).toBe(created.id);
    });

    it('returns an empty list when no schedules exist', async () => {
      const medication = await createMedication(owner);

      const response = await request(app.getHttpServer())
        .get(schedulePath(medication.id))
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toEqual([]);
    });

    it('allows a clinician with active MEDICATIONS permission to read schedules', async () => {
      const medication = await createMedication(owner);
      await createSchedule(owner, medication.id);

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(schedulePath(medication.id))
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body).toHaveLength(1);
    });

    it('denies a clinician without the MEDICATIONS scope', async () => {
      const medication = await createMedication(owner);
      await createSchedule(owner, medication.id);

      await createClinicalCarePermission({
        scopes: ['CONDITIONS'],
      });

      await request(app.getHttpServer())
        .get(schedulePath(medication.id))
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('denies an expired clinician permission', async () => {
      const medication = await createMedication(owner);
      await createSchedule(owner, medication.id);

      await createClinicalCarePermission({
        expiresAt: new Date(Date.now() - 60_000),
      });

      await request(app.getHttpServer())
        .get(schedulePath(medication.id))
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('rejects unauthenticated schedule listing', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .get(schedulePath(medication.id))
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // GET BY ID
  // ---------------------------------------------------------

  describe('GET /health/medications/:medicationId/schedules/:scheduleId', () => {
    it('allows the owner to retrieve an individual schedule', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      const response = await request(app.getHttpServer())
        .get(`${schedulePath(medication.id)}/${schedule.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.id).toBe(schedule.id);
    });

    it('does not expose a schedule under the wrong parent medication', async () => {
      const firstMedication = await createMedication(owner);
      const secondMedication = await createMedication(
        owner,
        { name: 'Second Medication' },
      );

      const schedule = await createSchedule(
        owner,
        firstMedication.id,
      );

      await request(app.getHttpServer())
        .get(`${schedulePath(secondMedication.id)}/${schedule.id}`)
        .set(authorization(owner.accessToken))
        .expect(404);
    });

    it('rejects unauthenticated individual schedule reads', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .get(`${schedulePath(medication.id)}/${schedule.id}`)
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------

  describe('PATCH /health/medications/:medicationId/schedules/:scheduleId', () => {
    it('updates a schedule and records an audit event', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      const response = await request(app.getHttpServer())
        .patch(`${schedulePath(medication.id)}/${schedule.id}`)
        .set(authorization(owner.accessToken))
        .send({
          timesOfDay: ['09:00'],
          instructions: 'Updated instructions',
        })
        .expect(200);

      expect(response.body).toMatchObject({
        id: schedule.id,
        timesOfDay: ['09:00'],
        instructions: 'Updated instructions',
      });

      const auditEvents = await getScheduleAuditEvents(schedule.id);

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.UPDATE,
      );
    });

    it('rejects an empty schedule update', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .patch(`${schedulePath(medication.id)}/${schedule.id}`)
        .set(authorization(owner.accessToken))
        .send({})
        .expect(400);
    });

    it('revalidates the complete frequency configuration', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .patch(`${schedulePath(medication.id)}/${schedule.id}`)
        .set(authorization(owner.accessToken))
        .send({
          frequencyType: MedicationFrequencyType.EVERY_N_DAYS,
        })
        .expect(400);
    });

    it('rejects an invalid timezone update', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .patch(`${schedulePath(medication.id)}/${schedule.id}`)
        .set(authorization(owner.accessToken))
        .send({
          timezone: 'Invalid/Timezone',
        })
        .expect(400);
    });

    it('deactivates a schedule', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      const response = await request(app.getHttpServer())
        .patch(`${schedulePath(medication.id)}/${schedule.id}`)
        .set(authorization(owner.accessToken))
        .send({
          isActive: false,
        })
        .expect(200);

      expect(response.body.isActive).toBe(false);
    });

    it('rejects reactivation when the parent medication is paused', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .patch(`/health/medications/${medication.id}`)
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationStatus.PAUSED,
        })
        .expect(200);

      await request(app.getHttpServer())
        .patch(`${schedulePath(medication.id)}/${schedule.id}`)
        .set(authorization(owner.accessToken))
        .send({
          isActive: true,
        })
        .expect(400);
    });

    it('allows deactivation when the parent medication is paused', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .patch(`/health/medications/${medication.id}`)
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationStatus.PAUSED,
        })
        .expect(200);

      const response = await request(app.getHttpServer())
        .patch(`${schedulePath(medication.id)}/${schedule.id}`)
        .set(authorization(owner.accessToken))
        .send({
          isActive: false,
        })
        .expect(200);

      expect(response.body.isActive).toBe(false);
    });

    it('denies clinician updates with read-only sharing permission', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .patch(`${schedulePath(medication.id)}/${schedule.id}`)
        .set(authorization(doctor.accessToken))
        .send({
          timesOfDay: ['10:00'],
        })
        .expect(404);
    });

    it('rejects an unauthenticated schedule update', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .patch(`${schedulePath(medication.id)}/${schedule.id}`)
        .send({
          timesOfDay: ['10:00'],
        })
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // DELETE
  // ---------------------------------------------------------

  describe('DELETE /health/medications/:medicationId/schedules/:scheduleId', () => {
    it('allows the owner to delete a schedule', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      const response = await request(app.getHttpServer())
        .delete(`${schedulePath(medication.id)}/${schedule.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toEqual({
        id: schedule.id,
        deleted: true,
      });

      const stored = await prisma.medicationSchedule.findUnique({
        where: { id: schedule.id },
      });

      expect(stored).toBeNull();

      const auditEvents = await getScheduleAuditEvents(schedule.id);

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.DELETE,
      );
    });

    it('denies clinician deletion with read-only sharing permission', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .delete(`${schedulePath(medication.id)}/${schedule.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const stored = await prisma.medicationSchedule.findUnique({
        where: { id: schedule.id },
      });

      expect(stored).not.toBeNull();
    });

    it('does not delete a schedule belonging to another parent medication', async () => {
      const firstMedication = await createMedication(owner);
      const secondMedication = await createMedication(
        owner,
        { name: 'Another Medication' },
      );

      const schedule = await createSchedule(
        owner,
        firstMedication.id,
      );

      await request(app.getHttpServer())
        .delete(`${schedulePath(secondMedication.id)}/${schedule.id}`)
        .set(authorization(owner.accessToken))
        .expect(404);

      const stored = await prisma.medicationSchedule.findUnique({
        where: { id: schedule.id },
      });

      expect(stored).not.toBeNull();
    });

    it('rejects deletion of a nonexistent schedule', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .delete(`${schedulePath(medication.id)}/nonexistent-schedule-id`)
        .set(authorization(owner.accessToken))
        .expect(404);
    });

    it('rejects unauthenticated schedule deletion', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .delete(`${schedulePath(medication.id)}/${schedule.id}`)
        .expect(401);
    });
  });
});
