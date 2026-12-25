import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, ConsentType, type DocumentStatus } from '../src/generated/prisma/client.js';
import { getPrivateStorageRoot } from '../src/modules/private-storage/private-storage.constants.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** DOC-010: what a document may do in each state of its life, and that deleting it ends all of it. Synthetic data. */
describe('document lifecycle (e2e, DOC-010)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let userId: string;
  let token: string;
  let policyId: string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const account = await createVerifiedAccount(app, prisma);
    userId = account.userId;
    token = (await login(app, account)).accessToken;
    const policy = await prisma.consentPolicy.create({
      data: { type: ConsentType.DOCUMENT_PROCESSING, purposeKey: 'DOCUMENT_REVIEW', version: `e2e-${randomUUID()}`, title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1000) },
    });
    policyId = policy.id;
    await http().post('/consent/grant').set(auth()).send({ policyId, accepted: true }).expect(201);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const upload = async () => {
    const response = await http().post('/health/documents').set(auth()).field('type', 'LAB_REPORT').attach('file', Buffer.from(`%PDF-1.4 synthetic ${randomUUID()}`), { filename: 'a.pdf', contentType: 'application/pdf' }).expect(201);
    return response.body.id as string;
  };
  const row = (id: string) => prisma.medicalDocument.findUniqueOrThrow({ where: { id } });
  const inState = async (status: DocumentStatus) => {
    const id = await upload();
    await prisma.medicalDocument.update({ where: { id }, data: { status } });
    return id;
  };
  /** An extraction with one value waiting, as processing leaves it. */
  const observed = async (documentId: string) => {
    const extraction = await prisma.documentExtraction.create({ data: { documentId, status: 'NEEDS_REVIEW' } });
    return prisma.documentObservation.create({ data: { extractionId: extraction.id, position: 0, originalTestName: 'TSH', originalValue: '2', originalEvidence: 'TSH 2', sourcePage: 1 } });
  };
  const review = (documentId: string, observationId: string) => http().post(`/health/documents/${documentId}/observations/${observationId}/review`).set(auth()).send({ action: 'CONFIRMED' });
  const eventually = async (check: () => boolean | Promise<boolean>) => {
    for (let i = 0; i < 300; i += 1) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('did not happen in time');
  };

  it('starts uploaded', async () => {
    expect((await row(await upload())).status).toBe('UPLOADED');
  });

  it('accepts a second processing request only after the first has failed', async () => {
    const id = await upload();
    const waiting = await prisma.documentExtraction.create({ data: { documentId: id, status: 'PENDING' } });
    await http().post(`/health/documents/${id}/process`).set(auth()).expect(409);
    await prisma.documentExtraction.update({ where: { id: waiting.id }, data: { status: 'FAILED', failureReason: 'SYNTHETIC' } });
    await prisma.medicalDocument.update({ where: { id }, data: { status: 'FAILED' } });
    await http().post(`/health/documents/${id}/process`).set(auth()).expect(202);
    expect(['PROCESSING', 'AWAITING_REVIEW', 'FAILED']).toContain((await row(id)).status);
  });

  it.each(['UPLOADED', 'PROCESSING', 'CONFIRMED', 'FAILED'] as const)('does not take a review while %s', async (status) => {
    const id = await inState(status);
    const observation = await observed(id);
    await review(id, observation.id).expect(409);
    expect((await row(id)).status).toBe(status);
  });

  it('is confirmed once everything read from it has been reviewed', async () => {
    const id = await inState('AWAITING_REVIEW');
    const observation = await observed(id);
    await review(id, observation.id).expect(200);
    expect((await row(id)).status).toBe('CONFIRMED');
  });

  it.each(['UPLOADED', 'PROCESSING', 'AWAITING_REVIEW', 'CONFIRMED', 'FAILED'] as const)('can be archived from %s, and archiving again changes nothing', async (status) => {
    const id = await inState(status);
    await http().patch(`/health/documents/${id}/archive`).set(auth()).expect(200);
    const archived = await row(id);
    await http().patch(`/health/documents/${id}/archive`).set(auth()).expect(200);
    expect(await row(id)).toEqual(archived);
    expect(archived.status).toBe('ARCHIVED');
  });

  it('once archived is not processed, reviewed or downloaded, and stays archived', async () => {
    const id = await inState('AWAITING_REVIEW');
    const observation = await observed(id);
    await http().patch(`/health/documents/${id}/archive`).set(auth()).expect(200);
    await http().post(`/health/documents/${id}/process`).set(auth()).expect(404);
    await review(id, observation.id).expect(409);
    expect((await http().get(`/health/documents/${id}/download`).set(auth())).status).toBeGreaterThanOrEqual(400);
    expect((await row(id)).status).toBe('ARCHIVED');
    expect(existsSync(join(getPrivateStorageRoot(), (await row(id)).storageKey))).toBe(true);
  });

  it.each(['UPLOADED', 'PROCESSING', 'AWAITING_REVIEW', 'CONFIRMED', 'FAILED', 'ARCHIVED'] as const)('can be deleted for good while %s, with its file and what was read from it', async (status) => {
    const id = await inState(status);
    const observation = await observed(id);
    const { storageKey } = await row(id);
    await http().delete(`/health/documents/${id}`).set(auth()).expect(200);
    expect(await prisma.medicalDocument.count({ where: { id } })).toBe(0);
    expect(await prisma.documentExtraction.count({ where: { documentId: id } })).toBe(0);
    expect(await prisma.documentObservation.count({ where: { id: observation.id } })).toBe(0);
    await eventually(() => !existsSync(join(getPrivateStorageRoot(), storageKey)));
  }, 60_000);

  it('deleted while it is being processed, nothing comes back', async () => {
    const id = await upload();
    const { storageKey } = await row(id);
    await http().post(`/health/documents/${id}/process`).set(auth()).expect(202);
    await http().delete(`/health/documents/${id}`).set(auth()).expect(200);
    await eventually(() => !existsSync(join(getPrivateStorageRoot(), storageKey)));
    // long enough for the queued job to have run
    await new Promise((resolve) => setTimeout(resolve, 4000));
    expect(await prisma.medicalDocument.count({ where: { id } })).toBe(0);
    expect(await prisma.documentExtraction.count({ where: { documentId: id } })).toBe(0);
    expect(existsSync(join(getPrivateStorageRoot(), storageKey))).toBe(false);
  }, 60_000);
});
