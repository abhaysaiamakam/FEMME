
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
  vi,
} from 'vitest';

import {
  AuditAction,
  DocumentObservationReviewAction,
  DocumentObservationReviewerRole,
  DocumentObservationStatus,
  DocumentStatus,
  DocumentType,
  ExtractionStatus,
  RecordSource,
  SharePermissionStatus,
  VerificationStatus,
} from '../src/generated/prisma/client.js';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { startsAsEncryptedFile } from '../src/modules/private-storage/encryption/encrypted-file.format.js';
import { LocalPrivateStorageService } from '../src/modules/private-storage/local-private-storage.service.js';

import { createTestApp } from './helpers/create-test-app.js';

import {
  extractVerificationToken,
  waitForVerificationEmail,
} from './helpers/mailpit.js';

import {
  createTestAccount,
  type TestAccount,
} from './helpers/test-account.js';

import {
  mkdtemp,
  readFile,
  readdir,
  rm,
} from 'node:fs/promises';
import { buffer } from 'node:stream/consumers';

import { tmpdir } from 'node:os';
import path from 'node:path';

interface TestUser {
  id: string;
  email: string;
  accessToken: string;
}

const PDF_FIXTURE = Buffer.from(
  '%PDF-1.7\nFEMME E2E document fixture\n%%EOF',
);

describe('Medical Documents PostgreSQL E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: LocalPrivateStorageService;

  let owner: TestUser;
  let doctor: TestUser;

  let storageRoot: string;

  let previousStorageRoot: string | undefined;
  let previousMaxSize: string | undefined;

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

    const verificationToken =
      extractVerificationToken(email);

    await request(app.getHttpServer())
      .post('/auth/verify-email')
      .send({ token: verificationToken })
      .expect(201);

    const loginResponse = await request(app.getHttpServer())
      .post('/auth/login')
      .set('User-Agent', `FEMME-MedicalDocuments-${label}`)
      .send(account)
      .expect(200);

    const user = await prisma.user.findUnique({
      where: { email: account.email },
      select: { id: true, email: true },
    });

    expect(user).not.toBeNull();

    return {
      id: user!.id,
      email: user!.email,
      accessToken: loginResponse.body.accessToken,
    };
  }

function uploadDocument(
    actor: TestUser,
    options: {
      content?: Buffer;
      filename?: string;
      type?: DocumentType;
      claimedMimeType?: string;
    } = {},
  ) {
    return request(app.getHttpServer())
      .post('/health/documents')
      .set(authorization(actor.accessToken))
      .field('type', options.type ?? DocumentType.LAB_REPORT)
      .attach(
        'file',
        options.content ?? PDF_FIXTURE,
        {
          filename: options.filename ?? 'report.pdf',
          contentType:
            options.claimedMimeType ?? 'application/pdf',
        },
      );
  }

  async function createClinicalCarePermission(
    scopes: string[] = ['MEDICAL_DOCUMENTS'],
    expiresAt: Date | null = null,
  ) {
    return prisma.sharePermission.create({
      data: {
        ownerId: owner.id,
        recipientId: doctor.id,
        scopes,
        purposeKey: 'CLINICAL_CARE',
        purposeDescription:
          'Patient-authorized FEMME document E2E access',
        status: SharePermissionStatus.ACTIVE,
        grantedAt: new Date(),
        acceptedAt: new Date(),
        expiresAt,
      },
    });
  }

  async function getAuditEvents(resourceId: string) {
    return prisma.auditEvent.findMany({
      where: { resourceId },
      orderBy: { occurredAt: 'asc' },
    });
  }

  async function cleanupDocuments() {
    const documents = await prisma.medicalDocument.findMany({
      where: {
        userId: { in: [owner.id, doctor.id] },
      },
      select: {
        id: true,
        storageKey: true,
      },
    });

    const documentIds = documents.map((document) => document.id);

    // LaboratoryResult uses SET NULL for document/observation deletion.
    // Delete promoted test results explicitly to preserve test isolation.
    if (documentIds.length > 0) {
      await prisma.laboratoryResult.deleteMany({
        where: {
          sourceDocumentId: {
            in: documentIds,
          },
        },
      });
    }

    for (const document of documents) {
      await storage.delete(document.storageKey);
    }

    await prisma.medicalDocument.deleteMany({
      where: {
        userId: { in: [owner.id, doctor.id] },
      },
    });
  }

  async function getStagingFileCount(): Promise<number> {
    try {
      return (
        await readdir(path.join(storageRoot, '.staging'))
      ).length;
    } catch {
      return 0;
    }
  }

  beforeAll(async () => {
    previousStorageRoot =
      process.env.FEMME_PRIVATE_STORAGE_ROOT;

    previousMaxSize =
      process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES;

    // All E2E document bytes stay outside development storage.
    storageRoot = await mkdtemp(
      path.join(tmpdir(), 'femme-medical-documents-e2e-'),
    );

    process.env.FEMME_PRIVATE_STORAGE_ROOT = storageRoot;
    process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES =
      String(25 * 1024 * 1024);

    app = await createTestApp();

    prisma = app.get(PrismaService);
    storage = app.get(LocalPrivateStorageService);

    owner = await createVerifiedUser('owner');
    doctor = await createVerifiedUser('doctor');
  }, 120_000);

  /** On disk only the encrypted form; through private storage, the original (M5.1). */
  async function expectStoredEncrypted(storageKey: string) {
    const onDisk = await readFile(path.join(storageRoot, storageKey));
    expect(startsAsEncryptedFile(onDisk)).toBe(true);
    expect(onDisk.includes(PDF_FIXTURE)).toBe(false);
    expect(await buffer(await storage.openReadStream(storageKey))).toEqual(PDF_FIXTURE);
  }

  beforeEach(async () => {
    await cleanupDocuments();

    await prisma.sharePermission.deleteMany({
      where: {
        ownerId: owner.id,
        recipientId: doctor.id,
      },
    });
  });

  afterEach(async () => {
    await cleanupDocuments();

    await prisma.sharePermission.deleteMany({
      where: {
        ownerId: owner.id,
        recipientId: doctor.id,
      },
    });
  });

  afterAll(async () => {
    try {
      if (prisma && owner && doctor) {
        await cleanupDocuments();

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

      if (storageRoot) {
        await rm(storageRoot, {
          recursive: true,
          force: true,
        });
      }

      if (previousStorageRoot === undefined) {
        delete process.env.FEMME_PRIVATE_STORAGE_ROOT;
      } else {
        process.env.FEMME_PRIVATE_STORAGE_ROOT =
          previousStorageRoot;
      }

      if (previousMaxSize === undefined) {
        delete process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES;
      } else {
        process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES =
          previousMaxSize;
      }
    }
  });

  // ---------------------------------------------------------
  // UPLOAD
  // ---------------------------------------------------------

  describe('POST /health/documents', () => {
    it('uploads a document and persists private metadata', async () => {
      const response = await uploadDocument(owner)
        .expect(201);

      expect(response.body).toMatchObject({
        userId: owner.id,
        type: DocumentType.LAB_REPORT,
        status: DocumentStatus.UPLOADED,
        originalFilename: 'report.pdf',
        mimeType: 'application/pdf',
        fileSize: String(PDF_FIXTURE.length),
      });

      expect(response.body).not.toHaveProperty('storageKey');
      expect(response.body).not.toHaveProperty('checksum');

      const stored = await prisma.medicalDocument.findUnique({
        where: { id: response.body.id },
      });

      expect(stored).not.toBeNull();
      expect(stored?.userId).toBe(owner.id);
      expect(stored?.checksum).toMatch(/^[a-f0-9]{64}$/);
      expect(stored?.storageKey).toMatch(/^documents\//);

      await expectStoredEncrypted(stored!.storageKey);

      const auditEvents = await getAuditEvents(stored!.id);

      expect(
        auditEvents.map((event) => event.action),
      ).toContain(AuditAction.ACCESS_GRANTED);

      expect(
        auditEvents.map((event) => event.action),
      ).toContain(AuditAction.CREATE);
    });

    it('stores a sanitized basename instead of a client path', async () => {
      const response = await uploadDocument(owner, {
        filename: '../../private/report.pdf',
      }).expect(201);

      expect(response.body.originalFilename).toBe(
        'report.pdf',
      );
    });

    it('rejects bytes with an invalid PDF signature', async () => {
      await uploadDocument(owner, {
        content: Buffer.from('not really a PDF'),
        filename: 'fake.pdf',
      }).expect(400);

      expect(
        await prisma.medicalDocument.count({
          where: { userId: owner.id },
        }),
      ).toBe(0);

      expect(await getStagingFileCount()).toBe(0);
    });

    it('rejects client-supplied ownership fields', async () => {
      await request(app.getHttpServer())
        .post('/health/documents')
        .set(authorization(owner.accessToken))
        .field('type', DocumentType.LAB_REPORT)
        .field('userId', doctor.id)
        .attach('file', PDF_FIXTURE, 'report.pdf')
        .expect(400);

      expect(
        await prisma.medicalDocument.count({
          where: { userId: owner.id },
        }),
      ).toBe(0);

      expect(await getStagingFileCount()).toBe(0);
    });

    it('rejects a missing file', async () => {
      await request(app.getHttpServer())
        .post('/health/documents')
        .set(authorization(owner.accessToken))
        .field('type', DocumentType.LAB_REPORT)
        .expect(400);
    });

    it('rejects an invalid document type', async () => {
      await request(app.getHttpServer())
        .post('/health/documents')
        .set(authorization(owner.accessToken))
        .field('type', 'NOT_A_DOCUMENT_TYPE')
        .attach('file', PDF_FIXTURE, 'report.pdf')
        .expect(400);

      expect(await getStagingFileCount()).toBe(0);
    });

    it('rejects an unauthenticated upload', async () => {
      await request(app.getHttpServer())
        .post('/health/documents')
        .field('type', DocumentType.LAB_REPORT)
        .attach('file', PDF_FIXTURE, 'report.pdf')
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // LIST AND OWNERSHIP
  // ---------------------------------------------------------

  describe('GET /health/documents', () => {
    it('returns only the authenticated owner’s documents', async () => {
      await uploadDocument(owner).expect(201);

      await uploadDocument(doctor, {
        filename: 'doctor-report.pdf',
      }).expect(201);

      const response = await request(app.getHttpServer())
        .get('/health/documents')
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].userId).toBe(owner.id);
      expect(response.body.nextCursor).toBeNull();
    });

    it('filters documents by type', async () => {
      await uploadDocument(owner, {
        type: DocumentType.LAB_REPORT,
      }).expect(201);

      await uploadDocument(owner, {
        type: DocumentType.PRESCRIPTION,
        filename: 'prescription.pdf',
      }).expect(201);

      const response = await request(app.getHttpServer())
        .get('/health/documents')
        .query({ type: DocumentType.PRESCRIPTION })
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].type).toBe(
        DocumentType.PRESCRIPTION,
      );
    });

    it('supports cursor pagination', async () => {
      await uploadDocument(owner, {
        filename: 'first.pdf',
      }).expect(201);

      await uploadDocument(owner, {
        filename: 'second.pdf',
      }).expect(201);

      await uploadDocument(owner, {
        filename: 'third.pdf',
      }).expect(201);

      const firstPage = await request(app.getHttpServer())
        .get('/health/documents')
        .query({ limit: 2 })
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(firstPage.body.data).toHaveLength(2);
      expect(firstPage.body.nextCursor).toEqual(
        expect.any(String),
      );

      const secondPage = await request(app.getHttpServer())
        .get('/health/documents')
        .query({
          limit: 2,
          cursor: firstPage.body.nextCursor,
        })
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(secondPage.body.data).toHaveLength(1);
      expect(secondPage.body.nextCursor).toBeNull();
    });

    it('rejects invalid pagination limits', async () => {
      await request(app.getHttpServer())
        .get('/health/documents')
        .query({ limit: 101 })
        .set(authorization(owner.accessToken))
        .expect(400);
    });

    it('rejects an unauthenticated list request', async () => {
      await request(app.getHttpServer())
        .get('/health/documents')
        .expect(401);
    });
  });

  // ---------------------------------------------------------
  // SHARED ACCESS
  // ---------------------------------------------------------

  describe('GET /health/documents/shared/:ownerId', () => {
    it('allows a clinician with MEDICAL_DOCUMENTS permission', async () => {
      await uploadDocument(owner).expect(201);

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(`/health/documents/shared/${owner.id}`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].userId).toBe(owner.id);

      const auditEvents = await getAuditEvents(
        owner.id,
      );

      expect(
        auditEvents.some(
          (event) =>
            event.action === AuditAction.ACCESS_GRANTED &&
            event.actorId === doctor.id,
        ),
      ).toBe(true);
    });

    it('denies a clinician without a sharing permission', async () => {
      await uploadDocument(owner).expect(201);

      await request(app.getHttpServer())
        .get(`/health/documents/shared/${owner.id}`)
        .set(authorization(doctor.accessToken))
        .expect(403);
    });

    it('denies a clinician without MEDICAL_DOCUMENTS scope', async () => {
      await uploadDocument(owner).expect(201);

      await createClinicalCarePermission(['LAB_RESULTS']);

      await request(app.getHttpServer())
        .get(`/health/documents/shared/${owner.id}`)
        .set(authorization(doctor.accessToken))
        .expect(403);
    });

    it('denies an expired permission', async () => {
      await uploadDocument(owner).expect(201);

      await createClinicalCarePermission(
        ['MEDICAL_DOCUMENTS'],
        new Date(Date.now() - 60_000),
      );

      await request(app.getHttpServer())
        .get(`/health/documents/shared/${owner.id}`)
        .set(authorization(doctor.accessToken))
        .expect(403);
    });

    it('does not allow shared access to archived documents', async () => {
      const uploaded = await uploadDocument(owner).expect(201);

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .patch(
          `/health/documents/${uploaded.body.id}/archive`,
        )
        .set(authorization(owner.accessToken))
        .expect(200);

      await request(app.getHttpServer())
        .get(`/health/documents/shared/${owner.id}`)
        .query({ status: DocumentStatus.ARCHIVED })
        .set(authorization(doctor.accessToken))
        .expect(403);
    });
  });

  // ---------------------------------------------------------
  // READ ONE
  // ---------------------------------------------------------

  describe('GET /health/documents/:id', () => {
    it('allows the owner to read document metadata', async () => {
      const uploaded = await uploadDocument(owner).expect(201);

      const response = await request(app.getHttpServer())
        .get(`/health/documents/${uploaded.body.id}`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.id).toBe(uploaded.body.id);
      expect(response.body.userId).toBe(owner.id);

      expect(response.body).not.toHaveProperty('storageKey');
      expect(response.body).not.toHaveProperty('checksum');
    });

    it('does not disclose another user’s document', async () => {
      const uploaded = await uploadDocument(owner).expect(201);

      const inaccessible = await request(app.getHttpServer())
        .get(`/health/documents/${uploaded.body.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);

      const missing = await request(app.getHttpServer())
        .get('/health/documents/nonexistent-document-id')
        .set(authorization(doctor.accessToken))
        .expect(404);

      expect(inaccessible.body.message).toBe(
        missing.body.message,
      );
    });

    it('allows a clinician with an active document scope', async () => {
      const uploaded = await uploadDocument(owner).expect(201);

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(`/health/documents/${uploaded.body.id}`)
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.body.id).toBe(uploaded.body.id);
    });

    it('denies a clinician with another scope', async () => {
      const uploaded = await uploadDocument(owner).expect(201);

      await createClinicalCarePermission(['MEASUREMENTS']);

      await request(app.getHttpServer())
        .get(`/health/documents/${uploaded.body.id}`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });
  });

  // ---------------------------------------------------------
  // DOWNLOAD
  // ---------------------------------------------------------

  describe('GET /health/documents/:id/download', () => {
    it('allows the owner to download the original file', async () => {
      const uploaded = await uploadDocument(owner).expect(201);

      const response = await request(app.getHttpServer())
        .get(
          `/health/documents/${uploaded.body.id}/download`,
        )
        .set(authorization(owner.accessToken))
        .buffer(true)
        .parse((incoming, callback) => {
          const chunks: Buffer[] = [];

          incoming.on('data', (chunk: Buffer | string) => {
            chunks.push(
              Buffer.isBuffer(chunk)
                ? chunk
                : Buffer.from(chunk),
            );
          });

          incoming.on('end', () => {
            callback(null, Buffer.concat(chunks));
          });

          incoming.on('error', (error: Error) => {
  callback(error, undefined);
});
        })
        .expect(200);

      expect(Buffer.isBuffer(response.body)).toBe(true);
      expect(response.body).toEqual(PDF_FIXTURE);
      expect(response.headers['content-type']).toContain(
        'application/pdf',
      );
      expect(response.headers['content-disposition']).toContain(
        'attachment;',
      );
      expect(response.headers['cache-control']).toContain(
        'no-store',
      );
    });

    it('denies a clinician without permission before opening storage', async () => {
      const uploaded = await uploadDocument(owner).expect(201);

      const openSpy = vi.spyOn(storage, 'openReadStream');

      await request(app.getHttpServer())
        .get(
          `/health/documents/${uploaded.body.id}/download`,
        )
        .set(authorization(doctor.accessToken))
        .expect(404);

      expect(openSpy).not.toHaveBeenCalled();

      openSpy.mockRestore();
    });

    it('allows a clinician with active MEDICAL_DOCUMENTS permission', async () => {
      const uploaded = await uploadDocument(owner).expect(201);

      await createClinicalCarePermission();

      const response = await request(app.getHttpServer())
        .get(
          `/health/documents/${uploaded.body.id}/download`,
        )
        .set(authorization(doctor.accessToken))
        .expect(200);

      expect(response.headers['content-type']).toContain(
        'application/pdf',
      );
    });

    it('does not download archived documents', async () => {
      const uploaded = await uploadDocument(owner).expect(201);

      await request(app.getHttpServer())
        .patch(
          `/health/documents/${uploaded.body.id}/archive`,
        )
        .set(authorization(owner.accessToken))
        .expect(200);

      await request(app.getHttpServer())
        .get(
          `/health/documents/${uploaded.body.id}/download`,
        )
        .set(authorization(owner.accessToken))
        .expect(404);
    });
  });

  // ---------------------------------------------------------
  // ARCHIVE
  // ---------------------------------------------------------

  describe('PATCH /health/documents/:id/archive', () => {
    it('archives a document without deleting its private file', async () => {
      const uploaded = await uploadDocument(owner).expect(201);

      const before = await prisma.medicalDocument.findUnique({
        where: { id: uploaded.body.id },
      });

      const response = await request(app.getHttpServer())
        .patch(
          `/health/documents/${uploaded.body.id}/archive`,
        )
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body.status).toBe(
        DocumentStatus.ARCHIVED,
      );

      const after = await prisma.medicalDocument.findUnique({
        where: { id: uploaded.body.id },
      });

      expect(after?.status).toBe(DocumentStatus.ARCHIVED);
      expect(after?.storageKey).toBe(before?.storageKey);

      await expectStoredEncrypted(before!.storageKey);

      const defaultList = await request(app.getHttpServer())
        .get('/health/documents')
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(defaultList.body.data).toHaveLength(0);

      const archivedList = await request(app.getHttpServer())
        .get('/health/documents')
        .query({ status: DocumentStatus.ARCHIVED })
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(archivedList.body.data).toHaveLength(1);
    });

    it('records an archive audit event', async () => {
      const uploaded = await uploadDocument(owner).expect(201);

      await request(app.getHttpServer())
        .patch(
          `/health/documents/${uploaded.body.id}/archive`,
        )
        .set(authorization(owner.accessToken))
        .expect(200);

      const auditEvents = await getAuditEvents(
        uploaded.body.id,
      );

      expect(
        auditEvents.some(
          (event) =>
            event.action === AuditAction.UPDATE &&
            (event.metadata as { operation?: string })?.operation ===
              'medical_document_archived',
        ),
      ).toBe(true);
    });

    it('does not allow a clinician to archive a document', async () => {
      const uploaded = await uploadDocument(owner).expect(201);

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .patch(
          `/health/documents/${uploaded.body.id}/archive`,
        )
        .set(authorization(doctor.accessToken))
        .expect(404);

      const stored = await prisma.medicalDocument.findUnique({
        where: { id: uploaded.body.id },
      });

      expect(stored?.status).toBe(DocumentStatus.UPLOADED);
    });
  });


  // ---------------------------------------------------------
  // PATIENT OBSERVATION REVIEW
  // ---------------------------------------------------------

  describe('Patient observation review PostgreSQL E2E', () => {
    type ObservationSeed = {
      testName: string;
      value: string;
      unit?: string | null;
      referenceRange?: string | null;
      reportedFlag?: string | null;
    };

    async function createReviewFixture(seeds: ObservationSeed[]) {
      const uploaded = await uploadDocument(owner).expect(201);
      const documentId = uploaded.body.id as string;

      const extraction = await prisma.documentExtraction.create({
        data: {
          documentId,
          status: ExtractionStatus.NEEDS_REVIEW,
          processingVersion: 'review-e2e-v1',
        },
      });

      const observations = await Promise.all(
        seeds.map((seed, position) =>
          prisma.documentObservation.create({
            data: {
              extractionId: extraction.id,
              position,
              originalTestName: seed.testName,
              originalValue: seed.value,
              originalUnit: seed.unit ?? null,
              originalReferenceRange: seed.referenceRange ?? null,
              originalReportedFlag: seed.reportedFlag ?? null,
              originalEvidence:
                `${seed.testName} ${seed.value}` +
                (seed.unit ? ` ${seed.unit}` : ''),
              sourcePage: 1,
              reviewStatus:
                DocumentObservationStatus.PENDING_REVIEW,
            },
          }),
        ),
      );

      await prisma.medicalDocument.update({
        where: { id: documentId },
        data: {
          status: DocumentStatus.AWAITING_REVIEW,
        },
      });

      return {
        documentId,
        extractionId: extraction.id,
        observations,
      };
    }

    it('returns original evidence and pending observations only to the owner', async () => {
      const fixture = await createReviewFixture([
        {
          testName: 'Hemoglobin',
          value: '13.5',
          unit: 'g/dL',
          referenceRange: '12.0 - 16.0',
        },
      ]);

      const response = await request(app.getHttpServer())
        .get(`/health/documents/${fixture.documentId}/observations`)
        .set(authorization(owner.accessToken))
        .expect(200);

      expect(response.body).toMatchObject({
        documentId: fixture.documentId,
        documentStatus: DocumentStatus.AWAITING_REVIEW,
        extractionStatus: ExtractionStatus.NEEDS_REVIEW,
      });

      expect(response.body.observations).toHaveLength(1);
      expect(response.body.observations[0]).toMatchObject({
        id: fixture.observations[0].id,
        position: 0,
        original: {
          testName: 'Hemoglobin',
          value: '13.5',
          unit: 'g/dL',
          referenceRange: '12.0 - 16.0',
          sourcePage: 1,
        },
        reviewStatus: DocumentObservationStatus.PENDING_REVIEW,
        reviews: [],
      });

      // Even a clinician with document-sharing permission does not
      // receive this patient-only structured review endpoint.
      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .get(`/health/documents/${fixture.documentId}/observations`)
        .set(authorization(doctor.accessToken))
        .expect(404);
    });

    it('confirms an observation and promotes it without finalizing other pending observations', async () => {
      const fixture = await createReviewFixture([
        {
          testName: 'Hemoglobin',
          value: '13.5',
          unit: 'g/dL',
          referenceRange: '12.0 - 16.0',
        },
        {
          testName: 'Ferritin',
          value: '18',
          unit: 'ng/mL',
          referenceRange: '15 - 150',
          reportedFlag: 'LOW',
        },
      ]);

      const observation = fixture.observations[0];

      const response = await request(app.getHttpServer())
        .post(
          `/health/documents/${fixture.documentId}` +
          `/observations/${observation.id}/review`,
        )
        .set(authorization(owner.accessToken))
        .send({
          action: DocumentObservationReviewAction.CONFIRMED,
        })
        .expect(200);

      expect(response.body).toMatchObject({
        observationId: observation.id,
        reviewStatus: DocumentObservationStatus.USER_CONFIRMED,
        remainingPending: 1,
        extractionCompleted: false,
        laboratoryResultId: expect.any(String),
      });

      const promoted = await prisma.laboratoryResult.findUnique({
        where: {
          sourceObservationId: observation.id,
        },
      });

      expect(promoted).not.toBeNull();
      expect(promoted?.userId).toBe(owner.id);
      expect(promoted?.sourceDocumentId).toBe(fixture.documentId);
      expect(promoted?.source).toBe(RecordSource.AI_EXTRACTED);
      expect(promoted?.verification).toBe(
        VerificationStatus.USER_CONFIRMED,
      );
      expect(promoted?.testName).toBe('Hemoglobin');
      expect(promoted?.value?.toString()).toBe('13.5');
      expect(promoted?.textValue).toBeNull();

      const storedObservation =
        await prisma.documentObservation.findUniqueOrThrow({
          where: { id: observation.id },
        });

      expect(storedObservation.originalValue).toBe('13.5');
      expect(storedObservation.reviewedValue).toBe('13.5');
      expect(storedObservation.reviewedById).toBe(owner.id);
      expect(storedObservation.reviewedAt).toBeInstanceOf(Date);

      const history =
        await prisma.documentObservationReview.findMany({
          where: { observationId: observation.id },
        });

      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        actorId: owner.id,
        reviewerRole: DocumentObservationReviewerRole.PATIENT,
        action: DocumentObservationReviewAction.CONFIRMED,
      });

      const document = await prisma.medicalDocument.findUniqueOrThrow({
        where: { id: fixture.documentId },
      });

      const extraction =
        await prisma.documentExtraction.findUniqueOrThrow({
          where: { id: fixture.extractionId },
        });

      expect(document.status).toBe(DocumentStatus.AWAITING_REVIEW);
      expect(extraction.status).toBe(ExtractionStatus.NEEDS_REVIEW);
      expect(extraction.reviewedAt).toBeNull();
    });

    it('stores corrections separately and preserves the original extraction evidence', async () => {
      const fixture = await createReviewFixture([
        {
          testName: 'Hemoglobin',
          value: '13.5',
          unit: 'g/dL',
          referenceRange: '12.0 - 16.0',
        },
      ]);

      const observation = fixture.observations[0];

      const response = await request(app.getHttpServer())
        .post(
          `/health/documents/${fixture.documentId}` +
          `/observations/${observation.id}/review`,
        )
        .set(authorization(owner.accessToken))
        .send({
          action: DocumentObservationReviewAction.CORRECTED,
          value: '14.1',
          reviewNote: 'Corrected after checking the original report.',
        })
        .expect(200);

      expect(response.body).toMatchObject({
        reviewStatus: DocumentObservationStatus.USER_CORRECTED,
        remainingPending: 0,
        extractionCompleted: true,
        laboratoryResultId: expect.any(String),
      });

      const storedObservation =
        await prisma.documentObservation.findUniqueOrThrow({
          where: { id: observation.id },
        });

      expect(storedObservation.originalTestName).toBe('Hemoglobin');
      expect(storedObservation.originalValue).toBe('13.5');
      expect(storedObservation.originalUnit).toBe('g/dL');

      expect(storedObservation.reviewedTestName).toBe('Hemoglobin');
      expect(storedObservation.reviewedValue).toBe('14.1');
      expect(storedObservation.reviewedUnit).toBe('g/dL');
      expect(storedObservation.reviewedReferenceRange).toBe(
        '12.0 - 16.0',
      );

      const promoted = await prisma.laboratoryResult.findUniqueOrThrow({
        where: {
          sourceObservationId: observation.id,
        },
      });

      expect(promoted.value?.toString()).toBe('14.1');
      expect(promoted.textValue).toBeNull();
      expect(promoted.unit).toBe('g/dL');

      const history =
        await prisma.documentObservationReview.findMany({
          where: { observationId: observation.id },
        });

      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        action: DocumentObservationReviewAction.CORRECTED,
        reviewerRole: DocumentObservationReviewerRole.PATIENT,
        reviewedValue: '14.1',
        reviewNote: 'Corrected after checking the original report.',
      });

      const document = await prisma.medicalDocument.findUniqueOrThrow({
        where: { id: fixture.documentId },
      });

      const extraction =
        await prisma.documentExtraction.findUniqueOrThrow({
          where: { id: fixture.extractionId },
        });

      expect(document.status).toBe(DocumentStatus.CONFIRMED);
      expect(extraction.status).toBe(ExtractionStatus.COMPLETED);
      expect(extraction.reviewedBy).toBe(owner.id);
      expect(extraction.reviewedAt).toBeInstanceOf(Date);

      // Audit metadata must not contain the extracted/reviewed medical value,
      // original evidence, or the patient's review note.
      const auditEvents = await getAuditEvents(fixture.documentId);
      const auditMetadata = JSON.stringify(
        auditEvents.map((event) => event.metadata),
      );

      expect(auditMetadata).not.toContain('14.1');
      expect(auditMetadata).not.toContain('Hemoglobin 13.5 g/dL');
      expect(auditMetadata).not.toContain(
        'Corrected after checking the original report.',
      );
    });

    it('rejects an observation without creating a laboratory result', async () => {
      const fixture = await createReviewFixture([
        {
          testName: 'Vitamin D',
          value: '24',
          unit: 'ng/mL',
          referenceRange: '20 - 50',
        },
      ]);

      const observation = fixture.observations[0];

      const response = await request(app.getHttpServer())
        .post(
          `/health/documents/${fixture.documentId}` +
          `/observations/${observation.id}/review`,
        )
        .set(authorization(owner.accessToken))
        .send({
          action: DocumentObservationReviewAction.REJECTED,
          reviewNote: 'Does not match the source report.',
        })
        .expect(200);

      expect(response.body).toMatchObject({
        reviewStatus: DocumentObservationStatus.REJECTED,
        remainingPending: 0,
        extractionCompleted: true,
        laboratoryResultId: null,
      });

      expect(
        await prisma.laboratoryResult.findUnique({
          where: { sourceObservationId: observation.id },
        }),
      ).toBeNull();

      const storedObservation =
        await prisma.documentObservation.findUniqueOrThrow({
          where: { id: observation.id },
        });

      expect(storedObservation.reviewStatus).toBe(
        DocumentObservationStatus.REJECTED,
      );
      expect(storedObservation.reviewedValue).toBeNull();
      expect(storedObservation.originalValue).toBe('24');

      const history =
        await prisma.documentObservationReview.findMany({
          where: { observationId: observation.id },
        });

      expect(history).toHaveLength(1);
      expect(history[0].action).toBe(
        DocumentObservationReviewAction.REJECTED,
      );

      const document = await prisma.medicalDocument.findUniqueOrThrow({
        where: { id: fixture.documentId },
      });

      const extraction =
        await prisma.documentExtraction.findUniqueOrThrow({
          where: { id: fixture.extractionId },
        });

      expect(document.status).toBe(DocumentStatus.CONFIRMED);
      expect(extraction.status).toBe(ExtractionStatus.COMPLETED);
    });

    it('preserves qualitative laboratory values as text rather than coercing them to decimals', async () => {
      const fixture = await createReviewFixture([
        {
          testName: 'Qualitative marker',
          value: 'Below detection limit',
        },
      ]);

      const observation = fixture.observations[0];

      await request(app.getHttpServer())
        .post(
          `/health/documents/${fixture.documentId}` +
          `/observations/${observation.id}/review`,
        )
        .set(authorization(owner.accessToken))
        .send({
          action: DocumentObservationReviewAction.CONFIRMED,
        })
        .expect(200);

      const promoted = await prisma.laboratoryResult.findUniqueOrThrow({
        where: {
          sourceObservationId: observation.id,
        },
      });

      expect(promoted.value).toBeNull();
      expect(promoted.textValue).toBe('Below detection limit');
    });

    it('rejects repeated and concurrent reviews without duplicating history or results', async () => {
      const fixture = await createReviewFixture([
        {
          testName: 'Ferritin',
          value: '18',
          unit: 'ng/mL',
        },
      ]);

      const observation = fixture.observations[0];
      const url =
        `/health/documents/${fixture.documentId}` +
        `/observations/${observation.id}/review`;

      const sendConfirmation = () =>
        request(app.getHttpServer())
          .post(url)
          .set(authorization(owner.accessToken))
          .send({
            action: DocumentObservationReviewAction.CONFIRMED,
          });

      const responses = await Promise.all([
        sendConfirmation(),
        sendConfirmation(),
      ]);

      expect(
        responses.map((response) => response.status).sort(
          (a, b) => a - b,
        ),
      ).toEqual([200, 409]);

      expect(
        await prisma.documentObservationReview.count({
          where: { observationId: observation.id },
        }),
      ).toBe(1);

      expect(
        await prisma.laboratoryResult.count({
          where: {
            sourceObservationId: observation.id,
          },
        }),
      ).toBe(1);

      // A later retry must also be rejected.
      await sendConfirmation().expect(409);

      expect(
        await prisma.documentObservationReview.count({
          where: { observationId: observation.id },
        }),
      ).toBe(1);
    });

    it('does not allow a shared clinician to review or mutate patient observations', async () => {
      const fixture = await createReviewFixture([
        {
          testName: 'Hemoglobin',
          value: '13.5',
          unit: 'g/dL',
        },
      ]);

      const observation = fixture.observations[0];

      await createClinicalCarePermission();

      await request(app.getHttpServer())
        .post(
          `/health/documents/${fixture.documentId}` +
          `/observations/${observation.id}/review`,
        )
        .set(authorization(doctor.accessToken))
        .send({
          action: DocumentObservationReviewAction.CONFIRMED,
        })
        .expect(404);

      expect(
        await prisma.documentObservationReview.count({
          where: { observationId: observation.id },
        }),
      ).toBe(0);

      expect(
        await prisma.laboratoryResult.count({
          where: {
            sourceObservationId: observation.id,
          },
        }),
      ).toBe(0);

      const document = await prisma.medicalDocument.findUniqueOrThrow({
        where: { id: fixture.documentId },
      });

      expect(document.status).toBe(DocumentStatus.AWAITING_REVIEW);
    });
  });

  // ---------------------------------------------------------
  // AUDIT PRIVACY
  // ---------------------------------------------------------

  describe('Audit privacy', () => {
    it('does not store filenames, storage keys or checksums in audit metadata', async () => {
      const uploaded = await uploadDocument(owner, {
        filename: 'confidential-patient-laboratory-report.pdf',
      }).expect(201);

      const stored = await prisma.medicalDocument.findUnique({
        where: { id: uploaded.body.id },
      });

      const events = await getAuditEvents(uploaded.body.id);
      const serialized = JSON.stringify(
        events.map((event) => event.metadata),
      );

      expect(serialized).not.toContain(
        'confidential-patient-laboratory-report.pdf',
      );
      expect(serialized).not.toContain(stored!.storageKey);
      expect(serialized).not.toContain(stored!.checksum);
    });
  });
});
