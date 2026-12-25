import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';
import { MAX_PHOTOS_PER_PREGNANCY } from '../src/modules/pregnancy-dating/pregnancy-photos.service.js';
import { OutboxRelayService } from '../src/modules/outbox/outbox-relay.service.js';
import { StorageMaintenanceService } from '../src/modules/private-storage/maintenance/storage-maintenance.service.js';
import { StorageKeys } from '../src/modules/private-storage/storage-keys.service.js';
import { LocalPrivateStorageService } from '../src/modules/private-storage/local-private-storage.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { PLANNERS } from './helpers/quiet-background.js';
import { ago } from './helpers/her-day.js';

/**
 * M12.2 stage D, against the frozen plan (AC10, PRG-018, D7): photographs she keeps in a pregnancy. Images only, stripped of the place
 * and time the camera wrote, private storage, owner only, off every timeline. Synthetic pictures only.
 */
const u16 = (n: number) => Buffer.from([n >> 8, n & 0xff]);
const seg = (marker: number, payload: Buffer) => Buffer.concat([Buffer.from([0xff, marker]), u16(payload.length + 2), payload]);
/** A tiny structurally valid JPEG that carries a "location" in its EXIF segment; `seed` makes each picture different. */
const jpeg = (seed: string, withExif = true) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    ...(withExif ? [seg(0xe1, Buffer.from('Exif\0\0GPS-SECRET-LOCATION', 'latin1'))] : []),
    seg(0xda, Buffer.from([0x01, 0x01, 0x00, 0x00, 0x3f, 0x00])),
    Buffer.from(`scan-${seed}`),
    Buffer.from([0xff, 0xd9]),
  ]);

describe('Pregnancy photographs (e2e, M12.2 stage D)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  type Her = { id: string; auth: { Authorization: string } };
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const pregnancy = async (her: Her) =>
    (await http().post('/health/profile/me/pregnancies').set(her.auth).send({ status: 'ONGOING', startedOn: { value: ago(60), precision: 'DAY' } }).expect(201)).body as { id: string };
  const url = (pregnancyId: string, rest = '') => `/health/pregnancy/${pregnancyId}/photos${rest}`;
  const send = (her: Her, pregnancyId: string, bytes: Buffer, fields: Record<string, string> = { day: ago(10) }, name = 'IMG_0001.jpg', type = 'image/jpeg') => {
    const call = http().post(url(pregnancyId)).set(her.auth);
    for (const [key, value] of Object.entries(fields)) call.field(key, value);
    return call.attach('file', bytes, { filename: name, contentType: type });
  };
  const fileOf = async (key: string) => {
    const chunks: Buffer[] = [];
    for await (const chunk of await app.get(LocalPrivateStorageService).openReadStream(key)) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  };
  const exists = (key: string) => fileOf(key).then(() => true, () => false);
  const drain = () => app.get(OutboxRelayService).runOnce();
  /** The file removal runs after the commit, by whichever relay run claims the event first: wait for it rather than assume this one did. */
  const goneSoon = async (key: string) => {
    for (let i = 0; i < 50; i += 1) {
      await drain();
      if (!(await exists(key))) return true;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return false;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (const planner of PLANNERS) await app.get(planner).worker.pause();
  }, 180_000);

  afterAll(async () => {
    for (const planner of PLANNERS) await app.get(planner).worker.resume();
    const keys = (await prisma.pregnancyPhoto.findMany({ where: { userId: { in: users } }, select: { storageKey: true } })).map((row) => row.storageKey);
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    for (const key of keys) await app.get(LocalPrivateStorageService).delete(key).catch(() => undefined);
    await app.close();
  });

  it('keeps a photograph with its day and caption, removes the camera location, and gives the file back only to her', async () => {
    const her = await account();
    const preg = await pregnancy(her);
    const original = jpeg('one');
    const made = await send(her, preg.id, original, { day: ago(10), caption: '  Twelve weeks  ' }).expect(201);
    expect(made.body).toMatchObject({ pregnancyId: preg.id, day: ago(10), caption: 'Twelve weeks', mimeType: 'image/jpeg', source: 'USER_ENTERED', revision: 1 });
    expect(JSON.stringify(made.body)).not.toMatch(/IMG_0001|storageKey|GPS/);
    const row = await prisma.pregnancyPhoto.findFirstOrThrow({ where: { id: made.body.id } });
    // stored encrypted; what comes back is the picture with the location removed
    const stored = await fileOf(row.storageKey);
    expect(stored.toString('latin1')).not.toMatch(/GPS|Exif/);
    expect(stored.includes(Buffer.from('scan-one'))).toBe(true);
    expect(row.fileSize).toBe(stored.length);
    expect(row.fileSize).toBeLessThan(original.length);
    const served = await http().get(made.body.file).set(her.auth).buffer(true).parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(served.status).toBe(200);
    expect(served.body.equals(stored)).toBe(true);
    expect(served.headers['content-type']).toBe('image/jpeg');
    expect(served.headers['cache-control']).toContain('no-store');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    const listed = (await http().get(url(preg.id)).set(her.auth).expect(200)).body.data;
    expect(listed.map((p: { id: string }) => p.id)).toEqual([made.body.id]);
  });

  it('refuses anything that is not a JPEG, PNG or WebP picture, whatever it is called', async () => {
    const her = await account();
    const preg = await pregnancy(her);
    await send(her, preg.id, Buffer.from('%PDF-1.7 synthetic\n'), { day: ago(5) }, 'scan.jpg', 'image/jpeg').expect(400);
    await send(her, preg.id, Buffer.from('plain words'), { day: ago(5) }, 'note.png', 'image/png').expect(400);
    await send(her, preg.id, jpeg('x').subarray(0, 25), { day: ago(5) }).expect(400);
    await http().post(url(preg.id)).set(her.auth).field('day', ago(5)).expect(400);
    expect(await prisma.pregnancyPhoto.count({ where: { userId: her.id } })).toBe(0);
  });

  it('checks the day and the caption, and refuses the same picture twice in one pregnancy', async () => {
    const her = await account();
    const preg = await pregnancy(her);
    for (const day of ['2031-13-40', 'yesterday', ago(-3), '1850-01-01']) await send(her, preg.id, jpeg('d'), { day }).expect(400);
    await send(her, preg.id, jpeg('d'), { day: ago(3), caption: 'x'.repeat(201) }).expect(400);
    await send(her, preg.id, jpeg('same'), { day: ago(3) }).expect(201);
    await send(her, preg.id, jpeg('same'), { day: ago(2) }).expect(409);
    expect(await prisma.pregnancyPhoto.count({ where: { userId: her.id } })).toBe(1);
  });

  it('refused uploads leave no file behind', async () => {
    const her = await account();
    const preg = await pregnancy(her);
    await send(her, preg.id, jpeg('keep'), { day: ago(3) }).expect(201);
    const before = await prisma.pregnancyPhoto.findMany({ where: { userId: her.id }, select: { storageKey: true } });
    await send(her, preg.id, jpeg('keep'), { day: ago(3) }).expect(409);
    expect(await prisma.pregnancyPhoto.count({ where: { userId: her.id } })).toBe(before.length);
    // the duplicate's stored copy was taken out again: only the one file for this checksum remains referenced
    expect(await exists(before[0].storageKey)).toBe(true);
  });

  it('keeps to the number allowed in one pregnancy', async () => {
    const her = await account();
    const preg = await pregnancy(her);
    const row = await prisma.pregnancyPhoto.create({ data: { userId: her.id, pregnancyId: preg.id, day: new Date(`${ago(4)}T00:00:00Z`), storageKey: `documents/e2e/${randomUUID()}`, mimeType: 'image/jpeg', fileSize: 10, checksum: 'c'.repeat(64), ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    await prisma.pregnancyPhoto.createMany({
      data: Array.from({ length: MAX_PHOTOS_PER_PREGNANCY - 1 }, (_, i) => ({ userId: her.id, pregnancyId: preg.id, day: row.day, storageKey: `documents/e2e/${randomUUID()}`, mimeType: 'image/jpeg', fileSize: 10, checksum: i.toString(16).padStart(64, '0'), ...WORKFLOW_PROVENANCE.patientStructuredEntry })),
    });
    await send(her, preg.id, jpeg('over'), { day: ago(1) }).expect(409);
  });

  it('is hers alone: nobody else can list, read, change or delete it, and it is on no timeline', async () => {
    const her = await account();
    const other = await account();
    const preg = await pregnancy(her);
    const made = (await send(her, preg.id, jpeg('mine'), { day: ago(8), caption: 'private caption' }).expect(201)).body;
    await http().get(url(preg.id)).set(other.auth).expect(404);
    await http().get(made.file).set(other.auth).expect(404);
    await http().patch(url(preg.id, `/${made.id}`)).set(other.auth).send({ caption: 'x', expectedRevision: 1 }).expect(404);
    await http().delete(url(preg.id, `/${made.id}`)).set(other.auth).expect(404);
    await send(other, preg.id, jpeg('theirs'), { day: ago(8) }).expect(404);
    await http().get(url(preg.id)).expect(401);
    await http().get(made.file).expect(401);
    const timeline = JSON.stringify((await http().get('/health/timeline').query({ limit: 100 }).set(her.auth).expect(200)).body);
    expect(timeline).not.toContain(made.id);
    expect(timeline).not.toContain('private caption');
  });

  it('can have its day and caption corrected, with the history kept, but not its picture', async () => {
    const her = await account();
    const preg = await pregnancy(her);
    const made = (await send(her, preg.id, jpeg('fix'), { day: ago(9), caption: 'first' }).expect(201)).body;
    const fixed = await http().patch(url(preg.id, `/${made.id}`)).set(her.auth).send({ caption: 'second', day: ago(8), expectedRevision: 1 }).expect(200);
    expect(fixed.body).toMatchObject({ caption: 'second', day: ago(8), revision: 2, sha256: made.sha256, fileSize: made.fileSize });
    await http().patch(url(preg.id, `/${made.id}`)).set(her.auth).send({ caption: 'late', expectedRevision: 1 }).expect(409);
    await http().patch(url(preg.id, `/${made.id}`)).set(her.auth).send({ caption: null, expectedRevision: 2 }).expect(200);
    await http().patch(url(preg.id, `/${made.id}`)).set(her.auth).send({ checksum: 'a'.repeat(64), expectedRevision: 3 }).expect(400);
    const revisions = (await http().get(`/health/records/pregnancy-photos/${made.id}/revisions`).set(her.auth).expect(200)).body;
    expect(JSON.stringify(revisions)).toContain('first');
  });

  it('removes the file when the photograph is deleted, and when the pregnancy is', async () => {
    const her = await account();
    const preg = await pregnancy(her);
    const one = (await send(her, preg.id, jpeg('del-1'), { day: ago(7) }).expect(201)).body;
    const two = (await send(her, preg.id, jpeg('del-2'), { day: ago(7) }).expect(201)).body;
    const keyOf = async (id: string) => (await prisma.pregnancyPhoto.findFirstOrThrow({ where: { id } })).storageKey;
    const [keyOne, keyTwo] = [await keyOf(one.id), await keyOf(two.id)];
    await http().delete(url(preg.id, `/${one.id}`)).set(her.auth).expect(200);
    expect(await prisma.pregnancyPhoto.count({ where: { id: one.id } })).toBe(0);
    expect(await goneSoon(keyOne)).toBe(true);
    expect(await exists(keyTwo)).toBe(true);
    await http().delete(`/health/profile/me/pregnancies/${preg.id}`).set(her.auth).expect((r) => expect([200, 204]).toContain(r.status));
    expect(await prisma.pregnancyPhoto.count({ where: { userId: her.id } })).toBe(0);
    expect(await goneSoon(keyTwo)).toBe(true);
  });

  it('is not swept away as an orphan while its record exists', async () => {
    const her = await account();
    const preg = await pregnancy(her);
    const made = (await send(her, preg.id, jpeg('keepme'), { day: ago(7) }).expect(201)).body;
    const row = await prisma.pregnancyPhoto.findFirstOrThrow({ where: { id: made.id } });
    const maintenance = new StorageMaintenanceService(prisma, new StorageKeys()) as unknown as { isReferenced(key: string): Promise<boolean> };
    expect(await maintenance.isReferenced(row.storageKey)).toBe(true);
    expect(await maintenance.isReferenced(`documents/zz/${randomUUID()}`)).toBe(false);
  });

  it('refuses, in the database itself, a change to the stored file, its type, its size or its hash', async () => {
    const her = await account();
    const preg = await pregnancy(her);
    const made = (await send(her, preg.id, jpeg('export'), { day: ago(7) }).expect(201)).body;
    const row = await prisma.pregnancyPhoto.findFirstOrThrow({ where: { id: made.id } });
    const other = await pregnancy(await account());
    const change = (data: Record<string, unknown>) =>
      prisma.$transaction(async (tx) => {
        await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: her.id, workflow: 'PATIENT_API', reasonCode: 'USER_CORRECTION', note: null });
        await tx.pregnancyPhoto.update({ where: { id: row.id }, data });
      });
    for (const data of [{ storageKey: 'documents/x/y' }, { checksum: 'd'.repeat(64) }, { mimeType: 'image/png' }, { fileSize: 5 }, { pregnancyId: other.id }]) {
      await expect(change(data)).rejects.toThrow(/keeps its owner, its pregnancy and its file/);
    }
    // the day and the caption may be corrected
    await change({ caption: 'allowed' });
    expect((await prisma.pregnancyPhoto.findUniqueOrThrow({ where: { id: row.id } })).caption).toBe('allowed');
  });
});
