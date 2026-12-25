import type { INestApplication } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import request from 'supertest';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { buffer } from 'node:stream/consumers';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  DocumentOutboxStatus,
  DocumentStatus,
  DocumentType,
  ExtractionStatus,
} from '../src/generated/prisma/client.js';

import {
  ConsentPolicyStatus,
  ConsentType,
} from '../src/generated/prisma/enums.js';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { startsAsEncryptedFile } from '../src/modules/private-storage/encryption/encrypted-file.format.js';
import { LocalPrivateStorageService } from '../src/modules/private-storage/local-private-storage.service.js';

import { DOCUMENT_PROCESSING_QUEUE } from '../src/modules/document-processing/document-processing.constants.js';

import { createTestApp } from './helpers/create-test-app.js';
import {
  extractVerificationToken,
  waitForVerificationEmail,
} from './helpers/mailpit.js';
import { createTestAccount, type TestAccount } from './helpers/test-account.js';
import { createLabReportPdf } from './helpers/lab-report-pdf.js';

interface TestUser {
  id: string;
  email: string;
  accessToken: string;
}

interface ExtractedObservation {
  testName: string;
  originalValue: string;
  unit: string | null;
  referenceRange: string | null;
  reportedFlag: string | null;
  sourcePage: number;
  evidence: string;
}

interface ExtractedData {
  documentTypeHint: string | null;
  pageCount: number;
  pages: Array<{
    pageNumber: number;
    extractionMethod: string;
    characterCount: number;
    ocrConfidence: number | null;
  }>;
  laboratoryResults: ExtractedObservation[];
  warnings: string[];
}

describe('Document Processing Real Integration E2E', () => {
  let app!: INestApplication;
  let prisma!: PrismaService;
  let storage!: LocalPrivateStorageService;
  let queue!: Queue;

  let owner!: TestUser;
  let account!: TestAccount;

  let storageRoot!: string;
  let consentPolicyId: string | undefined;

  let previousStorageRoot: string | undefined;
  let previousMaxSize: string | undefined;

  const pdf = createLabReportPdf();

  function authorization(token: string) {
    return {
      Authorization: `Bearer ${token}`,
    };
  }

  async function createVerifiedOwner(): Promise<TestUser> {
    account = createTestAccount();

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

    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .set('User-Agent', 'FEMME-Document-Processing-E2E')
      .send(account)
      .expect(200);

    const user = await prisma.user.findUnique({
      where: { email: account.email },
      select: { id: true, email: true },
    });

    if (!user) {
      throw new Error('Verified E2E owner was not found.');
    }

    return {
      id: user.id,
      email: user.email,
      accessToken: login.body.accessToken,
    };
  }

  async function grantDocumentReviewConsent(): Promise<void> {
    const policy = await prisma.consentPolicy.create({
      data: {
        type: ConsentType.DOCUMENT_PROCESSING,
        purposeKey: 'DOCUMENT_REVIEW',
        version: `e2e-${createHash('sha256')
          .update(`${owner.id}:${Date.now()}`)
          .digest('hex')
          .slice(0, 16)}`,
        title: 'FEMME E2E Document Processing Consent',
        summary: 'Synthetic test policy for document processing.',
        policyText:
          'This is a test-only policy. It authorizes processing of a synthetic laboratory document in the FEMME E2E environment.',
        status: ConsentPolicyStatus.ACTIVE,
        effectiveAt: new Date(Date.now() - 1_000),
      },
    });

    consentPolicyId = policy.id;

    const grant = await request(app.getHttpServer())
      .post('/consent/grant')
      .set(authorization(owner.accessToken))
      .send({
        policyId: policy.id,
        accepted: true,
      })
      .expect(201);

    expect(grant.body.status).toBe('GRANTED');
    expect(grant.body.policyId).toBe(policy.id);
  }

  async function cleanupDocuments(): Promise<void> {
    if (!owner?.id || !prisma) {
      return;
    }

    const documents = await prisma.medicalDocument.findMany({
      where: { userId: owner.id },
      select: { storageKey: true },
    });

    for (const document of documents) {
      await storage.delete(document.storageKey);
    }

    await prisma.medicalDocument.deleteMany({
      where: { userId: owner.id },
    });
  }

  async function waitForExtraction(
    documentId: string,
    extractionId: string,
    timeoutMs = 60_000,
  ) {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      const [extraction, document, outbox] = await Promise.all([
        prisma.documentExtraction.findUnique({
          where: { id: extractionId },
        }),
        prisma.medicalDocument.findUnique({
          where: { id: documentId },
        }),
        prisma.documentProcessingOutbox.findUnique({
          where: { extractionId },
        }),
      ]);

      if (!extraction || !document || !outbox) {
        throw new Error(
          'Document-processing records disappeared during execution.',
        );
      }

      if (extraction.status === ExtractionStatus.FAILED) {
        throw new Error(
          `Document extraction failed: ${extraction.failureReason ?? 'unknown failure'}`,
        );
      }

      if (
        extraction.status === ExtractionStatus.NEEDS_REVIEW &&
        document.status === DocumentStatus.AWAITING_REVIEW &&
        outbox.status === DocumentOutboxStatus.PUBLISHED
      ) {
        return { extraction, document, outbox };
      }

      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    const state = await prisma.documentExtraction.findUnique({
      where: { id: extractionId },
      select: {
        status: true,
        failureReason: true,
        processingVersion: true,
      },
    });

    throw new Error(
      `Timed out waiting for document extraction. Last state: ${JSON.stringify(state)}`,
    );
  }

  beforeAll(async () => {
    if (
      !process.env.FEMME_INTELLIGENCE_URL ||
      !process.env.FEMME_INTELLIGENCE_TOKEN
    ) {
      throw new Error(
        'FEMME_INTELLIGENCE_URL and FEMME_INTELLIGENCE_TOKEN must be configured in .env.e2e.',
      );
    }

    previousStorageRoot = process.env.FEMME_PRIVATE_STORAGE_ROOT;

    previousMaxSize = process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES;

    storageRoot = await mkdtemp(
      path.join(tmpdir(), 'femme-document-processing-e2e-'),
    );

    process.env.FEMME_PRIVATE_STORAGE_ROOT = storageRoot;
    process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES = String(25 * 1024 * 1024);

    app = await createTestApp();

    prisma = app.get(PrismaService);
    storage = app.get(LocalPrivateStorageService);
    queue = app.get<Queue>(getQueueToken(DOCUMENT_PROCESSING_QUEUE));

    owner = await createVerifiedOwner();
  }, 120_000);

  afterAll(async () => {
    try {
      if (prisma && owner) {
        await cleanupDocuments();

        if (account?.email) {
          await prisma.user.deleteMany({
            where: { email: account.email },
          });
        }

        if (consentPolicyId) {
          await prisma.consentPolicy.deleteMany({
            where: { id: consentPolicyId },
          });
        }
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
        process.env.FEMME_PRIVATE_STORAGE_ROOT = previousStorageRoot;
      }

      if (previousMaxSize === undefined) {
        delete process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES;
      } else {
        process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES = previousMaxSize;
      }
    }
  }, 120_000);

  it('processes a patient-authorized laboratory PDF through PostgreSQL, BullMQ and Python', async () => {
    await grantDocumentReviewConsent();

    const uploaded = await request(app.getHttpServer())
      .post('/health/documents')
      .set(authorization(owner.accessToken))
      .field('type', DocumentType.LAB_REPORT)
      .attach('file', pdf, {
        filename: 'synthetic-laboratory-report.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    const documentId = uploaded.body.id as string;

    expect(uploaded.body.status).toBe(DocumentStatus.UPLOADED);

    const storedDocument = await prisma.medicalDocument.findUniqueOrThrow({
      where: { id: documentId },
    });

    expect(storedDocument.checksum).toBe(
      createHash('sha256').update(pdf).digest('hex'),
    );

    // Encrypted on disk; the intelligence service receives the original (M5.1).
    expect(startsAsEncryptedFile(await readFile(path.join(storageRoot, storedDocument.storageKey)))).toBe(true);
    expect(await buffer(await storage.openReadStream(storedDocument.storageKey))).toEqual(pdf);

    const requested = await request(app.getHttpServer())
      .post(`/health/documents/${documentId}/process`)
      .set(authorization(owner.accessToken))
      .expect(202);

    expect(requested.body).toMatchObject({
      documentId,
      status: ExtractionStatus.PENDING,
      dispatchStatus: 'PENDING',
    });

    const extractionId = requested.body.extractionId as string;

    const initialOutbox = await prisma.documentProcessingOutbox.findUnique({
      where: { extractionId },
    });

    expect(initialOutbox).not.toBeNull();

    const result = await waitForExtraction(documentId, extractionId);

    expect(result.extraction.status).toBe(ExtractionStatus.NEEDS_REVIEW);

    expect(result.document.status).toBe(DocumentStatus.AWAITING_REVIEW);

    expect(result.outbox.status).toBe(DocumentOutboxStatus.PUBLISHED);

    expect(result.extraction.processingVersion).toBe(
      'femme-local-doc-intelligence/0.4.0',
    );

    expect(result.extraction.confidence).toBeNull();

    const data = result.extraction.extractedData as unknown as ExtractedData;

    expect(data.documentTypeHint).toBe('LAB_REPORT');
    expect(data.pageCount).toBe(1);
    expect(data.pages).toHaveLength(1);

    expect(data.pages[0]).toMatchObject({
      pageNumber: 1,
      extractionMethod: 'embedded_text',
    });

    expect(data.pages[0].characterCount).toBeGreaterThan(40);

    expect(data.laboratoryResults).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          testName: 'Hemoglobin',
          originalValue: '13.5',
          unit: 'g/dL',
          referenceRange: '12.0 - 16.0',
          sourcePage: 1,
        }),
        expect.objectContaining({
          testName: 'Ferritin',
          originalValue: '18',
          unit: 'ng/mL',
          referenceRange: '15 - 150',
          reportedFlag: 'LOW',
          sourcePage: 1,
        }),
        expect.objectContaining({
          testName: 'Vitamin D',
          originalValue: '24',
          unit: 'ng/mL',
          referenceRange: '20 - 50',
          sourcePage: 1,
        }),
      ]),
    );

    const persistedObservations = await prisma.documentObservation.findMany({
      where: { extractionId },
      orderBy: { position: 'asc' },
    });

    expect(persistedObservations).toHaveLength(data.laboratoryResults.length);

    expect(
      persistedObservations.map((observation) => ({
        position: observation.position,
        originalTestName: observation.originalTestName,
        originalValue: observation.originalValue,
        originalUnit: observation.originalUnit,
        originalReferenceRange: observation.originalReferenceRange,
        originalReportedFlag: observation.originalReportedFlag,
        originalEvidence: observation.originalEvidence,
        sourcePage: observation.sourcePage,
        reviewStatus: observation.reviewStatus,
      })),
    ).toEqual(
      data.laboratoryResults.map((result, position) => ({
        position,
        originalTestName: result.testName,
        originalValue: result.originalValue,
        originalUnit: result.unit ?? null,
        originalReferenceRange: result.referenceRange ?? null,
        originalReportedFlag: result.reportedFlag ?? null,
        originalEvidence: result.evidence,
        sourcePage: result.sourcePage,
        reviewStatus: 'PENDING_REVIEW',
      })),
    );

    expect(
      await prisma.documentObservationReview.count({
        where: {
          observationId: {
            in: persistedObservations.map((item) => item.id),
          },
        },
      }),
    ).toBe(0);

    expect(data.laboratoryResults).toHaveLength(3);

    const job = await queue.getJob(`document-extraction-${extractionId}`);

    expect(job).not.toBeNull();
    // The job payload carries identifiers only (never health content):
    // the extraction ID and the originating request's correlation ID (M0.5).
    expect(job?.data).toEqual({
      extractionId,
      correlationId: requested.headers['x-request-id'],
    });
    expect(await job!.getState()).toBe('completed');
  }, 90_000);
});
