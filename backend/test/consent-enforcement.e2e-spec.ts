import { randomUUID } from 'node:crypto';

import { Logger, type INestApplication } from '@nestjs/common';
import type { Job } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import {
  ConsentPolicyStatus,
  CyclePredictionType,
  DocumentStatus,
  DocumentType,
  ExtractionStatus,
} from '../src/generated/prisma/client.js';
import { CyclePredictionsService } from '../src/modules/cycle-predictions/cycle-predictions.service.js';
import { DOCUMENT_PROCESSING_JOB } from '../src/modules/document-processing/document-processing.constants.js';
import { DocumentExtractionProcessor } from '../src/modules/document-processing/document-extraction.processor.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { JsonLogger } from '../src/observability/json-logger.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';

/**
 * Withdrawal stops gated processing server-side (CON-002, M1.3), whatever
 * the client shows: new requests, reads of derived data, and work already
 * queued before the withdrawal. Authentication alone never substitutes for
 * consent.
 */
describe('Consent enforcement after withdrawal (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const userIds: string[] = [];
  const policyIds: string[] = [];

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function activePolicy(key: 'CYCLE_PREDICTION' | 'DOCUMENT_REVIEW') {
    const purpose = CONSENT_PURPOSES[key];
    const policy = await prisma.consentPolicy.create({
      data: {
        type: purpose.consentType,
        purposeKey: purpose.key,
        version: `e2e-${randomUUID()}`,
        title: `E2E ${purpose.title}`,
        summary: 'E2E enforcement policy.',
        policyText: 'E2E enforcement policy text.',
        status: ConsentPolicyStatus.ACTIVE,
        effectiveAt: new Date(Date.now() - 1_000),
      },
    });
    policyIds.push(policy.id);
    return policy;
  }

  async function signedIn() {
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    return { userId: account.userId, token: (await login(app, account)).accessToken };
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.consentPolicy.deleteMany({ where: { id: { in: policyIds } } });
    } finally {
      await app?.close();
    }
  });

  it('cycle predictions: authentication alone is not enough; withdrawal stops generation', async () => {
    const user = await signedIn();
    const predictions = app.get(CyclePredictionsService);
    const policy = await activePolicy('CYCLE_PREDICTION');
    const generate = () =>
      predictions.createPrediction(user.userId, {
        type: CyclePredictionType.NEXT_PERIOD,
        predictedDate: '2026-12-01',
        confidence: 0.8,
        algorithmVersion: 'e2e',
      });

    // Signed in, but no consent: refused.
    await expect(generate()).rejects.toThrow('Cycle prediction not found');

    const granted = await http()
      .post('/consent/grant')
      .set(bearer(user.token))
      .send({ policyId: policy.id, accepted: true })
      .expect(201);

    const prediction = await generate();
    await http().get(`/health/cycle-predictions/${prediction.id}`).set(bearer(user.token)).expect(200);

    await http().post(`/consent/${granted.body.id}/withdraw`).set(bearer(user.token)).expect(201);

    await expect(generate()).rejects.toThrow('Cycle prediction not found');

    // Current, specified behaviour (REP-039 gates generation): a prediction
    // made before withdrawal stays in her own records and visible to her.
    // Whether derived data should be hidden or deleted on withdrawal is open
    // decision DD-055; the consent centre states this to her.
    await http().get(`/health/cycle-predictions/${prediction.id}`).set(bearer(user.token)).expect(200);
    const centre = await http().get('/consent/centre').set(bearer(user.token)).expect(200);
    const cycle = centre.body.purposes.find((purpose: { key: string }) => purpose.key === 'CYCLE_PREDICTION');
    expect(cycle.decision.state).toBe('WITHDRAWN');
    expect(cycle.withdrawalNote).toContain('remain visible to you');
  });

  it('documents: a request after withdrawal is refused, and a job queued before it does not run', async () => {
    const user = await signedIn();
    const policy = await activePolicy('DOCUMENT_REVIEW');

    const granted = await http()
      .post('/consent/grant')
      .set(bearer(user.token))
      .send({ policyId: policy.id, accepted: true })
      .expect(201);

    // Work queued while consent was active (written directly, without the
    // outbox, so only this test drives the worker).
    const document = await prisma.medicalDocument.create({
      data: {
        ...WORKFLOW_PROVENANCE.documentUpload,
        userId: user.userId,
        type: DocumentType.LAB_REPORT,
        status: DocumentStatus.PROCESSING,
        originalFilename: 'synthetic.pdf',
        mimeType: 'application/pdf',
        fileSize: BigInt(16),
        storageKey: `e2e-consent/${randomUUID()}.pdf`,
      },
    });
    const extraction = await prisma.documentExtraction.create({
      data: { documentId: document.id, status: ExtractionStatus.PENDING },
    });

    await http().post(`/consent/${granted.body.id}/withdraw`).set(bearer(user.token)).expect(201);

    // New request: refused server-side.
    const refused = await http().post(`/health/documents/${document.id}/process`).set(bearer(user.token));
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.status).toBeLessThan(500);

    // The queued job: the worker re-checks consent when it claims the job.
    const processor = app.get(DocumentExtractionProcessor);
    const result = await processor.process({
      name: DOCUMENT_PROCESSING_JOB,
      data: { extractionId: extraction.id },
      opts: { attempts: 1 },
      attemptsMade: 0,
    } as unknown as Job<{ extractionId: string }>);

    expect(result).toEqual({ extractionId: extraction.id, skipped: true });

    const after = await prisma.documentExtraction.findUniqueOrThrow({
      where: { id: extraction.id },
      include: { observations: true },
    });
    expect(after.status).toBe(ExtractionStatus.FAILED);
    expect(after.failureReason).toBe('DOCUMENT_REVIEW_CONSENT_NOT_ACTIVE');
    expect(after.observations).toEqual([]);
  });

  it('keeps health information and identities out of logs during consent flows', async () => {
    const lines: string[] = [];
    const logger = new JsonLogger({ level: 'debug', write: (line) => lines.push(line) });
    app.useLogger(logger);
    Logger.overrideLogger(logger);

    try {
      const account = await createVerifiedAccount(app, prisma);
      userIds.push(account.userId);
      const token = (await login(app, account)).accessToken;
      const policy = await activePolicy('DOCUMENT_REVIEW');

      const granted = await http().post('/consent/grant').set(bearer(token)).send({ policyId: policy.id, accepted: true }).expect(201);
      await http().get('/consent/centre').set(bearer(token)).expect(200);
      await http().get(`/consent/policies/${policy.id}`).set(bearer(token)).expect(200);
      await http().post(`/consent/${granted.body.id}/withdraw`).set(bearer(token)).expect(201);

      const document = await prisma.medicalDocument.create({
        data: {
          ...WORKFLOW_PROVENANCE.documentUpload,
          userId: account.userId,
          type: DocumentType.LAB_REPORT,
          originalFilename: 'thyroid-panel-private.pdf',
          mimeType: 'application/pdf',
          fileSize: BigInt(16),
          storageKey: `e2e-consent/${randomUUID()}.pdf`,
        },
      });
      await http().post(`/health/documents/${document.id}/process`).set(bearer(token));

      expect(lines.length).toBeGreaterThan(0);

      for (const line of lines) {
        expect(line).not.toContain(account.email);
        expect(line).not.toContain(account.password);
        expect(line).not.toContain(token);
        expect(line).not.toContain('thyroid-panel-private');
        expect(line).not.toContain(policy.policyText);
      }
    } finally {
      Logger.overrideLogger(true);
    }
  });
});
