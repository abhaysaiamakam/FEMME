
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
  RecordSource,
  SharePermissionStatus,
  SymptomSeverity,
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

interface SymptomResponse {
  id: string;
  userId: string;
  conditionId: string | null;
  name: string;
  description: string | null;
  severity: SymptomSeverity | null;
  bodyLocation: string | null;
  startedAt: string;
  endedAt: string | null;
  associatedFactors: unknown;
  impact: string | null;
  source: RecordSource;
  verification: VerificationStatus;
}

describe('Symptom Entries PostgreSQL E2E', () => {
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
      .set('User-Agent', `FEMME-Symptom-Entries-${label}`)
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

  async function createSymptom(
    name = 'Headache',
    overrides: Record<string, unknown> = {},
  ): Promise<SymptomResponse> {
    const response = await request(app.getHttpServer())
      .post('/health/symptoms')
      .set(authorization(owner.accessToken))
      .send({
        name,
        startedAt: '2026-01-10T10:00:00.000Z',
        ...overrides,
      })
      .expect(201);

    return response.body as SymptomResponse;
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
        scopes: overrides.scopes ?? ['SYMPTOMS'],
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

    await prisma.symptomEntry.deleteMany({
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

  describe('POST /health/symptoms', () => {
    it('creates a symptom for the authenticated owner', async () => {
      const response = await request(app.getHttpServer())
        .post('/health/symptoms')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Headache',
          description: 'Patient-entered symptom history',
          severity: SymptomSeverity.MODERATE,
          bodyLocation: 'Head',
          startedAt: '2026-01-10T10:00:00.000Z',
          impact: 'Affected daily activity',
        })
        .expect(201);

      expect(response.body).toMatchObject({
        userId: owner.id,
        name: 'Headache',
        description: 'Patient-entered symptom history',
        severity: SymptomSeverity.MODERATE,
        bodyLocation: 'Head',
        impact: 'Affected daily activity',
        source: RecordSource.USER_ENTERED,
        verification: VerificationStatus.UNVERIFIED,
      });

      const stored = await prisma.symptomEntry.findUnique({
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

    it('accepts all registered symptom severity values', async () => {
      for (const severity of Object.values(SymptomSeverity)) {
        const symptom = await createSymptom(`${severity} symptom`, {
          severity,
        });

        expect(symptom.severity).toBe(severity);
      }
    });

    it('allows an optional condition belonging to the owner', async () => {
      const condition = await createCondition(owner.id);

      const symptom = await createSymptom('Headache', {
        conditionId: condition.id,
      });

      expect(symptom.conditionId).toBe(condition.id);
    });

    it('rejects a condition belonging to another user', async () => {
      const doctorCondition = await createCondition(doctor.id);

      await request(app.getHttpServer())
        .post('/health/symptoms')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Unauthorized condition link',
          startedAt: '2026-01-10T10:00:00.000Z',
          conditionId: doctorCondition.id,
        })
        .expect(400);

      expect(
        await prisma.symptomEntry.count({
          where: { userId: owner.id },
        }),
      ).toBe(0);
    });

    it('rejects a nonexistent condition ID', async () => {
      await request(app.getHttpServer())
        .post('/health/symptoms')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Invalid condition reference',
          startedAt: '2026-01-10T10:00:00.000Z',
          conditionId: 'nonexistent-condition-id',
        })
        .expect(400);
    });

    it('rejects endedAt earlier than startedAt', async () => {
      await request(app.getHttpServer())
        .post('/health/symptoms')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Invalid symptom dates',
          startedAt: '2026-01-10T10:00:00.000Z',
          endedAt: '2026-01-09T10:00:00.000Z',
        })
        .expect(400);
    });

    it('stores associated factors as structured JSON', async () => {
      const symptom = await createSymptom('Migraine', {
        associatedFactors: {
          sleepHours: 5,
          stress: 'high',
          hydration: 'low',
        },
      });

      const stored = await prisma.symptomEntry.findUnique({
        where: { id: symptom.id },
      });

      expect(stored?.associatedFactors).toEqual({
        sleepHours: 5,
        stress: 'high',
        hydration: 'low',
      });
    });

    it('rejects oversized associated factors', async () => {
      await request(app.getHttpServer())
        .post('/health/symptoms')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Oversized factors',
          startedAt: '2026-01-10T10:00:00.000Z',
          associatedFactors: {
            details: 'x'.repeat(17_000),
          },
        })
        .expect(400);
    });

    it('rejects client-supplied ownership and provenance', async () => {
      await request(app.getHttpServer())
        .post('/health/symptoms')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Headache',
          startedAt: '2026-01-10T10:00:00.000Z',
          userId: doctor.id,
          source: RecordSource.CLINICIAN_ENTERED,
          verification: VerificationStatus.CLINICIAN_CONFIRMED,
        })
        .expect(400);
    });

    it('rejects an invalid severity', async () => {
      await request(app.getHttpServer())
        .post('/health/symptoms')
        .set(authorization(owner.accessToken))
        .send({
          name: 'Headache',
          startedAt: '2026-01-10T10:00:00.000Z',
          severity: 'EXTREME',
        })
        .expect(400);
    });

    it('rejects unauthenticated requests', async () => {
      await request(app.getHttpServer())
        .post('/health/symptoms')
        .send({
          name: 'Headache',
          startedAt: '2026-01-10T10:00:00.000Z',
        })
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // LIST
  // ---------------------------------------------------------

  describe('GET /health/symptoms', () => {
    it('returns only the authenticated owner’s symptoms', async () => {
      await createSymptom('Headache');
      await createSymptom('Abdominal pain', {
        bodyLocation: 'Abdomen',
      });

      const response = await request(app.getHttpServer())
        .get('/health/symptoms')
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toHaveLength(2);

      expect(
        response.body.every(
          (symptom: SymptomResponse) =>
            symptom.userId === owner.id,
        ),
      ).toBe(true);
    });

    it('does not return another user’s symptoms', async () => {
      await createSymptom('Owner symptom');

      const response = await request(app.getHttpServer())
        .get('/health/symptoms')
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body).toEqual([]);
    });

    it('rejects unauthenticated requests', async () => {
      await request(app.getHttpServer())
        .get('/health/symptoms')
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // READ
  // ---------------------------------------------------------

  describe('GET /health/symptoms/:id', () => {
    it('allows the owner to read their symptom', async () => {
      const symptom = await createSymptom();

      const response = await request(app.getHttpServer())
        .get(`/health/symptoms/${symptom.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.id).toBe(symptom.id);
      expect(response.body.userId).toBe(owner.id);
    });

    it('denies another user without a sharing permission', async () => {
      const symptom = await createSymptom();

      await request(app.getHttpServer())
        .get(`/health/symptoms/${symptom.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const auditEvents = await getAuditEvents(symptom.id);

      expect(
        auditEvents.some(
          (event) => event.action === AuditAction.ACCESS_DENIED,
        ),
      ).toBe(true);
    });

    it('allows a healthcare recipient with active SYMPTOMS permission', async () => {
      const symptom = await createSymptom();

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(`/health/symptoms/${symptom.id}`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.id).toBe(symptom.id);
      expect(response.body.userId).toBe(owner.id);

      const auditEvents = await getAuditEvents(symptom.id);

      expect(
        auditEvents.some(
          (event) =>
            event.action === AuditAction.ACCESS_GRANTED &&
            event.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('denies a recipient without the SYMPTOMS scope', async () => {
      const symptom = await createSymptom();

      await createClinicalCarePermission({
        scopes: ['CONDITIONS'],
      });

      await request(app.getHttpServer())
        .get(`/health/symptoms/${symptom.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const auditEvents = await getAuditEvents(symptom.id);

      expect(
        auditEvents.some(
          (event) =>
            event.action === AuditAction.ACCESS_DENIED &&
            event.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('denies a recipient whose permission has expired', async () => {
      const symptom = await createSymptom();

      await createClinicalCarePermission({
        expiresAt: new Date(Date.now() - 60_000),
      });

      await request(app.getHttpServer())
        .get(`/health/symptoms/${symptom.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('does not disclose whether an inaccessible symptom exists', async () => {
      const symptom = await createSymptom();

      const inaccessible = await request(app.getHttpServer())
        .get(`/health/symptoms/${symptom.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const missing = await request(app.getHttpServer())
        .get('/health/symptoms/nonexistent-symptom-id')
        .set(authorization(doctor.accessToken))
        .expect(404);

      expect(inaccessible.body.message).toBe(missing.body.message);
    });
  });

  // ---------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------

  describe('PATCH /health/symptoms/:id', () => {
    it('allows the owner to update their symptom', async () => {
      const symptom = await createSymptom();

      const response = await request(app.getHttpServer())
        .patch(`/health/symptoms/${symptom.id}`)
        .set(authorization(owner.accessToken))
        .send({
          name: 'Updated headache',
          severity: SymptomSeverity.SEVERE,
          impact: 'Affected work',
        })
        .expect(200);

      expect(response.body.name).toBe('Updated headache');
      expect(response.body.severity).toBe(SymptomSeverity.SEVERE);
      expect(response.body.impact).toBe('Affected work');

      const auditEvents = await getAuditEvents(symptom.id);

      expect(
        auditEvents.some(
          (event) => event.action === AuditAction.UPDATE,
        ),
      ).toBe(true);
    });

    it('does not allow a healthcare recipient to update a symptom', async () => {
      const symptom = await createSymptom();

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .patch(`/health/symptoms/${symptom.id}`)
        .set(authorization(doctor.accessToken))
        .send({
          name: 'Unauthorized modification',
        })
        .expect(404);

      const stored = await prisma.symptomEntry.findUnique({
        where: { id: symptom.id },
      });

      expect(stored?.name).toBe('Headache');
    });

    it('rejects an empty update', async () => {
      const symptom = await createSymptom();

      await request(app.getHttpServer())
        .patch(`/health/symptoms/${symptom.id}`)
        .set(authorization(owner.accessToken))
        .send({})
        .expect(400);
    });

    it('rejects an updated start date later than the existing end date', async () => {
      const symptom = await createSymptom('Headache', {
        startedAt: '2026-01-01T10:00:00.000Z',
        endedAt: '2026-01-10T10:00:00.000Z',
      });

      await request(app.getHttpServer())
        .patch(`/health/symptoms/${symptom.id}`)
        .set(authorization(owner.accessToken))
        .send({
          startedAt: '2026-01-11T10:00:00.000Z',
        })
        .expect(400);

      const stored = await prisma.symptomEntry.findUnique({
        where: { id: symptom.id },
      });

      expect(stored?.startedAt?.toISOString()).toBe(
        '2026-01-01T10:00:00.000Z',
      );
    });

    it('rejects a condition belonging to another user during update', async () => {
      const symptom = await createSymptom();
      const doctorCondition = await createCondition(doctor.id);

      await request(app.getHttpServer())
        .patch(`/health/symptoms/${symptom.id}`)
        .set(authorization(owner.accessToken))
        .send({
          conditionId: doctorCondition.id,
        })
        .expect(400);

      const stored = await prisma.symptomEntry.findUnique({
        where: { id: symptom.id },
      });

      expect(stored?.conditionId).toBeNull();
    });

    it('allows the owner to detach an associated condition', async () => {
      const condition = await createCondition(owner.id);

      const symptom = await createSymptom('Headache', {
        conditionId: condition.id,
      });

      const response = await request(app.getHttpServer())
        .patch(`/health/symptoms/${symptom.id}`)
        .set(authorization(owner.accessToken))
        .send({
          conditionId: null,
        })
        .expect(200);

      expect(response.body.conditionId).toBeNull();
    });

    it('allows the owner to clear associated factors', async () => {
      const symptom = await createSymptom('Migraine', {
        associatedFactors: {
          sleepHours: 5,
        },
      });

      const response = await request(app.getHttpServer())
        .patch(`/health/symptoms/${symptom.id}`)
        .set(authorization(owner.accessToken))
        .send({
          associatedFactors: null,
        })
        .expect(200);

      expect(response.body.associatedFactors).toBeNull();

      const stored = await prisma.symptomEntry.findUnique({
        where: { id: symptom.id },
      });

      expect(stored?.associatedFactors).toBeNull();
    });

    it('rejects attempts to change ownership or provenance', async () => {
      const symptom = await createSymptom();

      await request(app.getHttpServer())
        .patch(`/health/symptoms/${symptom.id}`)
        .set(authorization(owner.accessToken))
        .send({
          name: 'Updated symptom',
          userId: doctor.id,
          source: RecordSource.CLINICIAN_ENTERED,
          verification: VerificationStatus.CLINICIAN_CONFIRMED,
        })
        .expect(400);

      const stored = await prisma.symptomEntry.findUnique({
        where: { id: symptom.id },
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

  describe('DELETE /health/symptoms/:id', () => {
    it('allows the owner to delete their symptom', async () => {
      const symptom = await createSymptom();

      const response = await request(app.getHttpServer())
        .delete(`/health/symptoms/${symptom.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toEqual({
        id: symptom.id,
        deleted: true,
      });

      const stored = await prisma.symptomEntry.findUnique({
        where: { id: symptom.id },
      });

      expect(stored).toBeNull();

      const auditEvents = await getAuditEvents(symptom.id);

      expect(
        auditEvents.some(
          (event) => event.action === AuditAction.DELETE,
        ),
      ).toBe(true);
    });

    it('still deletes when the database cancels the first try over a deadlock with a finding being saved', async () => {
      const symptom = await createSymptom();
      let removal!: Promise<number>;

      // What the commit of a finding does: it holds the lock on her symptoms, then asks for the symptom itself.
      await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`finding-table:${owner.id}:SymptomEntry`}, 0))`;
          removal = request(app.getHttpServer())
            .delete(`/health/symptoms/${symptom.id}`)
            .set(authorization(owner.accessToken))
            .then((response) => response.status);
          for (let tries = 0; ; tries += 1) {
            const [{ waiting }] = await tx.$queryRaw<[{ waiting: number }]>`SELECT count(*)::int AS "waiting" FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))`;
            if (waiting > 0) break;
            if (tries > 200) throw new Error('The delete never waited');
            await new Promise((done) => setTimeout(done, 10));
          }
          await tx.$queryRaw`SELECT "id" FROM "SymptomEntry" WHERE "id" = ${symptom.id} FOR SHARE`;
        },
        { timeout: 15_000, isolationLevel: 'ReadCommitted' },
      );

      expect(await removal).toBe(200);
      expect(await prisma.symptomEntry.findUnique({ where: { id: symptom.id } })).toBeNull();
      expect((await getAuditEvents(symptom.id)).filter((event) => event.action === AuditAction.DELETE)).toHaveLength(1);
    });

    it('does not allow a healthcare recipient to delete a symptom', async () => {
      const symptom = await createSymptom();

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .delete(`/health/symptoms/${symptom.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const stored = await prisma.symptomEntry.findUnique({
        where: { id: symptom.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);
    });
  });

  // ---------------------------------------------------------
  // AUDIT PRIVACY
  // ---------------------------------------------------------

  describe('Audit privacy', () => {
    it('does not store symptom descriptions, associated factors or impact in audit records', async () => {
      const symptom = await createSymptom('Sensitive symptom title', {
        description: 'Sensitive symptom description',
        associatedFactors: {
          privateDetail: 'Sensitive associated factor',
        },
        impact: 'Sensitive impact description',
      });

      const auditEvents = await getAuditEvents(symptom.id);

      const serialized = JSON.stringify(
        auditEvents.map((event) => event.metadata),
      );

      expect(serialized).not.toContain('Sensitive symptom title');
      expect(serialized).not.toContain('Sensitive symptom description');
      expect(serialized).not.toContain('Sensitive associated factor');
      expect(serialized).not.toContain('Sensitive impact description');
    });
  });
});
