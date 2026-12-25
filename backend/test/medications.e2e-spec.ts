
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
  DocumentType,
  MedicationStatus,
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
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';

interface TestUser {
  id: string;
  email: string;
  accessToken: string;
}

interface MedicationResponse {
  id: string;
  userId: string;
  conditionId: string | null;
  prescriptionDocumentId: string | null;
  name: string;
  brandName: string | null;
  activeIngredient: string | null;
  formulation: string | null;
  strength: string | null;
  dosage: string | null;
  dosageUnit: string | null;
  frequency: string | null;
  route: string | null;
  instructions: string | null;
  prescribedBy: string | null;
  prescribedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  status: MedicationStatus;
  source: RecordSource;
  verification: VerificationStatus;
}

describe('Medication Registry PostgreSQL E2E', () => {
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
      .set('User-Agent', `FEMME-Medications-${label}`)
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
    token: string,
    name = 'Metformin',
    overrides: Record<string, unknown> = {},
  ): Promise<MedicationResponse> {
    const response = await request(app.getHttpServer())
      .post('/health/medications')
      .set(authorization(token))
      .send({
        name,
        ...overrides,
      })
      .expect(201);

    return response.body as MedicationResponse;
  }

  async function createCondition(
    user: TestUser,
    name = 'PCOS',
  ): Promise<{ id: string }> {
    const response = await request(app.getHttpServer())
      .post('/health/conditions')
      .set(authorization(user.accessToken))
      .send({
        name,
        description: 'Medication E2E test condition',
      })
      .expect(201);

    return {
      id: response.body.id as string,
    };
  }

  async function createPrescriptionDocument(
    userId: string,
    options: {
      type?: DocumentType;
      filename?: string;
    } = {},
  ) {
    return prisma.medicalDocument.create({
      data: {
        ...WORKFLOW_PROVENANCE.documentUpload,
        userId,
        type: options.type ?? DocumentType.PRESCRIPTION,
        originalFilename:
          options.filename ?? 'prescription-e2e.pdf',
        mimeType: 'application/pdf',
        fileSize: BigInt(1024),
        storageKey: `medication-e2e/${userId}/${crypto.randomUUID()}`,
        documentDate: new Date('2026-01-10T00:00:00.000Z'),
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

    await prisma.medicalCondition.deleteMany({
      where: {
        userId: {
          in: [owner.id, doctor.id],
        },
      },
    });

    await prisma.medicalDocument.deleteMany({
      where: {
        userId: {
          in: [owner.id, doctor.id],
        },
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

  describe('POST /health/medications', () => {
    it('creates and persists a medication for the authenticated owner', async () => {
      const response = await request(app.getHttpServer())
        .post('/health/medications')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Metformin',
          brandName: 'Example Brand',
          activeIngredient: 'Metformin hydrochloride',
          formulation: 'Tablet',
          strength: '500 mg',
          dosage: '1',
          dosageUnit: 'tablet',
          route: 'Oral',
          instructions: 'Take with meals',
          prescribedBy: 'Dr Example',
          startedAt: '2026-01-10T00:00:00.000Z',
        })
        .expect(201);

      expect(response.body).toMatchObject({
        userId: owner.id,
        name: 'Metformin',
        brandName: 'Example Brand',
        activeIngredient: 'Metformin hydrochloride',
        formulation: 'Tablet',
        strength: '500 mg',
        dosage: '1',
        dosageUnit: 'tablet',
        // Dose and route are read into the structured fields; the legacy text is written from them (M2.3, D7).
        doseUnitCode: '{tablet}',
        doseMapping: 'STRUCTURED',
        route: 'By mouth',
        routeCode: 'ORAL',
        instructions: 'Take with meals',
        prescribedBy: 'Dr Example',
        status: MedicationStatus.ACTIVE,
        source: RecordSource.USER_ENTERED,
        verification: VerificationStatus.UNVERIFIED,
      });

      const stored = await prisma.medication.findUnique({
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

    it('defaults medications to ACTIVE status', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      expect(medication.status).toBe(MedicationStatus.ACTIVE);
    });

    it('assigns backend-controlled provenance', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      expect(medication.source).toBe(RecordSource.USER_ENTERED);
      expect(medication.verification).toBe(
        VerificationStatus.UNVERIFIED,
      );
    });

    it('rejects client-supplied ownership and provenance fields', async () => {
      await request(app.getHttpServer())
        .post('/health/medications')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Metformin',
          userId: doctor.id,
          source: RecordSource.CLINICIAN_ENTERED,
          verification: VerificationStatus.CLINICIAN_CONFIRMED,
        })
        .expect(400);
    });

    it('rejects an empty medication name', async () => {
      await request(app.getHttpServer())
        .post('/health/medications')
        .set(authorization(owner.accessToken))
        .send({
          name: '   ',
        })
        .expect(400);
    });

    it('rejects unauthenticated creation', async () => {
      await request(app.getHttpServer())
        .post('/health/medications')
        .send({
          name: 'Metformin',
        })
        .expect(401);
    });

    it('creates a medication linked to an owned medical condition', async () => {
      const condition = await createCondition(owner);

      const medication = await createMedication(
        owner.accessToken,
        'Metformin',
        {
          conditionId: condition.id,
        },
      );

      expect(medication.conditionId).toBe(condition.id);
    });

    it('rejects a condition belonging to another user', async () => {
      const foreignCondition = await createCondition(
        doctor,
        'Foreign condition',
      );

      await request(app.getHttpServer())
        .post('/health/medications')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Metformin',
          conditionId: foreignCondition.id,
        })
        .expect(400);
    });

    it('rejects a condition that does not exist', async () => {
      await request(app.getHttpServer())
        .post('/health/medications')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Metformin',
          conditionId: 'nonexistent-condition-id',
        })
        .expect(400);
    });

    it('accepts an owned prescription document', async () => {
      const document = await createPrescriptionDocument(owner.id);

      const medication = await createMedication(
        owner.accessToken,
        'Metformin',
        {
          prescriptionDocumentId: document.id,
        },
      );

      expect(medication.prescriptionDocumentId).toBe(document.id);
    });

    it('rejects a prescription document belonging to another user', async () => {
      const foreignDocument = await createPrescriptionDocument(
        doctor.id,
      );

      await request(app.getHttpServer())
        .post('/health/medications')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Metformin',
          prescriptionDocumentId: foreignDocument.id,
        })
        .expect(400);
    });

    it('rejects a medical document that is not a prescription', async () => {
      const document = await createPrescriptionDocument(owner.id, {
        type: DocumentType.LAB_REPORT,
      });

      await request(app.getHttpServer())
        .post('/health/medications')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Metformin',
          prescriptionDocumentId: document.id,
        })
        .expect(400);
    });

    it('rejects an end date earlier than the start date', async () => {
      await request(app.getHttpServer())
        .post('/health/medications')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Metformin',
          startedAt: '2026-02-10T00:00:00.000Z',
          endedAt: '2026-02-01T00:00:00.000Z',
        })
        .expect(400);
    });
  });

  // ---------------------------------------------------------
  // LIST
  // ---------------------------------------------------------

  describe('GET /health/medications', () => {
    it('returns only the authenticated owner medications', async () => {
      const ownedMedication = await createMedication(
        owner.accessToken,
        'Owner medication',
      );

      await createMedication(
        doctor.accessToken,
        'Doctor medication',
      );

      const response = await request(app.getHttpServer())
        .get('/health/medications')
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toHaveLength(1);
      expect(response.body[0].id).toBe(ownedMedication.id);
      expect(response.body[0].userId).toBe(owner.id);
    });

    it('returns an empty collection when the owner has no medications', async () => {
      const response = await request(app.getHttpServer())
        .get('/health/medications')
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toEqual([]);
    });

    it('rejects unauthenticated collection requests', async () => {
      await request(app.getHttpServer())
        .get('/health/medications')
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // GET BY ID
  // ---------------------------------------------------------

  describe('GET /health/medications/:id', () => {
    it('allows the owner to read their medication', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      const response = await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.id).toBe(medication.id);
      expect(response.body.userId).toBe(owner.id);
    });

    it('allows a clinician with active MEDICATIONS permission', async () => {
      await createClinicalCarePermission();

      const medication = await createMedication(
        owner.accessToken,
      );

      const response = await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.id).toBe(medication.id);
    });

    it('denies another user without a sharing permission', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('denies a clinician without the MEDICATIONS scope', async () => {
      await createClinicalCarePermission({
        scopes: ['CONDITIONS'],
      });

      const medication = await createMedication(
        owner.accessToken,
      );

      await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('denies an expired clinician permission', async () => {
      await createClinicalCarePermission({
        expiresAt: new Date(Date.now() - 60_000),
      });

      const medication = await createMedication(
        owner.accessToken,
      );

      await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('does not disclose an inaccessible medication identifier', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      const inaccessible = await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const nonexistent = await request(app.getHttpServer())
        .get('/health/medications/nonexistent-medication-id')
        .set(authorization(doctor.accessToken))
        .expect(404);

      expect(inaccessible.body.message).toEqual(
        nonexistent.body.message,
      );
    });

    it('rejects unauthenticated individual reads', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      await request(app.getHttpServer())
        .get(`/health/medications/${medication.id}`)
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------

  describe('PATCH /health/medications/:id', () => {
    it('updates an owned medication and records an audit event', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      const response = await request(app.getHttpServer())
        .patch(`/health/medications/${medication.id}`)
        .set(authorization(owner.accessToken))
        .send({
          dosage: '2',
          dosageUnit: 'tablets',
          status: MedicationStatus.PAUSED,
        })
        .expect(200);

      expect(response.body).toMatchObject({
        id: medication.id,
        dosage: '2',
        // "tablets" is read as the registry unit "tablet" and the text written from it.
        dosageUnit: 'tablet',
        status: MedicationStatus.PAUSED,
      });

      const auditEvents = await getAuditEvents(medication.id);

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.UPDATE,
      );
    });

    it('rejects an empty update request', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      await request(app.getHttpServer())
        .patch(`/health/medications/${medication.id}`)
        .set(authorization(owner.accessToken))
        .send({})
        .expect(400);
    });

    it('rejects an end date earlier than the stored start date', async () => {
      const medication = await createMedication(
        owner.accessToken,
        'Metformin',
        {
          startedAt: '2026-02-10T00:00:00.000Z',
        },
      );

      await request(app.getHttpServer())
        .patch(`/health/medications/${medication.id}`)
        .set(authorization(owner.accessToken))
        .send({
          endedAt: '2026-02-01T00:00:00.000Z',
        })
        .expect(400);
    });

    it('rejects an update linked to another user condition', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      const foreignCondition = await createCondition(
        doctor,
        'Foreign condition',
      );

      await request(app.getHttpServer())
        .patch(`/health/medications/${medication.id}`)
        .set(authorization(owner.accessToken))
        .send({
          conditionId: foreignCondition.id,
        })
        .expect(400);
    });

    it('denies clinician updates even with read-sharing permission', async () => {
      await createClinicalCarePermission();

      const medication = await createMedication(
        owner.accessToken,
      );

      await request(app.getHttpServer())
        .patch(`/health/medications/${medication.id}`)
        .set(authorization(doctor.accessToken))
        .send({
          dosage: '3',
        })
        .expect(404);
    });

    it('rejects unauthenticated update requests', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      await request(app.getHttpServer())
        .patch(`/health/medications/${medication.id}`)
        .send({
          dosage: '2',
        })
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // DELETE
  // ---------------------------------------------------------

  describe('DELETE /health/medications/:id', () => {
    it('allows the owner to delete their medication', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      const response = await request(app.getHttpServer())
        .delete(`/health/medications/${medication.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toMatchObject({
        id: medication.id,
        deleted: true,
      });

      const stored = await prisma.medication.findUnique({
        where: { id: medication.id },
      });

      expect(stored).toBeNull();

      const auditEvents = await getAuditEvents(medication.id);

      expect(auditEvents.map((event) => event.action)).toContain(
        AuditAction.DELETE,
      );
    });

    it('denies clinician deletion even with read-sharing permission', async () => {
      await createClinicalCarePermission();

      const medication = await createMedication(
        owner.accessToken,
      );

      await request(app.getHttpServer())
        .delete(`/health/medications/${medication.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const stored = await prisma.medication.findUnique({
        where: { id: medication.id },
      });

      expect(stored).not.toBeNull();
    });

    it('returns not found when deleting a nonexistent medication', async () => {
      await request(app.getHttpServer())
        .delete('/health/medications/nonexistent-medication-id')
        .set(authorization(owner.accessToken))
        .expect(404);
    });

    it('rejects unauthenticated deletion requests', async () => {
      const medication = await createMedication(
        owner.accessToken,
      );

      await request(app.getHttpServer())
        .delete(`/health/medications/${medication.id}`)
        .expect(401);
    });
  });
});
