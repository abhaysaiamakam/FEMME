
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
  MedicationStatus,
  SharePermissionStatus,
  SymptomSeverity,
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

interface MedicationResponse {
  id: string;
  userId: string;
  name: string;
  status: MedicationStatus;
}

interface SymptomResponse {
  id: string;
  userId: string;
}

interface ReactionResponse {
  id: string;
  userId: string;
  medicationId: string;
  symptomEntryId: string | null;
  name: string;
  description: string | null;
  severity: SymptomSeverity | null;
  startedAt: string;
  endedAt: string | null;
  source: string;
  verification: string;
}

describe('Medication Reactions PostgreSQL E2E', () => {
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
      .set('User-Agent', `FEMME-Medication-Reactions-${label}`)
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

  async function createMedication(
    token: string,
    name = 'Metformin',
  ): Promise<MedicationResponse> {
    const response = await request(app.getHttpServer())
      .post('/health/medications')
      .set(authorization(token))
      .send({ name })
      .expect(201);

    return response.body as MedicationResponse;
  }

  async function createSymptom(
    user: TestUser,
    name = 'Nausea',
  ): Promise<SymptomResponse> {
    const response = await request(app.getHttpServer())
      .post('/health/symptoms')
      .set(authorization(user.accessToken))
      .send({
        name,
        startedAt: '2026-01-10T10:00:00.000Z',
        severity: SymptomSeverity.MODERATE,
      })
      .expect(201);

    return response.body as SymptomResponse;
  }

  async function createReaction(
    medicationId: string,
    overrides: Record<string, unknown> = {},
  ): Promise<ReactionResponse> {
    const response = await request(app.getHttpServer())
      .post(`/health/medications/${medicationId}/reactions`)
      .set(authorization(owner.accessToken))
      .send({
        name: 'Nausea',
        description: 'Patient-reported suspected reaction',
        severity: SymptomSeverity.MODERATE,
        startedAt: '2026-01-10T10:00:00.000Z',
        ...overrides,
      })
      .expect(201);

    return response.body as ReactionResponse;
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
        purposeDescription: 'Patient-authorized reaction review',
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
    await prisma.medicationReaction.deleteMany({
      where: {
        userId: { in: [owner.id, doctor.id] },
      },
    });

    await prisma.symptomEntry.deleteMany({
      where: {
        userId: { in: [owner.id, doctor.id] },
      },
    });

    await prisma.medication.deleteMany({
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

  describe('POST /health/medications/:medicationId/reactions', () => {
    it('creates and persists a reaction for the medication owner', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      const response = await request(app.getHttpServer())
        .post(`/health/medications/${medication.id}/reactions`)
        .set(authorization(owner.accessToken))
        .send({
          name: 'Nausea',
          description: 'Reported after medication intake',
          severity: SymptomSeverity.MODERATE,
          startedAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(201);

      expect(response.body).toMatchObject({
        userId: owner.id,
        medicationId: medication.id,
        name: 'Nausea',
        description: 'Reported after medication intake',
        severity: SymptomSeverity.MODERATE,
        source: 'USER_ENTERED',
        verification: 'UNVERIFIED',
      });

      const stored = await prisma.medicationReaction.findUnique({
        where: { id: response.body.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);
      expect(stored?.medicationId).toBe(medication.id);
      expect(stored?.source).toBe('USER_ENTERED');
      expect(stored?.verification).toBe('UNVERIFIED');

      const auditEvents = await getAuditEvents(response.body.id);

      expect(
        auditEvents.map((event) => event.action),
      ).toContain(AuditAction.CREATE);
    });

    it('links a reaction to an existing symptom owned by the patient', async () => {
      const medication = await createMedication(owner.accessToken);
      const symptom = await createSymptom(owner);

      const reaction = await createReaction(medication.id, {
        symptomEntryId: symptom.id,
      });

      expect(reaction.symptomEntryId).toBe(symptom.id);

      const stored = await prisma.medicationReaction.findUnique({
        where: { id: reaction.id },
      });

      expect(stored?.symptomEntryId).toBe(symptom.id);
    });

    it('allows a reaction without a linked symptom', async () => {
      const medication = await createMedication(owner.accessToken);

      const reaction = await createReaction(medication.id);

      expect(reaction.symptomEntryId).toBeNull();
    });

    it('rejects a symptom belonging to another user', async () => {
      const medication = await createMedication(owner.accessToken);
      const foreignSymptom = await createSymptom(
        doctor,
        'Foreign symptom',
      );

      await request(app.getHttpServer())
        .post(`/health/medications/${medication.id}/reactions`)
        .set(authorization(owner.accessToken))
        .send({
          name: 'Foreign symptom association',
          startedAt: '2026-01-10T10:00:00.000Z',
          symptomEntryId: foreignSymptom.id,
        })
        .expect(400);

      expect(
        await prisma.medicationReaction.count({
          where: { medicationId: medication.id },
        }),
      ).toBe(0);
    });

    it('rejects a nonexistent symptom ID', async () => {
      const medication = await createMedication(owner.accessToken);

      await request(app.getHttpServer())
        .post(`/health/medications/${medication.id}/reactions`)
        .set(authorization(owner.accessToken))
        .send({
          name: 'Nausea',
          startedAt: '2026-01-10T10:00:00.000Z',
          symptomEntryId: 'nonexistent-symptom-id',
        })
        .expect(400);
    });

    it('rejects an end date earlier than the start date', async () => {
      const medication = await createMedication(owner.accessToken);

      await request(app.getHttpServer())
        .post(`/health/medications/${medication.id}/reactions`)
        .set(authorization(owner.accessToken))
        .send({
          name: 'Nausea',
          startedAt: '2026-01-10T10:00:00.000Z',
          endedAt: '2026-01-09T10:00:00.000Z',
        })
        .expect(400);
    });

    it('rejects an empty reaction name', async () => {
      const medication = await createMedication(owner.accessToken);

      await request(app.getHttpServer())
        .post(`/health/medications/${medication.id}/reactions`)
        .set(authorization(owner.accessToken))
        .send({
          name: '   ',
          startedAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(400);
    });

    it('rejects an invalid severity', async () => {
      const medication = await createMedication(owner.accessToken);

      await request(app.getHttpServer())
        .post(`/health/medications/${medication.id}/reactions`)
        .set(authorization(owner.accessToken))
        .send({
          name: 'Nausea',
          startedAt: '2026-01-10T10:00:00.000Z',
          severity: 'EXTREME',
        })
        .expect(400);
    });

    it('rejects client-supplied ownership and provenance fields', async () => {
      const medication = await createMedication(owner.accessToken);

      await request(app.getHttpServer())
        .post(`/health/medications/${medication.id}/reactions`)
        .set(authorization(owner.accessToken))
        .send({
          name: 'Nausea',
          startedAt: '2026-01-10T10:00:00.000Z',
          userId: doctor.id,
          source: 'CLINICIAN_ENTERED',
          verification: 'CLINICIAN_CONFIRMED',
        })
        .expect(400);
    });

    it('rejects an unauthenticated creation request', async () => {
      const medication = await createMedication(owner.accessToken);

      await request(app.getHttpServer())
        .post(`/health/medications/${medication.id}/reactions`)
        .send({
          name: 'Nausea',
          startedAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(401);
    });

    it('does not allow a clinician to create a reaction for the patient', async () => {
      const medication = await createMedication(owner.accessToken);

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .post(`/health/medications/${medication.id}/reactions`)
        .set(authorization(doctor.accessToken))
        .send({
          name: 'Clinician-entered reaction',
          startedAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(404);

      expect(
        await prisma.medicationReaction.count({
          where: { medicationId: medication.id },
        }),
      ).toBe(0);
    });
  });

  // ---------------------------------------------------------
  // LIST
  // ---------------------------------------------------------

  describe('GET /health/medications/:medicationId/reactions', () => {
    it('returns reactions for the specified medication', async () => {
      const medication = await createMedication(owner.accessToken);

      await createReaction(medication.id, { name: 'Nausea' });
      await createReaction(medication.id, { name: 'Dizziness' });

      const response = await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}/reactions`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toHaveLength(2);

      expect(
        response.body.every(
          (item: ReactionResponse) =>
            item.userId === owner.id &&
            item.medicationId === medication.id,
        ),
      ).toBe(true);
    });

    it('does not return another user’s medication reactions', async () => {
      const ownerMedication = await createMedication(
        owner.accessToken,
      );

      const doctorMedication = await createMedication(
        doctor.accessToken,
        'Doctor medication',
      );

      await createReaction(ownerMedication.id);

      const response = await request(app.getHttpServer())
        .get(`/health/medications/${doctorMedication.id}/reactions`)
        .set(authorization(owner.accessToken))
        .expect(404);

      expect(response.body).toBeDefined();
    });

    it('allows a clinician with active MEDICATIONS permission to list reactions', async () => {
      const medication = await createMedication(owner.accessToken);

      await createReaction(medication.id);
      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}/reactions`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body).toHaveLength(1);
      expect(response.body[0].userId).toBe(owner.id);
    });

    it('denies a clinician without a sharing permission', async () => {
      const medication = await createMedication(owner.accessToken);

      await createReaction(medication.id);

      await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}/reactions`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('denies a clinician without the MEDICATIONS scope', async () => {
      const medication = await createMedication(owner.accessToken);

      await createClinicalCarePermission({
        scopes: ['CONDITIONS'],
      });

      await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}/reactions`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('denies an expired clinician permission', async () => {
      const medication = await createMedication(owner.accessToken);

      await createClinicalCarePermission({
        expiresAt: new Date(Date.now() - 60_000),
      });

      await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}/reactions`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('rejects unauthenticated collection requests', async () => {
      const medication = await createMedication(owner.accessToken);

      await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}/reactions`)
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // READ ONE
  // ---------------------------------------------------------

  describe('GET /health/medications/:medicationId/reactions/:reactionId', () => {
    it('allows the owner to read a reaction', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      const response = await request(app.getHttpServer())
        .get(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.id).toBe(reaction.id);
      expect(response.body.userId).toBe(owner.id);
    });

    it('allows a clinician with active MEDICATIONS permission to read a reaction', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.id).toBe(reaction.id);
    });

    it('denies a clinician without sharing permission', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      await request(app.getHttpServer())
        .get(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('does not expose a reaction under a different medication ID', async () => {
      const medication = await createMedication(owner.accessToken);
      const otherMedication = await createMedication(
        owner.accessToken,
        'Other medication',
      );

      const reaction = await createReaction(medication.id);

      await request(app.getHttpServer())
        .get(
          `/health/medications/${otherMedication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .expect(404);
    });

    it('rejects unauthenticated individual reads', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      await request(app.getHttpServer())
        .get(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------

  describe('PATCH /health/medications/:medicationId/reactions/:reactionId', () => {
    it('allows the owner to update a reaction', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      const response = await request(app.getHttpServer())
        .patch(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .send({
          name: 'Updated nausea',
          description: 'Updated patient report',
        })
        .expect(200);

      expect(response.body.name).toBe('Updated nausea');
      expect(response.body.description).toBe(
        'Updated patient report',
      );

      const auditEvents = await getAuditEvents(reaction.id);

      expect(
        auditEvents.map((event) => event.action),
      ).toContain(AuditAction.UPDATE);
    });

    it('allows the owner to mark a reaction as resolved', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      const response = await request(app.getHttpServer())
        .patch(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .send({
          endedAt: '2026-01-12T10:00:00.000Z',
        })
        .expect(200);

      expect(response.body.endedAt).toBe(
        '2026-01-12T10:00:00.000Z',
      );
    });

    it('allows the owner to clear the reaction end date', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id, {
        endedAt: '2026-01-12T10:00:00.000Z',
      });

      const response = await request(app.getHttpServer())
        .patch(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .send({ endedAt: null })
        .expect(200);

      expect(response.body.endedAt).toBeNull();
    });

    it('allows the owner to detach an associated symptom', async () => {
      const medication = await createMedication(owner.accessToken);
      const symptom = await createSymptom(owner);

      const reaction = await createReaction(medication.id, {
        symptomEntryId: symptom.id,
      });

      const response = await request(app.getHttpServer())
        .patch(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .send({ symptomEntryId: null })
        .expect(200);

      expect(response.body.symptomEntryId).toBeNull();
    });

    it('rejects a foreign symptom when updating a reaction', async () => {
      const medication = await createMedication(owner.accessToken);
      const foreignSymptom = await createSymptom(doctor);

      const reaction = await createReaction(medication.id);

      await request(app.getHttpServer())
        .patch(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .send({ symptomEntryId: foreignSymptom.id })
        .expect(400);

      const stored = await prisma.medicationReaction.findUnique({
        where: { id: reaction.id },
      });

      expect(stored?.symptomEntryId).toBeNull();
    });

    it('rejects an end date earlier than the start date', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      await request(app.getHttpServer())
        .patch(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .send({
          endedAt: '2026-01-09T10:00:00.000Z',
        })
        .expect(400);
    });

    it('rejects a start date later than the stored end date', async () => {
      const medication = await createMedication(owner.accessToken);

      const reaction = await createReaction(medication.id, {
        endedAt: '2026-01-11T10:00:00.000Z',
      });

      await request(app.getHttpServer())
        .patch(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .send({
          startedAt: '2026-01-12T10:00:00.000Z',
        })
        .expect(400);
    });

    it('rejects a null startedAt value', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      await request(app.getHttpServer())
        .patch(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .send({ startedAt: null })
        .expect(400);
    });

    it('rejects an empty update', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      await request(app.getHttpServer())
        .patch(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .send({})
        .expect(400);
    });

    it('does not allow a clinician to update a reaction', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .patch(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(doctor.accessToken))
        .send({ name: 'Unauthorized modification' })
        .expect(404);

      const stored = await prisma.medicationReaction.findUnique({
        where: { id: reaction.id },
      });

      expect(stored?.name).toBe('Nausea');
    });

    it('rejects attempts to change ownership and provenance', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      await request(app.getHttpServer())
        .patch(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .send({
          name: 'Attempted change',
          userId: doctor.id,
          medicationId: 'another-medication',
          source: 'CLINICIAN_ENTERED',
          verification: 'CLINICIAN_CONFIRMED',
        })
        .expect(400);

      const stored = await prisma.medicationReaction.findUnique({
        where: { id: reaction.id },
      });

      expect(stored?.userId).toBe(owner.id);
      expect(stored?.medicationId).toBe(medication.id);
      expect(stored?.source).toBe('USER_ENTERED');
      expect(stored?.verification).toBe('UNVERIFIED');
    });
  });

  // ---------------------------------------------------------
  // DELETE
  // ---------------------------------------------------------

  describe('DELETE /health/medications/:medicationId/reactions/:reactionId', () => {
    it('allows the owner to delete a reaction', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      const response = await request(app.getHttpServer())
        .delete(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toEqual({
        id: reaction.id,
        deleted: true,
      });

      const stored = await prisma.medicationReaction.findUnique({
        where: { id: reaction.id },
      });

      expect(stored).toBeNull();

      const auditEvents = await getAuditEvents(reaction.id);

      expect(
        auditEvents.map((event) => event.action),
      ).toContain(AuditAction.DELETE);
    });

    it('does not allow a clinician to delete a reaction', async () => {
      const medication = await createMedication(owner.accessToken);
      const reaction = await createReaction(medication.id);

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .delete(
          `/health/medications/${medication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(doctor.accessToken))
        .expect(404);

      const stored = await prisma.medicationReaction.findUnique({
        where: { id: reaction.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);
    });

    it('does not delete a reaction under a different medication', async () => {
      const medication = await createMedication(owner.accessToken);
      const otherMedication = await createMedication(
        owner.accessToken,
        'Other medication',
      );

      const reaction = await createReaction(medication.id);

      await request(app.getHttpServer())
        .delete(
          `/health/medications/${otherMedication.id}/reactions/${reaction.id}`,
        )
        .set(authorization(owner.accessToken))
        .expect(404);

      expect(
        await prisma.medicationReaction.findUnique({
          where: { id: reaction.id },
        }),
      ).not.toBeNull();
        });
  });
});