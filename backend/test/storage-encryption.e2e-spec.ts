import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buffer } from 'node:stream/consumers';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { runStorageAdmin } from '../src/cli/storage-admin.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { CHUNK_BYTES, parseHeader, startsAsEncryptedFile } from '../src/modules/private-storage/encryption/encrypted-file.format.js';
import { LocalPrivateStorageService } from '../src/modules/private-storage/local-private-storage.service.js';
import { StorageMaintenanceService } from '../src/modules/private-storage/maintenance/storage-maintenance.service.js';
import { StorageKeys } from '../src/modules/private-storage/storage-keys.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff } from './helpers/staff-flow.js';

const key = (fill: number) => Buffer.alloc(32, fill).toString('base64');
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const pdf = (size: number) => Buffer.concat([Buffer.from('%PDF-1.7 SYNTHETIC-MARKER '), randomBytes(size)]);

/** M5.1 stage B: documents stored encrypted, damage never delivered as a document, conversion and rotation. Synthetic data. */
describe('encrypted document storage (e2e, M5.1 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: LocalPrivateStorageService;
  let root: string;
  let userId: string;
  let token: string;
  const saved = ['FEMME_PRIVATE_STORAGE_ROOT', 'FEMME_STORAGE_MASTER_KEYS', 'FEMME_STORAGE_ACTIVE_KEY_ID'].map((name) => [name, process.env[name]] as const);

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'femme-encryption-e2e-'));
    process.env.FEMME_PRIVATE_STORAGE_ROOT = root;
    process.env.FEMME_STORAGE_MASTER_KEYS = `old:${key(11)}`;
    delete process.env.FEMME_STORAGE_ACTIVE_KEY_ID;
    app = await createTestApp();
    prisma = app.get(PrismaService);
    storage = app.get(LocalPrivateStorageService);
    const account = await createVerifiedAccount(app, prisma);
    userId = account.userId;
    token = (await login(app, account)).accessToken;
  }, 120_000);

  afterAll(async () => {
    await prisma.legalHold.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await removeTestStaff(prisma);
    await app.close();
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(root, { recursive: true, force: true });
  });

  const upload = async (content: Buffer) => {
    const response = await request(app.getHttpServer())
      .post('/health/documents')
      .set('Authorization', `Bearer ${token}`)
      .field('type', 'LAB_REPORT')
      .attach('file', content, { filename: 'synthetic.pdf', contentType: 'application/pdf' })
      .expect(201);
    return prisma.medicalDocument.findUniqueOrThrow({ where: { id: response.body.id } });
  };
  const download = (id: string) =>
    request(app.getHttpServer())
      .get(`/health/documents/${id}/download`)
      .set('Authorization', `Bearer ${token}`)
      .buffer(true)
      .parse((response, done) => {
        const pieces: Buffer[] = [];
        response.on('data', (piece: Buffer) => pieces.push(piece));
        response.on('end', () => done(null, Buffer.concat(pieces)));
        response.on('error', (error) => done(error, Buffer.concat(pieces)));
        response.on('aborted', () => done(new Error('aborted'), Buffer.concat(pieces)));
      });
  const damage = async (storageKey: string, chunk: number) => {
    const file = path.join(root, storageKey);
    const bytes = await readFile(file);
    bytes[parseHeader(bytes)!.length + chunk * (CHUNK_BYTES + 16) + 9] ^= 1;
    await writeFile(file, bytes);
  };

  it('uploads and downloads the original, keeping only the encrypted form', async () => {
    const content = pdf(5 * CHUNK_BYTES);
    const row = await upload(content);

    const onDisk = await readFile(path.join(root, row.storageKey));
    expect(startsAsEncryptedFile(onDisk)).toBe(true);
    expect(onDisk.includes(Buffer.from('SYNTHETIC-MARKER'))).toBe(false);
    expect(await readdir(path.join(root, '.staging'))).toEqual([]);
    const got = await download(row.id).expect(200);
    expect((got.body as Buffer).equals(content)).toBe(true);
    expect(got.headers['content-length']).toBe(String(content.length));
  });

  it('answers an error, with nothing of the file, when it is damaged at the start', async () => {
    const row = await upload(pdf(1000));
    await damage(row.storageKey, 0);
    const got = await download(row.id);
    expect(got.status).toBe(500);
    expect((got.body as Buffer).toString()).not.toContain('SYNTHETIC-MARKER');
    expect((got.body as Buffer).toString()).not.toContain('STORED_FILE');
    expect((got.body as Buffer).toString()).not.toContain(row.storageKey);
  });

  it('never completes a download of a file damaged further in', async () => {
    const content = pdf(20 * CHUNK_BYTES);
    const row = await upload(content);
    await damage(row.storageKey, 10);
    await expect(download(row.id).then((response) => response)).rejects.toThrow();
    // and the application still answers
    await request(app.getHttpServer()).get('/health/documents').set('Authorization', `Bearer ${token}`).expect(200);
  });

  describe('converting and rotating', () => {
    const maintenance = () => new StorageMaintenanceService(prisma, new StorageKeys());
    const onDisk = (storageKey: string) => readFile(path.join(root, storageKey));
    const keyOf = async (storageKey: string) => parseHeader(await onDisk(storageKey))?.keyId;

    const row = (storageKey: string, content: Buffer, checksum: string | null = sha(content)) =>
      prisma.medicalDocument.create({
        data: { ...WORKFLOW_PROVENANCE.documentUpload, userId, type: 'LAB_REPORT', originalFilename: 'synthetic.pdf', mimeType: 'application/pdf', fileSize: BigInt(content.length), storageKey, checksum },
      });
    const plainFile = async (storageKey: string, content: Buffer) => {
      await mkdir(path.dirname(path.join(root, storageKey)), { recursive: true });
      await writeFile(path.join(root, storageKey), content);
    };
    const plainDocument = async (content: Buffer, checksum?: string | null) => {
      const storageKey = `documents/pl/${randomUUID()}`;
      await plainFile(storageKey, content);
      return { storageKey, content, id: (await row(storageKey, content, checksum)).id };
    };
    const exportRow = (storageKey: string, content: Buffer, expiresAt: Date) =>
      prisma.exportRequest.create({ data: { userId, requestedById: userId, scope: 'ALL', status: 'READY', artefactKey: storageKey, artefactSha256: sha(content), sizeBytes: BigInt(content.length), expiresAt } });

    beforeAll(async () => {
      // Only the files of these cases are in the storage root.
      await rm(root, { recursive: true, force: true });
      await mkdir(root, { recursive: true });
    });

    it('encrypts files stored before, checked against their checksums, and leaves the doubtful ones', async () => {
      const good = await plainDocument(pdf(3 * CHUNK_BYTES));
      const noChecksum = await plainDocument(pdf(10), null);
      const changed = await plainDocument(pdf(100), 'b'.repeat(64));
      const orphan = `documents/pl/${randomUUID()}`;
      await plainFile(orphan, pdf(10));
      const archive = Buffer.from('PK synthetic archive');
      const current = `exports/${randomUUID()}.zip`;
      const expiring = `exports/${randomUUID()}.zip`;
      await plainFile(current, archive);
      await plainFile(expiring, archive);
      await exportRow(current, archive, new Date(Date.now() + 3_600_000));
      await exportRow(expiring, archive, new Date(Date.now() + 60_000));

      expect(await maintenance().status()).toMatchObject({ unencrypted: 6, encryptedByKey: {} });
      expect(await maintenance().encryptExisting()).toEqual({ changed: 3, unchanged: 0, leftAlone: 2, mismatched: 1, failed: 0 });
      expect(await maintenance().encryptExisting()).toEqual({ changed: 0, unchanged: 3, leftAlone: 2, mismatched: 1, failed: 0 });

      expect(await buffer(await storage.openReadStream(good.storageKey))).toEqual(good.content);
      expect(await buffer(await storage.openReadStream(noChecksum.storageKey))).toEqual(noChecksum.content);
      expect(await buffer(await storage.openExportStream(current))).toEqual(archive);
      expect(await onDisk(changed.storageKey)).toEqual(changed.content);
      expect(startsAsEncryptedFile(await onDisk(orphan))).toBe(false);
      expect(startsAsEncryptedFile(await onDisk(expiring))).toBe(false);
      expect(await readdir(path.join(root, '.staging'))).toEqual([]);
      for (const left of [changed.storageKey, orphan, expiring]) await rm(path.join(root, left));
    });

    it('moves files to the active key, after which the old key is not needed', async () => {
      const before = (await maintenance().status()).encryptedByKey.old;
      const sample = await plainDocument(pdf(2 * CHUNK_BYTES));
      await maintenance().encryptExisting();
      process.env.FEMME_STORAGE_MASTER_KEYS = `old:${key(11)},new:${key(22)}`;
      process.env.FEMME_STORAGE_ACTIVE_KEY_ID = 'new';
      const content = (await onDisk(sample.storageKey)).subarray(parseHeader(await onDisk(sample.storageKey))!.length);

      expect(await maintenance().rewrap()).toEqual({ changed: before + 1, unchanged: 0, leftAlone: 0, mismatched: 0, failed: 0 });
      expect(await maintenance().rewrap()).toEqual({ changed: 0, unchanged: before + 1, leftAlone: 0, mismatched: 0, failed: 0 });
      expect(await maintenance().status()).toEqual({ activeKeyId: 'new', encryptedByKey: { new: before + 1 }, unencrypted: 0, unreadableHeader: 0 });
      const after = await onDisk(sample.storageKey);
      expect(after.subarray(parseHeader(after)!.length).equals(content)).toBe(true);

      process.env.FEMME_STORAGE_MASTER_KEYS = `new:${key(22)}`;
      delete process.env.FEMME_STORAGE_ACTIVE_KEY_ID;
      expect(await buffer(await new LocalPrivateStorageService(new StorageKeys()).openReadStream(sample.storageKey))).toEqual(sample.content);
    });

    it('keeps the original when a file is damaged, the key is missing, or the swap is interrupted', async () => {
      process.env.FEMME_STORAGE_MASTER_KEYS = `old:${key(11)}`;
      delete process.env.FEMME_STORAGE_ACTIVE_KEY_ID;
      await rm(path.join(root, 'documents'), { recursive: true, force: true });
      await rm(path.join(root, 'exports'), { recursive: true, force: true });
      const sample = await plainDocument(pdf(2 * CHUNK_BYTES));
      await maintenance().encryptExisting();

      // an interruption between writing the new file and putting it in place
      process.env.FEMME_STORAGE_MASTER_KEYS = `old:${key(11)},new:${key(22)}`;
      process.env.FEMME_STORAGE_ACTIVE_KEY_ID = 'new';
      const broken = maintenance();
      vi.spyOn(broken as never as { replace: () => Promise<boolean> }, 'replace').mockRejectedValueOnce(new Error('interrupted'));
      expect(await broken.rewrap()).toMatchObject({ changed: 0, failed: 1 });
      expect(await keyOf(sample.storageKey)).toBe('old');
      expect(await readdir(path.join(root, '.staging'))).toEqual([]);

      // damaged content is not carried over under a new header
      await damage(sample.storageKey, 1);
      const damaged = await onDisk(sample.storageKey);
      expect(await maintenance().rewrap()).toMatchObject({ changed: 0, failed: 1 });
      expect((await onDisk(sample.storageKey)).equals(damaged)).toBe(true);

      // a file under a key that is no longer configured
      process.env.FEMME_STORAGE_MASTER_KEYS = `new:${key(22)}`;
      delete process.env.FEMME_STORAGE_ACTIVE_KEY_ID;
      expect(await maintenance().rewrap()).toMatchObject({ changed: 0, failed: 1 });
      expect((await onDisk(sample.storageKey)).equals(damaged)).toBe(true);
    });

    it('does not bring back a file whose document was deleted while it worked', async () => {
      await rm(path.join(root, 'documents'), { recursive: true, force: true });
      process.env.FEMME_STORAGE_MASTER_KEYS = `old:${key(11)}`;
      delete process.env.FEMME_STORAGE_ACTIVE_KEY_ID;
      const sample = await plainDocument(pdf(10));
      const service = maintenance();
      const internals = service as never as { readBack: (file: string, storageKey: string) => Promise<string> };
      const read = internals.readBack.bind(service);
      vi.spyOn(internals, 'readBack').mockImplementation(async (file, storageKey) => {
        const result = await read(file, storageKey);
        // she deletes it now: the record goes first, then the file
        await prisma.medicalDocument.delete({ where: { id: sample.id } });
        await rm(path.join(root, storageKey));
        return result;
      });
      expect(await service.encryptExisting()).toMatchObject({ changed: 0, leftAlone: 1, failed: 0 });
      expect(await readdir(path.join(root, 'documents/pl'))).toEqual([]);
      expect(await readdir(path.join(root, '.staging'))).toEqual([]);
    });

    it('holds the record while it swaps, so a deletion waits for the swap', async () => {
      const sample = await plainDocument(pdf(10));
      const service = maintenance();
      const internals = service as never as { reference: (db: unknown, storageKey: string, lock: boolean) => Promise<unknown> };
      const real = internals.reference.bind(service);
      let deletion: Promise<unknown> | undefined;
      let deletedDuringSwap: boolean | undefined;
      vi.spyOn(internals, 'reference').mockImplementation(async (db, storageKey, lock) => {
        const found = await real(db, storageKey, lock);
        if (lock) {
          let done = false;
          deletion = prisma.medicalDocument.delete({ where: { id: sample.id } }).then(() => (done = true));
          await new Promise((resolve) => setTimeout(resolve, 300));
          deletedDuringSwap = done;
        }
        return found;
      });
      expect(await service.encryptExisting()).toMatchObject({ changed: 1 });
      await deletion;
      expect(deletedDuringSwap).toBe(false);
    });

    it('counts files no record points to, and removes only old ones, never a referenced one (TD-110)', async () => {
      await rm(path.join(root, 'documents'), { recursive: true, force: true });
      await rm(path.join(root, 'exports'), { recursive: true, force: true });
      const kept = await plainDocument(pdf(10));
      const archive = Buffer.from('PK synthetic');
      const expired = `exports/${randomUUID()}.zip`;
      await plainFile(expired, archive);
      await exportRow(expired, archive, new Date(Date.now() - 60_000));
      const [old, fresh, oldExport] = [`documents/or/${randomUUID()}`, `documents/or/${randomUUID()}`, `exports/${randomUUID()}.zip`];
      for (const storageKey of [old, fresh, oldExport]) await plainFile(storageKey, pdf(10));
      const longAgo = new Date(Date.now() - 25 * 3_600_000);
      for (const storageKey of [kept.storageKey, expired, old, oldExport]) await utimes(path.join(root, storageKey), longAgo, longAgo);
      const present = () => Promise.all([kept.storageKey, expired, old, fresh, oldExport].map((storageKey) => stat(path.join(root, storageKey)).then(() => true, () => false)));

      expect(await maintenance().orphans(false)).toEqual({ referenced: 2, orphaned: 2, tooRecent: 1, removed: 0, failed: 0 });
      expect(await present()).toEqual([true, true, true, true, true]);

      const staff = await createStaff(app, prisma, [StaffRole.ADMIN]);
      const hold = await prisma.legalHold.create({ data: { userId, subjectHash: 'a'.repeat(64), placedById: staff.staffId, reason: 'Synthetic hold for the orphan removal test' } });
      expect(await maintenance().orphans(true)).toMatchObject({ removed: 0, refused: 'LEGAL_HOLD' });
      expect(await present()).toEqual([true, true, true, true, true]);
      await prisma.legalHold.delete({ where: { id: hold.id } });

      expect(await maintenance().orphans(true)).toEqual({ referenced: 2, orphaned: 2, tooRecent: 1, removed: 2, failed: 0 });
      expect(await present()).toEqual([true, true, false, true, false]);
    }, 60_000);

    it('removes nothing when the database knows none of the files, as with the wrong database', async () => {
      await rm(path.join(root, 'documents'), { recursive: true, force: true });
      await rm(path.join(root, 'exports'), { recursive: true, force: true });
      const strange = `documents/or/${randomUUID()}`;
      await plainFile(strange, pdf(10));
      const longAgo = new Date(Date.now() - 25 * 3_600_000);
      await utimes(path.join(root, strange), longAgo, longAgo);
      const lines: string[] = [];
      const io = { out: (line: string) => lines.push(line), err: (line: string) => lines.push(line) };

      expect(await runStorageAdmin(['remove-orphans'], io)).toBe(2);
      expect(JSON.parse(lines[0])).toMatchObject({ orphaned: 1, removed: 0, refused: 'NOTHING_REFERENCED' });
      expect((await stat(path.join(root, strange))).isFile()).toBe(true);
      const environment = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      lines.length = 0;
      expect(await runStorageAdmin(['remove-orphans'], io)).toBe(2);
      expect(lines).toEqual(['Refused: add --confirm-production to change files in production.']);
      expect(await runStorageAdmin(['orphans'], io)).toBe(0);
      process.env.NODE_ENV = environment;
    }, 60_000);

    it('as a command: prints counts and key ids only, and refuses what it should', async () => {
      await rm(path.join(root, 'documents'), { recursive: true, force: true });
      const sample = await plainDocument(pdf(10));
      const lines: string[] = [];
      const io = { out: (line: string) => lines.push(line), err: (line: string) => lines.push(line) };

      expect(await runStorageAdmin([], io)).toBe(2);
      expect(await runStorageAdmin(['delete-everything'], io)).toBe(2);
      expect(await runStorageAdmin(['status', '--force'], io)).toBe(2);
      const environment = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      expect(await runStorageAdmin(['encrypt-existing'], io)).toBe(2);
      expect(await runStorageAdmin(['rewrap'], io)).toBe(2);
      process.env.NODE_ENV = environment;
      expect(startsAsEncryptedFile(await onDisk(sample.storageKey))).toBe(false);

      lines.length = 0;
      expect(await runStorageAdmin(['encrypt-existing'], io)).toBe(0);
      expect(await runStorageAdmin(['status'], io)).toBe(0);
      const changed = await plainDocument(pdf(10), 'c'.repeat(64));
      expect(await runStorageAdmin(['encrypt-existing'], io)).toBe(1);
      const printed = lines.join('\n');
      for (const secret of [sample.storageKey, changed.storageKey, sample.id, userId, key(11), root]) expect(printed).not.toContain(secret);
    }, 60_000);
  });
});
