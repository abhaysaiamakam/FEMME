import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, ConsentType } from '../src/generated/prisma/client.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createTextPdf } from './helpers/lab-report-pdf.js';

const LINES = ['LABORATORY REPORT', 'Collected: 12 Mar 2026   Reported: 03/04/2026', 'Reference Range', 'Hemoglobin 13.5 g/dL 12.0 - 16.0', 'Ferritin 18 ng/mL 15 - 150 LOW', 'Vitamin D 24 ng/mL'];

/** M5.3 stage C through the real intelligence service: a printed date changes nothing until she accepts it. Synthetic data. */
describe('document date suggestions (e2e, M5.3 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let policyId: string;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    await http().post('/consent/grant').set(auth).send({ policyId, accepted: true }).expect(201);
    return { userId: created.userId, auth };
  };
  type Her = Awaited<ReturnType<typeof account>>;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    policyId = (
      await prisma.consentPolicy.create({
        data: { type: ConsentType.DOCUMENT_PROCESSING, purposeKey: 'DOCUMENT_REVIEW', version: `e2e-${randomUUID()}`, title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1000) },
      })
    ).id;
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    await app.close();
  });

  const processed = async (her: Her) => {
    const id = (await http().post('/health/documents').set(her.auth).field('type', 'LAB_REPORT').attach('file', createTextPdf([...LINES, randomUUID()]), { filename: 'a.pdf', contentType: 'application/pdf' }).expect(201)).body.id as string;
    await http().post(`/health/documents/${id}/process`).set(her.auth).expect(202);
    for (let i = 0; i < 600; i += 1) {
      const { status } = await prisma.medicalDocument.findUniqueOrThrow({ where: { id } });
      if (status === 'AWAITING_REVIEW') return id;
      if (status === 'FAILED') throw new Error('processing failed');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('processing did not finish');
  };
  const seen = async (her: Her, id: string) => (await http().get(`/health/documents/${id}/observations`).set(her.auth).expect(200)).body;
  const accept = (her: Her, id: string, body: unknown) => http().post(`/health/documents/${id}/date-suggestions/accept`).set(her.auth).send(body as object);
  const row = (id: string) => prisma.medicalDocument.findUniqueOrThrow({ where: { id } });

  it('offers the printed dates with evidence, and changes nothing by itself', async () => {
    const her = await account();
    const id = await processed(her);
    const view = await seen(her, id);
    const byKind = Object.fromEntries(view.dateSuggestions.map((item: { kind: string }) => [item.kind, item]));
    expect(byKind.COLLECTED).toMatchObject({ printed: '12 Mar 2026', date: '2026-03-12', readings: [], sourcePage: 1 });
    expect(byKind.COLLECTED.evidence).toContain('Collected: 12 Mar 2026');
    // 03/04/2026 can be read two ways: no date is chosen
    expect(byKind.REPORTED).toMatchObject({ printed: '03/04/2026', date: null, readings: ['2026-03-04', '2026-04-03'] });
    expect(await row(id)).toMatchObject({ documentOn: null, documentPrecision: null });
    expect(view.observations.length).toBeGreaterThan(0);
    // each row carries its own level: a line with a unit and a range is HIGH, one with no range to check it against is LOW
    const level = (name: string) => view.observations.find((o: { original: { testName: string } }) => o.original.testName === name).reading.confidence;
    expect(level('Hemoglobin').level).toBe('HIGH');
    expect(level('Vitamin D')).toMatchObject({ level: 'LOW', reasons: expect.arrayContaining(['Read from a line, with no reference range to check it against']) });
    for (const observation of view.observations) {
      expect(['HIGH', 'LOW']).toContain(observation.reading.confidence.level);
      expect(observation.reading.confidence.reasons.length).toBeGreaterThan(0);
      expect(observation.reviewStatus).toBe('PENDING_REVIEW');
    }
  });

  it('sets the document date, and only that, when she accepts a date', async () => {
    const her = await account();
    const id = await processed(her);
    const before = await seen(her, id);
    const response = await accept(her, id, { kind: 'COLLECTED', date: '2026-03-12' }).expect(200);
    expect(response.body.documentOn).toMatchObject({ precision: 'DAY' });
    expect((await row(id)).documentOn?.toISOString().slice(0, 10)).toBe('2026-03-12');
    const after = await seen(her, id);
    expect(after.observations.map((o: { reviewStatus: string }) => o.reviewStatus)).toEqual(before.observations.map((o: { reviewStatus: string }) => o.reviewStatus));
    expect(await prisma.laboratoryResult.count({ where: { userId: her.userId } })).toBe(0);
    const events = await prisma.auditEvent.findMany({ where: { resourceId: id, resourceType: 'MEDICAL_DOCUMENT', action: 'UPDATE' } });
    expect(events.map((event) => (event.metadata as { operation: string }).operation)).toContain('medical_document_date_suggestion_accepted');
  });

  it('lets her choose between the two readings of an ambiguous date, and no other day', async () => {
    const her = await account();
    const id = await processed(her);
    await accept(her, id, { kind: 'REPORTED', date: '2026-03-05' }).expect(409);
    await accept(her, id, { kind: 'REPORTED', date: '2026-12-03' }).expect(409);
    expect(await row(id)).toMatchObject({ documentOn: null });
    await accept(her, id, { kind: 'REPORTED', date: '2026-04-03' }).expect(200);
    expect((await row(id)).documentOn?.toISOString().slice(0, 10)).toBe('2026-04-03');
  });

  it('refuses a day that is not offered, the wrong kind and malformed input', async () => {
    const her = await account();
    const id = await processed(her);
    await accept(her, id, { kind: 'COLLECTED', date: '2026-03-13' }).expect(409);
    await accept(her, id, { kind: 'COLLECTED', date: '2026-04-03' }).expect(409);
    await accept(her, id, { kind: 'BORN', date: '2026-03-12' }).expect(400);
    await accept(her, id, { kind: 'COLLECTED', date: 'tomorrow' }).expect(400);
    expect(await row(id)).toMatchObject({ documentOn: null });
  });

  it('answers another account as a missing document and refuses without sign-in', async () => {
    const her = await account();
    const other = await account();
    const id = await processed(her);
    await accept(other, id, { kind: 'COLLECTED', date: '2026-03-12' }).expect(404);
    await http().post(`/health/documents/${id}/date-suggestions/accept`).send({ kind: 'COLLECTED', date: '2026-03-12' }).expect(401);
    expect(await row(id)).toMatchObject({ documentOn: null });
  });

  it('answers another account exactly as it answers a document that does not exist', async () => {
    const her = await account();
    const other = await account();
    const id = await processed(her);
    const theirs = await accept(other, id, { kind: 'COLLECTED', date: '2026-03-12' }).expect(404);
    const missing = await accept(other, randomUUID(), { kind: 'COLLECTED', date: '2026-03-12' }).expect(404);
    // only the per-request id may differ
    expect({ ...theirs.body, requestId: undefined }).toEqual({ ...missing.body, requestId: undefined });
  });

  it('settles to one valid date when accepted twice at once, and a repeat of the same choice is harmless', async () => {
    const her = await account();
    const id = await processed(her);
    const results = await Promise.all([
      accept(her, id, { kind: 'COLLECTED', date: '2026-03-12' }),
      accept(her, id, { kind: 'REPORTED', date: '2026-03-04' }),
      accept(her, id, { kind: 'REPORTED', date: '2026-04-03' }),
    ]);
    expect(results.map((r) => r.status).every((status) => status === 200)).toBe(true);
    const final = (await row(id)).documentOn?.toISOString().slice(0, 10);
    expect(['2026-03-12', '2026-03-04', '2026-04-03']).toContain(final);
    await accept(her, id, { kind: 'COLLECTED', date: '2026-03-12' }).expect(200);
    expect((await row(id)).documentOn?.toISOString().slice(0, 10)).toBe('2026-03-12');
  });

  it('refuses on an archived document', async () => {
    const her = await account();
    const id = await processed(her);
    await http().patch(`/health/documents/${id}/archive`).set(her.auth).expect(200);
    await accept(her, id, { kind: 'COLLECTED', date: '2026-03-12' }).expect(409);
  });
});
