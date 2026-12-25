import { type ChildProcess, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import type { INestApplication } from '@nestjs/common';
import { type Job, Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import {
  ConsentPolicyStatus,
  ConsentType,
  DocumentStatus,
  DocumentType,
  ExtractionStatus,
} from '../src/generated/prisma/client.js';
import {
  DOCUMENT_PROCESSING_JOB,
  DOCUMENT_PROCESSING_QUEUE,
  getRedisConnectionOptions,
} from '../src/modules/document-processing/document-processing.constants.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { writeStoredDocument } from './helpers/stored-document.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * NFR-002 (M0.5 W2, TD-24): a worker killed mid-job. The real processor runs
 * in a child process (`test/chaos/`) that is killed with SIGKILL; a second
 * worker process must recover the job through BullMQ's stall detection.
 * The intelligence service is a local stub the test controls, so the job is
 * provably in flight when the worker dies. Queue keys use an isolated prefix.
 */
describe('Worker crash recovery (NFR-002, e2e)', () => {
  const prefix = `femme-chaos-${randomUUID()}`;
  const workers = new Set<ChildProcess>();
  let app: INestApplication;
  let prisma: PrismaService;
  let queue: Queue;
  let stub: Server;
  let stubUrl: string;
  let storageRoot: string;
  let previousStorageRoot: string | undefined;
  let ownerId: string;
  let policyId: string;

  /** Intelligence stub: `hold` keeps the request open; `ok` answers with a valid extraction. */
  const intelligence = {
    mode: 'ok' as 'ok' | 'hold' | 'unavailable',
    hits: new Map<string, number>(),
    held: [] as ServerResponse[],
    checksums: new Map<string, string>(),
  };

  function answer(req: IncomingMessage, res: ServerResponse) {
    const extractionId = decodeURIComponent(req.url?.split('/').pop() ?? '');
    req.resume();
    req.on('end', () => {
      intelligence.hits.set(extractionId, (intelligence.hits.get(extractionId) ?? 0) + 1);
      if (intelligence.mode === 'hold') {
        intelligence.held.push(res);
        return;
      }
      if (intelligence.mode === 'unavailable') {
        res.writeHead(503).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        extractionId,
        processingVersion: 'chaos-stub-1',
        sha256: intelligence.checksums.get(extractionId),
        confidence: 0.9,
        extractedData: {
          pageCount: 1,
          pages: [{ pageNumber: 1, extractionMethod: 'TEXT', characterCount: 42, ocrConfidence: null }],
          laboratoryResults: [
            { testName: 'Haemoglobin', originalValue: '13.2', unit: 'g/dL', referenceRange: '12.0-15.5', evidence: 'Haemoglobin 13.2 g/dL', sourcePage: 1 },
            { testName: 'Ferritin', originalValue: '40', unit: 'ug/L', referenceRange: '15-150', evidence: 'Ferritin 40 ug/L', sourcePage: 1 },
          ],
          warnings: [],
        },
      }));
    });
  }

  function startWorker(options: { holdAfterProcess?: boolean; maxStalled?: number } = {}) {
    const child = spawn(process.execPath, [path.resolve(import.meta.dirname, 'chaos/start-worker.mjs')], {
      cwd: path.resolve(import.meta.dirname, '..'),
      env: {
        ...process.env,
        CHAOS_QUEUE_PREFIX: prefix,
        CHAOS_LOCK_MS: '2000',
        CHAOS_STALLED_MS: '1000',
        CHAOS_MAX_STALLED: String(options.maxStalled ?? 1),
        CHAOS_HOLD_AFTER_PROCESS: options.holdAfterProcess ? '1' : '0',
        FEMME_INTELLIGENCE_URL: stubUrl,
        FEMME_PRIVATE_STORAGE_ROOT: storageRoot,
      },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    workers.add(child);
    const messages: Array<{ type: string; result?: unknown }> = [];
    child.on('message', (message) => messages.push(message as { type: string }));
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    return {
      child,
      messages,
      ready: () => waitFor('worker ready', () => messages.some((m) => m.type === 'ready'), 60_000),
      kill: async () => {
        child.kill('SIGKILL');
        await exited;
        workers.delete(child);
      },
    };
  }

  async function waitFor<T>(what: string, probe: () => T | Promise<T>, timeoutMs = 30_000): Promise<NonNullable<T>> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await probe();
      if (value) return value as NonNullable<T>;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Timed out waiting for ${what}`);
  }

  /** A stored document with a PENDING extraction, as `requestProcessing` leaves it (no outbox row: the test enqueues). */
  async function pendingExtraction() {
    const content = Buffer.from(`%PDF-1.4 synthetic chaos document ${randomUUID()}`);
    const checksum = createHash('sha256').update(content).digest('hex');
    const storageKey = `documents/${randomUUID()}.pdf`;
    await writeStoredDocument(storageRoot, storageKey, content);
    const document = await prisma.medicalDocument.create({
      data: {
        ...WORKFLOW_PROVENANCE.documentUpload,
        userId: ownerId,
        type: DocumentType.LAB_REPORT,
        status: DocumentStatus.UPLOADED,
        originalFilename: 'synthetic.pdf',
        mimeType: 'application/pdf',
        fileSize: BigInt(content.length),
        storageKey,
        checksum,
      },
    });
    const extraction = await prisma.documentExtraction.create({ data: { documentId: document.id, status: ExtractionStatus.PENDING } });
    intelligence.checksums.set(extraction.id, checksum);
    return { documentId: document.id, extractionId: extraction.id };
  }

  /** The production job options (`DocumentOutboxDispatcherService.dispatchEvent`). */
  function enqueue(extractionId: string) {
    return queue.add(DOCUMENT_PROCESSING_JOB, { extractionId }, {
      jobId: `document-extraction-${extractionId}`,
      attempts: 5,
      backoff: { type: 'exponential', delay: 3_000 },
      removeOnComplete: 1_000,
      removeOnFail: 5_000,
    });
  }

  async function auditCount(extractionId: string, operation: string) {
    return prisma.auditEvent.count({
      where: { resourceType: 'DOCUMENT_EXTRACTION', resourceId: extractionId, metadata: { path: ['operation'], equals: operation } },
    });
  }

  async function jobIn(jobId: string, state: 'completed' | 'failed'): Promise<Job | undefined> {
    const job = await queue.getJob(jobId);
    return job && (await job.getState()) === state ? job : undefined;
  }

  beforeAll(async () => {
    previousStorageRoot = process.env.FEMME_PRIVATE_STORAGE_ROOT;
    storageRoot = await mkdtemp(path.join(os.tmpdir(), 'femme-chaos-storage-'));
    await mkdir(path.join(storageRoot, 'documents'), { recursive: true });
    process.env.FEMME_PRIVATE_STORAGE_ROOT = storageRoot;

    stub = createServer(answer);
    await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve));
    stubUrl = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;

    app = await createTestApp();
    prisma = app.get(PrismaService);
    queue = new Queue(DOCUMENT_PROCESSING_QUEUE, { connection: getRedisConnectionOptions(), prefix });

    // The owner with an active document-review consent, granted through the API.
    const account = await createVerifiedAccount(app, prisma);
    ownerId = account.userId;
    const token = (await login(app, account)).accessToken;
    const policy = await prisma.consentPolicy.create({
      data: {
        type: ConsentType.DOCUMENT_PROCESSING,
        purposeKey: 'DOCUMENT_REVIEW',
        version: `chaos-${randomUUID().slice(0, 12)}`,
        title: 'FEMME E2E chaos document processing consent',
        summary: 'Synthetic test policy for worker crash recovery.',
        policyText: 'This is a test-only policy. It authorizes processing of synthetic documents in the FEMME E2E environment.',
        status: ConsentPolicyStatus.ACTIVE,
        effectiveAt: new Date(Date.now() - 1_000),
      },
    });
    policyId = policy.id;
    await request(app.getHttpServer()).post('/consent/grant').set({ Authorization: `Bearer ${token}` })
      .send({ policyId, accepted: true }).expect(201);
  }, 60_000);

  afterEach(async () => {
    for (const res of intelligence.held.splice(0)) res.destroy();
    intelligence.mode = 'ok';
    await Promise.all([...workers].map(async (child) => {
      child.kill('SIGKILL');
      await new Promise((resolve) => (child.exitCode === null ? child.once('exit', resolve) : resolve(undefined)));
    }));
    workers.clear();
  });

  afterAll(async () => {
    try {
      await queue?.obliterate({ force: true });
      await queue?.close();
      if (prisma) {
        await prisma.user.deleteMany({ where: { id: ownerId } });
        await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
      }
    } finally {
      await app?.close();
      await new Promise((resolve) => stub?.close(resolve));
      await rm(storageRoot, { recursive: true, force: true });
      if (previousStorageRoot === undefined) delete process.env.FEMME_PRIVATE_STORAGE_ROOT;
      else process.env.FEMME_PRIVATE_STORAGE_ROOT = previousStorageRoot;
    }
  });

  it('recovers a job whose worker was killed mid-flight: one result, no duplicates', async () => {
    const { documentId, extractionId } = await pendingExtraction();
    const jobId = `document-extraction-${extractionId}`;
    intelligence.mode = 'hold';

    const first = startWorker();
    await first.ready();
    await enqueue(extractionId);
    await waitFor('the first intelligence call', () => intelligence.hits.get(extractionId) === 1);

    // Mid-flight: started and committed as PROCESSING, the intelligence call open.
    expect(await prisma.documentExtraction.findUniqueOrThrow({ where: { id: extractionId } })).toMatchObject({ status: ExtractionStatus.PROCESSING });
    await first.kill();

    intelligence.mode = 'ok';
    const second = startWorker();
    await second.ready();
    const job = await waitFor('the job to complete on the second worker', () => jobIn(jobId, 'completed'), 60_000);

    expect(job.returnvalue).toEqual({ extractionId, status: 'NEEDS_REVIEW' });
    expect(job.stalledCounter).toBe(1);
    expect(intelligence.hits.get(extractionId)).toBe(2);
    expect(await prisma.documentExtraction.findUniqueOrThrow({ where: { id: extractionId } })).toMatchObject({ status: ExtractionStatus.NEEDS_REVIEW, failureReason: null });
    expect(await prisma.medicalDocument.findUniqueOrThrow({ where: { id: documentId } })).toMatchObject({ status: DocumentStatus.AWAITING_REVIEW });
    expect(await prisma.documentObservation.count({ where: { extractionId } })).toBe(2);
    expect(await auditCount(extractionId, 'document_extraction_started')).toBe(2);
    expect(await auditCount(extractionId, 'document_extraction_completed')).toBe(1);
    expect(await auditCount(extractionId, 'document_extraction_failed')).toBe(0);
    expect(await prisma.documentProcessingOutbox.count({ where: { extractionId } })).toBe(0);
  }, 120_000);

  it('skips a redelivered job whose result was committed before the crash', async () => {
    const { documentId, extractionId } = await pendingExtraction();
    const jobId = `document-extraction-${extractionId}`;

    const first = startWorker({ holdAfterProcess: true });
    await first.ready();
    await enqueue(extractionId);
    await waitFor('the processor to commit its result', () => first.messages.some((m) => m.type === 'processed'));

    // Committed, but BullMQ never acknowledged the job.
    expect(await prisma.documentExtraction.findUniqueOrThrow({ where: { id: extractionId } })).toMatchObject({ status: ExtractionStatus.NEEDS_REVIEW });
    expect(await (await queue.getJob(jobId))?.getState()).toBe('active');
    await first.kill();

    const second = startWorker();
    await second.ready();
    const job = await waitFor('the redelivered job to complete', () => jobIn(jobId, 'completed'), 60_000);

    expect(job.returnvalue).toEqual({ extractionId, skipped: true });
    expect(job.stalledCounter).toBe(1);
    expect(intelligence.hits.get(extractionId)).toBe(1);
    expect(await prisma.documentObservation.count({ where: { extractionId } })).toBe(2);
    expect(await prisma.medicalDocument.findUniqueOrThrow({ where: { id: documentId } })).toMatchObject({ status: DocumentStatus.AWAITING_REVIEW });
    expect(await auditCount(extractionId, 'document_extraction_started')).toBe(1);
    expect(await auditCount(extractionId, 'document_extraction_completed')).toBe(1);
  }, 120_000);
  /**
   * OPS-003 (M0.5 W3), dead-letter as defined by plan decision D2: the job
   * stays in BullMQ's retained failed set, the extraction and its document
   * reach FAILED, one content-free audit event is written, and nothing is
   * left PROCESSING.
   */
  describe('dead-letter (OPS-003)', () => {
    async function expectDeadLettered(jobId: string, extractionId: string, documentId: string) {
      const job = await waitFor('the job in the failed set', () => jobIn(jobId, 'failed'), 90_000);
      expect(job.failedReason).toBeTruthy();
      await waitFor('the extraction to leave PROCESSING', async () =>
        (await prisma.documentExtraction.findUniqueOrThrow({ where: { id: extractionId } })).status !== ExtractionStatus.PROCESSING, 10_000)
        .catch(() => undefined);
      expect(await prisma.documentExtraction.findUniqueOrThrow({ where: { id: extractionId } })).toMatchObject({ status: ExtractionStatus.FAILED });
      expect(await prisma.medicalDocument.findUniqueOrThrow({ where: { id: documentId } })).toMatchObject({ status: DocumentStatus.FAILED });
      expect(await auditCount(extractionId, 'document_extraction_failed')).toBe(1);
      expect(await prisma.documentObservation.count({ where: { extractionId } })).toBe(0);
      return job;
    }

    it('a job that exhausts its attempts is dead-lettered', async () => {
      const { documentId, extractionId } = await pendingExtraction();
      intelligence.mode = 'unavailable';
      const worker = startWorker();
      await worker.ready();
      await enqueue(extractionId);

      const job = await expectDeadLettered(`document-extraction-${extractionId}`, extractionId, documentId);
      expect(job.attemptsMade).toBe(5);
      expect(await prisma.documentExtraction.findUniqueOrThrow({ where: { id: extractionId } })).toMatchObject({ failureReason: 'DOCUMENT_PROCESSING_FAILED' });
      expect(intelligence.hits.get(extractionId)).toBe(5);
    }, 150_000);

    it('a job that stalls more than maxStalledCount times is dead-lettered', async () => {
      const { documentId, extractionId } = await pendingExtraction();
      const jobId = `document-extraction-${extractionId}`;
      intelligence.mode = 'hold';

      // Two crashes mid-flight: the second stall exceeds maxStalledCount (1).
      const first = startWorker();
      await first.ready();
      await enqueue(extractionId);
      await waitFor('the first intelligence call', () => intelligence.hits.get(extractionId) === 1);
      await first.kill();

      const second = startWorker();
      await second.ready();
      await waitFor('the redelivered intelligence call', () => intelligence.hits.get(extractionId) === 2, 60_000);
      await second.kill();

      const third = startWorker();
      await third.ready();
      const job = await expectDeadLettered(jobId, extractionId, documentId);
      expect(job.failedReason).toMatch(/stalled/i);
      expect(await prisma.documentExtraction.findUniqueOrThrow({ where: { id: extractionId } })).toMatchObject({ failureReason: 'DOCUMENT_PROCESSING_STALLED' });
    }, 150_000);
  });
});
