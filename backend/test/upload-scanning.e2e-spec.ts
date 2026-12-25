import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { startFakeClamd, type FakeClamd } from './helpers/fake-clamd.js';

/** M5.1 stage C: nothing unscanned or refused is stored. A stand-in scanner; synthetic files. */
describe('malware scanning of uploads (e2e, M5.1 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let clamd: FakeClamd;
  let root: string;
  let userId: string;
  let token: string;
  const saved = ['FEMME_PRIVATE_STORAGE_ROOT', 'FEMME_CLAMAV_ADDRESS', 'FEMME_UPLOAD_SCANNING'].map((name) => [name, process.env[name]] as const);
  const content = Buffer.from('%PDF-1.7 synthetic upload');

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'femme-scanning-e2e-'));
    clamd = await startFakeClamd();
    process.env.FEMME_PRIVATE_STORAGE_ROOT = root;
    process.env.FEMME_CLAMAV_ADDRESS = clamd.address;
    // The other suites switch scanning off; this one tests it.
    delete process.env.FEMME_UPLOAD_SCANNING;
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const account = await createVerifiedAccount(app, prisma);
    userId = account.userId;
    token = (await login(app, account)).accessToken;
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
    await app.close();
    await clamd.close();
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(root, { recursive: true, force: true });
  });

  beforeEach(() => {
    process.env.FEMME_CLAMAV_ADDRESS = clamd.address;
    clamd.reply = 'stream: OK';
    clamd.received.length = 0;
  });

  const upload = (idempotencyKey?: string) => {
    const call = request(app.getHttpServer()).post('/health/documents').set('Authorization', `Bearer ${token}`);
    if (idempotencyKey) call.set('Idempotency-Key', idempotencyKey);
    return call.field('type', 'LAB_REPORT').attach('file', content, { filename: 'synthetic-name-7f3a.pdf', contentType: 'application/pdf' });
  };
  const documents = () => prisma.medicalDocument.count({ where: { userId } });
  const files = async () => (await readdir(root, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).length;
  const refusals = () => prisma.auditEvent.findMany({ where: { subjectId: userId, action: 'ACCESS_DENIED' } });

  it('scans the whole file before storing it', async () => {
    await upload().expect(201);
    expect(clamd.received).toHaveLength(1);
    expect(clamd.received[0].equals(content)).toBe(true);
  });

  it('stores nothing the scanner refuses, and records that without the file or its name', async () => {
    clamd.reply = 'stream: Synthetic.Test-Signature FOUND';
    const [rows, stored] = [await documents(), await files()];
    const response = await upload().expect(422);

    expect(response.body).toMatchObject({ error: 'DOCUMENT_REFUSED' });
    expect(JSON.stringify(response.body)).not.toContain('Signature');
    expect([await documents(), await files()]).toEqual([rows, stored]);
    const [event, ...more] = await refusals();
    expect(more).toEqual([]);
    expect(event).toMatchObject({ actorId: userId, resourceType: 'MEDICAL_DOCUMENT', resourceId: null, metadata: { operation: 'medical_document_upload_refused', reason: 'FAILED_SAFETY_CHECK' } });
    expect(JSON.stringify(event)).not.toContain('synthetic-name-7f3a');
  });

  it('refuses while the scanner cannot answer, and the same request succeeds once it can', async () => {
    const key = randomUUID();
    const [rows, stored, denied] = [await documents(), await files(), (await refusals()).length];
    process.env.FEMME_CLAMAV_ADDRESS = '127.0.0.1:1';
    expect((await upload(key).expect(503)).body).toMatchObject({ error: 'SCANNER_UNAVAILABLE' });
    clamd.reply = 'INSTREAM size limit exceeded. ERROR';
    process.env.FEMME_CLAMAV_ADDRESS = clamd.address;
    await upload(key).expect(503);
    expect([await documents(), await files(), (await refusals()).length]).toEqual([rows, stored, denied]);

    clamd.reply = 'stream: OK';
    const created = await upload(key).expect(201);
    expect((await upload(key).expect(201)).body.id).toBe(created.body.id);
    expect(await documents()).toBe(rows + 1);
  });

  it('refuses uploads when no scanner is configured', async () => {
    const rows = await documents();
    delete process.env.FEMME_CLAMAV_ADDRESS;
    expect((await upload().expect(503)).body).toMatchObject({ error: 'SCANNER_UNAVAILABLE' });
    expect(await documents()).toBe(rows);
  });

  it('does not send a file of an unaccepted type to the scanner', async () => {
    await request(app.getHttpServer())
      .post('/health/documents')
      .set('Authorization', `Bearer ${token}`)
      .field('type', 'LAB_REPORT')
      .attach('file', Buffer.from('MZ synthetic'), { filename: 'x.pdf', contentType: 'application/pdf' })
      .expect(400);
    expect(clamd.received).toHaveLength(0);
  });
});
