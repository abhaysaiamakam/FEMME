import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M5.2 stage A: certificate type, changing a type (D3), and her own identical uploads (DD-025, C1). Synthetic data. */
describe('document intake (e2e, M5.2 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  type Her = Awaited<ReturnType<typeof account>>;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  const bytes = () => Buffer.from(`%PDF-1.4 synthetic ${randomUUID()}`);
  const upload = (her: Her, content: Buffer = bytes(), type = 'OTHER', key?: string) => {
    const call = http().post('/health/documents').set(her.auth);
    if (key) call.set('Idempotency-Key', key);
    return call.field('type', type).attach('file', content, { filename: 'a.pdf', contentType: 'application/pdf' });
  };
  const created = async (her: Her, type = 'OTHER', content?: Buffer) => (await upload(her, content, type).expect(201)).body as { id: string; type: string; duplicateOf: string | null };
  const change = (her: Her, id: string, type: unknown, expectedType: unknown) => http().patch(`/health/documents/${id}/type`).set(her.auth).send({ type, expectedType });
  const typeOf = async (id: string) => (await prisma.medicalDocument.findUniqueOrThrow({ where: { id } })).type;
  const changes = (id: string) => prisma.auditEvent.findMany({ where: { resourceId: id, action: 'UPDATE' }, orderBy: { occurredAt: 'asc' } });
  const share = (owner: Her, recipient: Her) =>
    prisma.sharePermission.create({ data: { ownerId: owner.userId, recipientId: recipient.userId, scopes: ['MEDICAL_DOCUMENTS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date() } });
  const medication = (her: Her, prescriptionDocumentId: string) => http().post('/health/medications').set(her.auth).send({ name: 'Synthetic', prescriptionDocumentId });

  describe('medical certificates (DOC-009)', () => {
    it('can be uploaded and found by type, and are in the published list of kinds', async () => {
      const her = await account();
      const document = await created(her, 'MEDICAL_CERTIFICATE');
      expect(document.type).toBe('MEDICAL_CERTIFICATE');
      const list = (await http().get('/health/documents?type=MEDICAL_CERTIFICATE').set(her.auth).expect(200)).body;
      expect(JSON.stringify(list)).toContain(document.id);
      const kinds = (await http().get('/health/vocabularies/document-category').set(her.auth).expect(200)).body;
      expect(kinds.version).toBe(2);
      expect(kinds.terms).toContainEqual(expect.objectContaining({ code: 'MEDICAL_CERTIFICATE', display: 'Medical certificate', status: 'ACTIVE' }));
    });
  });

  describe('changing the type', () => {
    it('is recorded with the old and new type, and repeating it records nothing more', async () => {
      const her = await account();
      const { id } = await created(her);
      const changed = await change(her, id, 'LAB_REPORT', 'OTHER').expect(200);
      expect(changed.body).toMatchObject({ id, type: 'LAB_REPORT' });
      await change(her, id, 'LAB_REPORT', 'OTHER').expect(200);
      expect((await changes(id)).map((event) => event.metadata)).toEqual([{ operation: 'medical_document_type_changed', previousType: 'OTHER', newType: 'LAB_REPORT' }]);
    });

    it('is refused when the document no longer has the type she saw', async () => {
      const her = await account();
      const { id } = await created(her);
      await change(her, id, 'LAB_REPORT', 'OTHER').expect(200);
      const stale = await change(her, id, 'SCAN_REPORT', 'OTHER').expect(409);
      expect(stale.body.error).toBe('DOCUMENT_TYPE_CHANGED');
      expect(await typeOf(id)).toBe('LAB_REPORT');
    });

    it('is hers alone', async () => {
      const [her, other] = [await account(), await account()];
      const { id } = await created(her);
      await share(her, other);
      const theirs = await change(other, id, 'LAB_REPORT', 'OTHER').expect(404);
      const missing = await change(other, `missing${randomUUID().slice(0, 8)}`, 'LAB_REPORT', 'OTHER').expect(404);
      expect(theirs.body.message).toBe(missing.body.message);
      await http().patch(`/health/documents/${id}/type`).send({ type: 'LAB_REPORT', expectedType: 'OTHER' }).expect(401);
      expect(await typeOf(id)).toBe('OTHER');
    });

    it.each([
      ['an unknown type', { type: 'SECRET', expectedType: 'OTHER' }],
      ['no type', { expectedType: 'OTHER' }],
      ['no expected type', { type: 'LAB_REPORT' }],
      ['another field', { type: 'LAB_REPORT', expectedType: 'OTHER', status: 'CONFIRMED' }],
    ])('rejects %s', async (_case, body) => {
      const her = await account();
      const { id } = await created(her);
      await http().patch(`/health/documents/${id}/type`).set(her.auth).send(body).expect(400);
      expect(await typeOf(id)).toBe('OTHER');
    });

    it('is refused for an archived document', async () => {
      const her = await account();
      const { id } = await created(her);
      await http().patch(`/health/documents/${id}/archive`).set(her.auth).expect(200);
      await change(her, id, 'LAB_REPORT', 'OTHER').expect(409);
      expect(await typeOf(id)).toBe('OTHER');
    });

    it('away from prescription waits until no medication points to the document', async () => {
      const her = await account();
      const { id } = await created(her, 'PRESCRIPTION');
      const linked = (await medication(her, id).expect(201)).body;
      const refused = await change(her, id, 'OTHER', 'PRESCRIPTION').expect(409);
      expect(refused.body.error).toBe('LINKED_AS_PRESCRIPTION');
      expect(await typeOf(id)).toBe('PRESCRIPTION');
      await http().patch(`/health/medications/${linked.id}`).set(her.auth).send({ prescriptionDocumentId: null, expectedRevision: linked.revision }).expect(200);
      await change(her, id, 'OTHER', 'PRESCRIPTION').expect(200);
      await medication(her, id).expect(400);
    });

    it('and linking it at the same moment never both succeed', async () => {
      const her = await account();
      const outcomes = new Set<string>();
      for (let i = 0; i < 12; i += 1) {
        const { id } = await created(her, 'PRESCRIPTION');
        const [changed, linked] = await Promise.all([change(her, id, 'OTHER', 'PRESCRIPTION'), medication(her, id)]);
        const pair = `${changed.status}/${linked.status}`;
        outcomes.add(pair);
        expect(['200/400', '409/201']).toContain(pair);
        const type = await typeOf(id);
        const links = await prisma.medication.count({ where: { prescriptionDocumentId: id } });
        expect(type === 'PRESCRIPTION' || links === 0).toBe(true);
      }
      expect(outcomes.size).toBeGreaterThan(0);
    }, 120_000);
  });

  describe('identical uploads (DD-025)', () => {
    it('are stored, and name the first of her own', async () => {
      const her = await account();
      const content = bytes();
      const first = await created(her, 'OTHER', content);
      const second = await created(her, 'LAB_REPORT', content);
      const third = await created(her, 'OTHER', content);
      expect([first.duplicateOf, second.duplicateOf, third.duplicateOf]).toEqual([null, first.id, first.id]);
      expect(await prisma.medicalDocument.count({ where: { userId: her.userId } })).toBe(3);
      expect((await http().get(`/health/documents/${second.id}`).set(her.auth).expect(200)).body.duplicateOf).toBe(first.id);
      expect((await created(her)).duplicateOf).toBeNull();

      await http().delete(`/health/documents/${first.id}`).set(her.auth).expect(200);
      expect((await http().get(`/health/documents/${second.id}`).set(her.auth).expect(200)).body.duplicateOf).toBeNull();
      expect((await http().get(`/health/documents/${third.id}`).set(her.auth).expect(200)).body.duplicateOf).toBe(second.id);
    });

    it('say nothing about anyone else (C1)', async () => {
      const [her, other] = [await account(), await account()];
      const content = bytes();
      const hers = await created(her, 'OTHER', content);
      const theirs = (await upload(other, content).expect(201)).body;
      expect(theirs.duplicateOf).toBeNull();
      expect(JSON.stringify(theirs)).not.toContain(hers.id);
      expect((await http().get(`/health/documents/${theirs.id}`).set(other.auth).expect(200)).body.duplicateOf).toBeNull();
      expect((await http().get(`/health/documents/${hers.id}`).set(her.auth).expect(200)).body.duplicateOf).toBeNull();
    });

    it('are not mentioned to someone she shares with', async () => {
      const [her, other] = [await account(), await account()];
      const content = bytes();
      await created(her, 'OTHER', content);
      const second = await created(her, 'OTHER', content);
      await share(her, other);
      const shared = (await http().get(`/health/documents/${second.id}`).set(other.auth).expect(200)).body;
      expect(shared).not.toHaveProperty('duplicateOf');
      expect(JSON.stringify((await http().get(`/health/documents/shared/${her.userId}`).set(other.auth).expect(200)).body)).not.toContain('duplicateOf');
    });

    it('answer the same when the upload request is repeated', async () => {
      const her = await account();
      const content = bytes();
      const first = await created(her, 'OTHER', content);
      const key = randomUUID();
      const a = (await upload(her, content, 'OTHER', key).expect(201)).body;
      const b = (await upload(her, content, 'OTHER', key).expect(201)).body;
      expect(b.id).toBe(a.id);
      expect([a.duplicateOf, b.duplicateOf]).toEqual([first.id, first.id]);
    });
  });
});
