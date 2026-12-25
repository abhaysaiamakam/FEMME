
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
  MedicationDoseStatus,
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
}

interface TestDoseLog {
  id: string;
  userId: string;
  medicationId: string;
  scheduleId: string | null;
  status: MedicationDoseStatus;
  scheduledFor: string | null;
  takenAt: string | null;
  notes: string | null;
}

describe('Medication Dose Adherence PostgreSQL E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let owner: TestUser;
  let doctor: TestUser;

  const accounts: TestAccount[] = [];

  const scheduledFor = '2026-02-10T08:00:00.000Z';
  const takenAt = '2026-02-10T08:05:00.000Z';

  function authorization(token: string) {
    return {
      Authorization: `Bearer ${token}`,
    };
  }

  function dosePath(medicationId: string) {
    return `/health/medications/${medicationId}/doses`;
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
      .set('User-Agent', `FEMME-Medication-Doses-${label}`)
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
        name: 'Dose Test Medication',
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
      .post(`/health/medications/${medicationId}/schedules`)
      .set(authorization(user.accessToken))
      .send({
        frequencyType: MedicationFrequencyType.DAILY,
        timesOfDay: ['08:00'],
        startsAt: '2026-01-01T00:00:00.000Z',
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
        purposeDescription: 'Patient-authorized medication review',
        status: overrides.status ?? SharePermissionStatus.ACTIVE,
        grantedAt: new Date(),
        acceptedAt: new Date(),
        expiresAt: overrides.expiresAt ?? null,
      },
    });
  }

  async function createDose(
    user: TestUser,
    medicationId: string,
    overrides: Record<string, unknown> = {},
  ): Promise<TestDoseLog> {
    const response = await request(app.getHttpServer())
      .post(dosePath(medicationId))
      .set(authorization(user.accessToken))
      .send({
        status: MedicationDoseStatus.TAKEN,
        takenAt,
        ...overrides,
      })
      .expect(201);

    return response.body as TestDoseLog;
  }

  async function getDoseAuditEvents(doseLogId: string) {
    return prisma.auditEvent.findMany({
      where: {
        resourceId: doseLogId,
        resourceType: 'MEDICATION_DOSE_LOG',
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
  // RECORD DOSE
  // ---------------------------------------------------------

  describe('POST /health/medications/:medicationId/doses', () => {
    it('records and persists a taken scheduled dose', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      const response = await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt,
          notes: 'Taken after breakfast',
        })
        .expect(201);

      expect(response.body).toMatchObject({
        userId: owner.id,
        medicationId: medication.id,
        scheduleId: schedule.id,
        status: MedicationDoseStatus.TAKEN,
        notes: 'Taken after breakfast',
      });

      const stored = await prisma.medicationDoseLog.findUnique({
        where: { id: response.body.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);
      expect(stored?.medicationId).toBe(medication.id);
      expect(stored?.scheduleId).toBe(schedule.id);

      const auditEvents = await getDoseAuditEvents(response.body.id);

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.CREATE,
      );
    });

    it('records a skipped scheduled dose without takenAt', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      const dose = await createDose(
        owner,
        medication.id,
        {
          status: MedicationDoseStatus.SKIPPED,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt: undefined,
        },
      );

      expect(dose.status).toBe(MedicationDoseStatus.SKIPPED);
      expect(dose.takenAt).toBeNull();
    });

    it('records a missed scheduled dose without takenAt', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      const dose = await createDose(
        owner,
        medication.id,
        {
          status: MedicationDoseStatus.MISSED,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt: undefined,
        },
      );

      expect(dose.status).toBe(MedicationDoseStatus.MISSED);
      expect(dose.takenAt).toBeNull();
    });

    it('requires takenAt for a taken dose', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: schedule.id,
          scheduledFor,
        })
        .expect(400);
    });

    it('rejects takenAt for a skipped dose', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.SKIPPED,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt,
        })
        .expect(400);
    });

    it('requires scheduledFor for a regular scheduled occurrence', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.SKIPPED,
          scheduleId: schedule.id,
        })
        .expect(400);
    });

    it('requires scheduleId when scheduledFor is supplied', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduledFor,
          takenAt,
        })
        .expect(400);
    });

    it('rejects a schedule belonging to another medication', async () => {
      const firstMedication = await createMedication(owner);
      const secondMedication = await createMedication(
        owner,
        { name: 'Second Medication' },
      );

      const schedule = await createSchedule(
        firstMedication ? owner : owner,
        firstMedication.id,
      );

      await request(app.getHttpServer())
        .post(dosePath(secondMedication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt,
        })
        .expect(400);
    });

    it('rejects a schedule belonging to another user', async () => {
      const foreignMedication = await createMedication(doctor);
      const foreignSchedule = await createSchedule(
        doctor,
        foreignMedication.id,
      );

      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: foreignSchedule.id,
          scheduledFor,
          takenAt,
        })
        .expect(400);
    });

    it('rejects a scheduled occurrence before schedule start', async () => {
      const medication = await createMedication(owner);

      const schedule = await createSchedule(
        owner,
        medication.id,
        {
          startsAt: '2026-02-10T09:00:00.000Z',
        },
      );

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt,
        })
        .expect(400);
    });

    it('rejects a scheduled occurrence after schedule end', async () => {
      const medication = await createMedication(owner);

      const schedule = await createSchedule(
        owner,
        medication.id,
        {
          endsAt: '2026-02-01T00:00:00.000Z',
        },
      );

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt,
        })
        .expect(400);
    });

    it('rejects a scheduled occurrence before medication start', async () => {
      const medication = await createMedication(owner, {
        startedAt: '2026-02-15T00:00:00.000Z',
      });

      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt,
        })
        .expect(400);
    });

    it('rejects a scheduled occurrence after medication end', async () => {
      const medication = await createMedication(owner, {
        startedAt: '2026-01-01T00:00:00.000Z',
        endedAt: '2026-02-01T00:00:00.000Z',
      });

      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt,
        })
        .expect(400);
    });

    it('rejects future takenAt timestamps', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        })
        .expect(400);
    });

    it('rejects future scheduledFor timestamps', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: schedule.id,
          scheduledFor: new Date(
            Date.now() + 60 * 60 * 1000,
          ).toISOString(),
          takenAt,
        })
        .expect(400);
    });

    it('records an unscheduled dose that was actually taken', async () => {
      const medication = await createMedication(owner);

      const dose = await createDose(
        owner,
        medication.id,
      );

      expect(dose).toMatchObject({
        medicationId: medication.id,
        scheduleId: null,
        scheduledFor: null,
        status: MedicationDoseStatus.TAKEN,
      });
    });

    it('records multiple as-needed doses as distinct entries', async () => {
      const medication = await createMedication(owner);

      const schedule = await createSchedule(
        owner,
        medication.id,
        {
          frequencyType: MedicationFrequencyType.AS_NEEDED,
          timesOfDay: [],
        },
      );

      const first = await createDose(
        owner,
        medication.id,
        {
          scheduleId: schedule.id,
          takenAt: '2026-02-10T08:05:00.000Z',
        },
      );

      const second = await createDose(
        owner,
        medication.id,
        {
          scheduleId: schedule.id,
          takenAt: '2026-02-10T14:05:00.000Z',
        },
      );

      expect(first.id).not.toBe(second.id);

      const logs = await prisma.medicationDoseLog.findMany({
        where: {
          medicationId: medication.id,
          scheduleId: schedule.id,
        },
      });

      expect(logs).toHaveLength(2);
    });

    it('rejects skipped entries for an as-needed schedule', async () => {
      const medication = await createMedication(owner);

      const schedule = await createSchedule(
        owner,
        medication.id,
        {
          frequencyType: MedicationFrequencyType.AS_NEEDED,
          timesOfDay: [],
        },
      );

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.SKIPPED,
          scheduleId: schedule.id,
        })
        .expect(400);
    });

    it('rejects scheduledFor for an as-needed schedule', async () => {
      const medication = await createMedication(owner);

      const schedule = await createSchedule(
        owner,
        medication.id,
        {
          frequencyType: MedicationFrequencyType.AS_NEEDED,
          timesOfDay: [],
        },
      );

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt,
        })
        .expect(400);
    });

    it('rejects duplicate scheduled occurrence records', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await createDose(
        owner,
        medication.id,
        {
          scheduleId: schedule.id,
          scheduledFor,
        },
      );

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt,
        })
        .expect(409);

      const logs = await prisma.medicationDoseLog.findMany({
        where: {
          medicationId: medication.id,
          scheduleId: schedule.id,
          scheduledFor: new Date(scheduledFor),
        },
      });

      expect(logs).toHaveLength(1);
    });

    it('rejects unauthenticated dose recording', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await request(app.getHttpServer())
        .post(dosePath(medication.id))
        .send({
          status: MedicationDoseStatus.TAKEN,
          scheduleId: schedule.id,
          scheduledFor,
          takenAt,
        })
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // LIST DOSE HISTORY
  // ---------------------------------------------------------

  describe('GET /health/medications/:medicationId/doses', () => {
    it('returns dose history for the owner', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await createDose(owner, medication.id, {
        scheduleId: schedule.id,
        scheduledFor,
      });

      const response = await request(app.getHttpServer())
        .get(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toHaveLength(1);
      expect(response.body[0].medicationId).toBe(medication.id);
      expect(response.body[0].userId).toBe(owner.id);
    });

    it('returns an empty list when no dose logs exist', async () => {
      const medication = await createMedication(owner);

      const response = await request(app.getHttpServer())
        .get(dosePath(medication.id))
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toEqual([]);
    });

    it('allows a clinician with active MEDICATIONS permission to read dose history', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      await createDose(owner, medication.id, {
        scheduleId: schedule.id,
        scheduledFor,
      });

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(dosePath(medication.id))
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body).toHaveLength(1);
    });

    it('denies a clinician without MEDICATIONS scope', async () => {
      const medication = await createMedication(owner);

      await createClinicalCarePermission({
        scopes: ['CONDITIONS'],
      });

      await request(app.getHttpServer())
        .get(dosePath(medication.id))
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('rejects unauthenticated dose history requests', async () => {
      const medication = await createMedication(owner);

      await request(app.getHttpServer())
        .get(dosePath(medication.id))
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // GET INDIVIDUAL DOSE
  // ---------------------------------------------------------

  describe('GET /health/medications/:medicationId/doses/:doseLogId', () => {
    it('allows the owner to retrieve an individual dose', async () => {
      const medication = await createMedication(owner);

      const dose = await createDose(owner, medication.id);

      const response = await request(app.getHttpServer())
        .get(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.id).toBe(dose.id);
    });

    it('allows a clinician with active MEDICATIONS permission to read a dose', async () => {
      const medication = await createMedication(owner);
      const dose = await createDose(owner, medication.id);

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.id).toBe(dose.id);
    });

    it('denies another user without sharing permission', async () => {
      const medication = await createMedication(owner);
      const dose = await createDose(owner, medication.id);

      await request(app.getHttpServer())
        .get(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('does not expose a dose under the wrong parent medication', async () => {
      const firstMedication = await createMedication(owner);
      const secondMedication = await createMedication(
        owner,
        { name: 'Second Medication' },
      );

      const dose = await createDose(owner, firstMedication.id);

      await request(app.getHttpServer())
        .get(`${dosePath(secondMedication.id)}/${dose.id}`)
        .set(authorization(owner.accessToken))
        .expect(404);
    });

    it('rejects unauthenticated individual dose reads', async () => {
      const medication = await createMedication(owner);
      const dose = await createDose(owner, medication.id);

      await request(app.getHttpServer())
        .get(`${dosePath(medication.id)}/${dose.id}`)
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // CORRECT DOSE
  // ---------------------------------------------------------

  describe('PATCH /health/medications/:medicationId/doses/:doseLogId', () => {
    it('allows the owner to correct dose notes', async () => {
      const medication = await createMedication(owner);
      const dose = await createDose(owner, medication.id);

      const response = await request(app.getHttpServer())
        .patch(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(owner.accessToken))
        .send({
          notes: 'Corrected notes',
        })
        .expect(200);

      expect(response.body.notes).toBe('Corrected notes');

      const auditEvents = await getDoseAuditEvents(dose.id);

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.UPDATE,
      );
    });

    it('allows correction from SKIPPED to TAKEN with an actual timestamp', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      const dose = await createDose(owner, medication.id, {
        status: MedicationDoseStatus.SKIPPED,
        scheduleId: schedule.id,
        scheduledFor,
        takenAt: undefined,
      });

      const response = await request(app.getHttpServer())
        .patch(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
          takenAt,
        })
        .expect(200);

      expect(response.body.status).toBe(MedicationDoseStatus.TAKEN);
      expect(response.body.takenAt).not.toBeNull();
    });

    it('requires takenAt when correcting status to TAKEN', async () => {
      const medication = await createMedication(owner);
      const schedule = await createSchedule(owner, medication.id);

      const dose = await createDose(owner, medication.id, {
        status: MedicationDoseStatus.SKIPPED,
        scheduleId: schedule.id,
        scheduledFor,
        takenAt: undefined,
      });

      await request(app.getHttpServer())
        .patch(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.TAKEN,
        })
        .expect(400);
    });

    it('allows correction from TAKEN to SKIPPED when takenAt is cleared', async () => {
      const medication = await createMedication(owner);
      const dose = await createDose(owner, medication.id);

      const response = await request(app.getHttpServer())
        .patch(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(owner.accessToken))
        .send({
          status: MedicationDoseStatus.SKIPPED,
          takenAt: null,
        })
        .expect(200);

      expect(response.body.status).toBe(MedicationDoseStatus.SKIPPED);
      expect(response.body.takenAt).toBeNull();
    });

    it('rejects an empty correction', async () => {
      const medication = await createMedication(owner);
      const dose = await createDose(owner, medication.id);

      await request(app.getHttpServer())
        .patch(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(owner.accessToken))
        .send({})
        .expect(400);
    });

    it('rejects future correction timestamps', async () => {
      const medication = await createMedication(owner);
      const dose = await createDose(owner, medication.id);

      await request(app.getHttpServer())
        .patch(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(owner.accessToken))
        .send({
          takenAt: new Date(
            Date.now() + 60 * 60 * 1000,
          ).toISOString(),
        })
        .expect(400);
    });

    it('denies clinician corrections even with read permission', async () => {
      const medication = await createMedication(owner);
      const dose = await createDose(owner, medication.id);

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .patch(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(doctor.accessToken))
        .send({
          notes: 'Clinician cannot change owner dose history',
        })
        .expect(404);
    });

    it('rejects unauthenticated corrections', async () => {
      const medication = await createMedication(owner);
      const dose = await createDose(owner, medication.id);

      await request(app.getHttpServer())
        .patch(`${dosePath(medication.id)}/${dose.id}`)
        .send({
          notes: 'Updated',
        })
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // API BOUNDARIES
  // ---------------------------------------------------------

  describe('Public API boundaries', () => {
    // HDF-013 (M2.2): a dose entry can be removed, by its owner only. This replaces the earlier
    // boundary "no dose deletion endpoint", which predates the approved M2.2 scope.
    it('lets only the owner delete a dose entry, removing its history and auditing the deletion', async () => {
      const medication = await createMedication(owner);
      const dose = await createDose(owner, medication.id);

      await request(app.getHttpServer())
        .patch(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(owner.accessToken))
        .send({ notes: 'Taken with food' })
        .expect(200);
      expect(await prisma.recordRevision.count({ where: { recordId: dose.id } })).toBe(1);

      // A clinician with read access cannot delete; neither can an unauthenticated caller.
      await createClinicalCarePermission();
      await request(app.getHttpServer())
        .delete(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
      await request(app.getHttpServer())
        .delete(`${dosePath(medication.id)}/${dose.id}`)
        .expect(401);
      expect(await prisma.medicationDoseLog.findUnique({ where: { id: dose.id } })).not.toBeNull();

      await request(app.getHttpServer())
        .delete(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(owner.accessToken))
        .expect(200, { id: dose.id, deleted: true });

      expect(await prisma.medicationDoseLog.findUnique({ where: { id: dose.id } })).toBeNull();
      expect(await prisma.recordRevision.count({ where: { recordId: dose.id } })).toBe(0);

      const deletion = (await getDoseAuditEvents(dose.id)).find((event) => event.action === 'DELETE');
      expect(deletion?.metadata).toEqual({ operation: 'medication_dose_deleted', medicationId: medication.id });

      // Deleting again, or through another medication, reveals nothing.
      await request(app.getHttpServer())
        .delete(`${dosePath(medication.id)}/${dose.id}`)
        .set(authorization(owner.accessToken))
        .expect(404);
    });
  });
});
