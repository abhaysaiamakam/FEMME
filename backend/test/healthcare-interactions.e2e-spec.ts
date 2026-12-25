import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { PERMISSION_SCOPES } from '../src/modules/access-control/constants/permission-scopes.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M2.5 stage C: clinician and facility on interactions, and linked documents (IDN-012). Synthetic data only. */
describe('healthcare interactions (e2e, M2.5)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];

  const woman = async () => {
    const account = await createVerifiedAccount(app, prisma);
    users.push(account.userId);
    const headers = { Authorization: `Bearer ${(await login(app, account)).accessToken}` };
    const server = () => request(app.getHttpServer());
    return {
      id: account.userId,
      get: (path: string) => server().get(path).set(headers),
      post: (path: string, body: object) => server().post(path).set(headers).send(body),
      patch: (path: string, body: object) => server().patch(path).set(headers).send(body),
      remove: (path: string) => server().delete(path).set(headers),
    };
  };
  type Woman = Awaited<ReturnType<typeof woman>>;

  const on = { occurredOn: { value: '2026-02-01', precision: 'DAY' } };
  const visit = { type: 'APPOINTMENT', title: 'Gynaecology visit', clinicianName: 'Dr Example', facilityName: 'Example Clinic', ...on };
  const create = async (her: Woman, body: object = visit) => (await her.post('/health/events', body).expect(201)).body;
  let documentNumber = 0;
  const document = (userId: string, status: 'UPLOADED' | 'ARCHIVED' = 'UPLOADED') => {
    documentNumber += 1;
    return prisma.medicalDocument.create({
      data: { userId, type: 'OTHER', status, originalFilename: 'scan.pdf', mimeType: 'application/pdf', fileSize: 1, storageKey: `e2e/m25c/${userId}/${documentNumber}`, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' },
    });
  };
  const link = (her: Woman, documentId: string, healthEventId: string | null) => her.patch(`/health/documents/${documentId}/interaction`, { healthEventId });
  const share = (owner: Woman, recipient: Woman, scopes: string[]) =>
    prisma.sharePermission.create({ data: { ownerId: owner.id, recipientId: recipient.id, scopes, purposeKey: 'CLINICAL_CARE', purposeDescription: 'E2E', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date() } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { id: { in: users } } });
    await app?.close();
  });

  it('records who she saw and where on the three interaction types only, with history and no names in the audit', async () => {
    const her = await woman();
    for (const type of ['APPOINTMENT', 'PROCEDURE', 'HOSPITAL_ADMISSION']) {
      expect(await create(her, { ...visit, type })).toMatchObject({ clinicianName: 'Dr Example', facilityName: 'Example Clinic', documentIds: [] });
    }
    const note = await create(her, { type: 'DIAGNOSIS', title: 'x', ...on });
    expect(note).not.toHaveProperty('documentIds');
    for (const extra of [{ clinicianName: 'Dr Example' }, { facilityName: 'Clinic' }]) {
      await her.post('/health/events', { type: 'OTHER', title: 'x', ...on, ...extra }).expect(400);
      await her.patch(`/health/events/${note.id}`, extra).expect(400);
    }
    for (const bad of [{ clinicianName: '  ' }, { facilityName: 'x'.repeat(201) }, { clinicianName: 5 }, { documentIds: ['a'] }]) {
      await her.post('/health/events', { ...visit, ...bad }).expect(400);
    }

    const event = await create(her);
    await her.patch(`/health/events/${event.id}`, { type: 'OTHER' }).expect(400);
    const changed = (await her.patch(`/health/events/${event.id}`, { clinicianName: 'Dr Other', facilityName: null }).expect(200)).body;
    expect(changed).toMatchObject({ clinicianName: 'Dr Other', facilityName: null, revision: 2, documentIds: [] });
    expect(JSON.stringify((await her.get(`/health/records/events/${event.id}/revisions`).expect(200)).body)).toContain('Example Clinic');
    // without a clinician or facility the kind of event can change
    await her.patch(`/health/events/${event.id}`, { type: 'OTHER', clinicianName: null }).expect(200);
    const audit = await prisma.auditEvent.findMany({ where: { actorId: her.id } });
    expect(JSON.stringify(audit)).not.toMatch(/Dr Example|Dr Other|Example Clinic/);
  });

  it('refuses a change of kind while either name alone is still there', async () => {
    const her = await woman();
    for (const extra of [{ clinicianName: 'Dr Example' }, { facilityName: 'Example Clinic' }]) {
      const event = await create(her, { type: 'APPOINTMENT', title: 'x', ...on, ...extra });
      await her.patch(`/health/events/${event.id}`, { type: 'OTHER' }).expect(400);
    }
  });

  it('shows the interaction on her timeline and links documents to it both ways', async () => {
    const her = await woman();
    const event = await create(her);
    const first = await document(her.id);
    const second = await document(her.id);
    expect((await link(her, first.id, event.id).expect(200)).body.healthEventId).toBe(event.id);
    await link(her, second.id, event.id).expect(200);
    await link(her, second.id, event.id).expect(200);

    expect((await her.get(`/health/events/${event.id}`).expect(200)).body.documentIds).toEqual([first.id, second.id]);
    expect((await her.get('/health/events').expect(200)).body[0].documentIds).toEqual([first.id, second.id]);
    expect((await her.get(`/health/documents/${first.id}`).expect(200)).body.healthEventId).toBe(event.id);
    const item = (await her.get('/health/timeline?types=HEALTH_EVENT').expect(200)).body.data[0];
    expect(item.summary).toBe('APPOINTMENT · Dr Example · Example Clinic');

    // an event holding documents stays an interaction
    await her.patch(`/health/events/${event.id}`, { type: 'OTHER', clinicianName: null, facilityName: null }).expect(400);
    await link(her, second.id, null).expect(200);
    expect((await her.get(`/health/events/${event.id}`).expect(200)).body.documentIds).toEqual([first.id]);
    expect(await prisma.auditEvent.count({ where: { resourceId: second.id, action: 'UPDATE' } })).toBe(2);

    // deleting the interaction keeps the document
    await her.remove(`/health/events/${event.id}`).expect(200);
    expect((await her.get(`/health/documents/${first.id}`).expect(200)).body).toMatchObject({ id: first.id, healthEventId: null });
  });

  it('lets an archived document be unlinked, so it never holds its event to a type', async () => {
    const her = await woman();
    const event = await create(her);
    const mine = await document(her.id);
    await link(her, mine.id, event.id).expect(200);
    await her.patch(`/health/documents/${mine.id}/archive`, {}).expect(200);

    // archived: no longer listed on the event, still linked underneath
    expect((await her.get(`/health/events/${event.id}`).expect(200)).body.documentIds).toEqual([]);
    const change = { type: 'OTHER', clinicianName: null, facilityName: null };
    await her.patch(`/health/events/${event.id}`, change).expect(400);
    await link(her, mine.id, event.id).expect(409);
    await link(her, mine.id, null).expect(200);
    await her.patch(`/health/events/${event.id}`, change).expect(200);
  });

  it('links only her own document to her own interaction', async () => {
    const her = await woman();
    const other = await woman();
    const event = await create(her);
    const note = await create(her, { type: 'DIAGNOSIS', title: 'x', ...on });
    const theirs = await create(other);
    const mine = await document(her.id);
    const archived = await document(her.id, 'ARCHIVED');
    const theirDocument = await document(other.id);

    const messages = [];
    for (const target of [note.id, theirs.id, 'missing']) messages.push((await link(her, mine.id, target).expect(400)).body.message);
    expect(new Set(messages).size).toBe(1);
    await link(her, theirDocument.id, event.id).expect(404);
    await link(other, mine.id, theirs.id).expect(404);
    await link(her, 'missing', event.id).expect(404);
    await link(her, archived.id, event.id).expect(409);
    await her.patch(`/health/documents/${mine.id}/interaction`, {}).expect(400);
    expect(await prisma.medicalDocument.count({ where: { healthEventId: { not: null }, userId: { in: [her.id, other.id] } } })).toBe(0);

    // the database refuses the same, whatever the application does
    await expect(prisma.medicalDocument.update({ where: { id: mine.id }, data: { healthEventId: theirs.id } })).rejects.toThrow();
    await expect(prisma.medicalDocument.update({ where: { id: mine.id }, data: { healthEventId: note.id } })).rejects.toThrow();
  });

  it('gives a share the clinician and facility with the event, and never her documents with it', async () => {
    const her = await woman();
    const clinician = await woman();
    const event = await create(her);
    const mine = await document(her.id);
    await link(her, mine.id, event.id).expect(200);

    await share(her, clinician, ['HEALTH_TIMELINE']);
    const seen = (await clinician.get(`/health/events/${event.id}`).expect(200)).body;
    expect(seen).toMatchObject({ clinicianName: 'Dr Example', facilityName: 'Example Clinic' });
    expect(seen).not.toHaveProperty('documentIds');
    await clinician.get(`/health/documents/${mine.id}`).expect(404);
    await link(clinician, mine.id, null).expect(404);

    // a document share shows the document, not which of her interactions it belongs to
    await prisma.sharePermission.deleteMany({ where: { ownerId: her.id } });
    await share(her, clinician, ['MEDICAL_DOCUMENTS']);
    const shared = (await clinician.get(`/health/documents/${mine.id}`).expect(200)).body;
    expect(shared).not.toHaveProperty('healthEventId');
    expect(JSON.stringify((await clinician.get(`/health/documents/shared/${her.id}`).expect(200)).body)).not.toContain(event.id);
    await clinician.get(`/health/events/${event.id}`).expect(404);

    // every scope together still changes nothing
    await prisma.sharePermission.deleteMany({ where: { ownerId: her.id } });
    await share(her, clinician, Object.keys(PERMISSION_SCOPES));
    expect((await clinician.get(`/health/events/${event.id}`).expect(200)).body).not.toHaveProperty('documentIds');
    await link(clinician, mine.id, null).expect(404);
  });
});
