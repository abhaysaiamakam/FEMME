import { randomBytes, createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';

import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CHUNK_BYTES, parseHeader, startsAsEncryptedFile } from '../encryption/encrypted-file.format.js';
import { LocalPrivateStorageService } from '../local-private-storage.service.js';
import { StorageKeys } from '../storage-keys.service.js';

const key = (fill: number) => Buffer.alloc(32, fill).toString('base64');
const VARIABLES = ['FEMME_PRIVATE_STORAGE_ROOT', 'FEMME_STORAGE_MASTER_KEYS', 'FEMME_STORAGE_ACTIVE_KEY_ID', 'MFA_ENCRYPTION_KEY', 'NODE_ENV'] as const;

describe('encrypted private storage (M5.1 stage B)', () => {
  let root: string;
  let saved: Array<string | undefined>;

  beforeEach(async () => {
    saved = VARIABLES.map((name) => process.env[name]);
    root = await mkdtemp(path.join(tmpdir(), 'femme-encrypted-storage-'));
    process.env.FEMME_PRIVATE_STORAGE_ROOT = root;
    process.env.FEMME_STORAGE_MASTER_KEYS = `unit:${key(4)}`;
    delete process.env.FEMME_STORAGE_ACTIVE_KEY_ID;
    delete process.env.MFA_ENCRYPTION_KEY;
  });

  afterEach(async () => {
    VARIABLES.forEach((name, i) => (saved[i] === undefined ? delete process.env[name] : (process.env[name] = saved[i])));
    await rm(root, { recursive: true, force: true });
  });

  const staged = async (content: Buffer) => {
    await mkdir(path.join(root, '.staging'), { recursive: true });
    const file = path.join(root, '.staging', 'upload');
    await writeFile(file, content);
    return file;
  };
  const storedDocument = async (content: Buffer) => {
    const storage = new LocalPrivateStorageService();
    const stored = await storage.store(await staged(content), 'application/pdf');
    return { storage, stored, file: path.join(root, stored.storageKey) };
  };
  const damage = async (file: string, chunk: number) => {
    const bytes = await readFile(file);
    bytes[parseHeader(bytes)!.length + chunk * (CHUNK_BYTES + 16) + 5] ^= 1;
    await writeFile(file, bytes);
  };
  const staging = () => readdir(path.join(root, '.staging'));
  const content = () => Buffer.concat([Buffer.from('%PDF-1.7 SYNTHETIC-MARKER '), randomBytes(3 * CHUNK_BYTES)]);

  it('keeps only the encrypted form, describes the original, and removes the staged copy', async () => {
    const original = content();
    const { storage, stored, file } = await storedDocument(original);
    const onDisk = await readFile(file);

    expect(startsAsEncryptedFile(onDisk)).toBe(true);
    expect(onDisk.includes(Buffer.from('SYNTHETIC-MARKER'))).toBe(false);
    expect(stored.size).toBe(original.length);
    expect(stored.checksum).toBe(createHash('sha256').update(original).digest('hex'));
    expect(await staging()).toEqual([]);
    expect((await buffer(await storage.openReadStream(stored.storageKey))).equals(original)).toBe(true);
  });

  it('writes an export without an unencrypted byte reaching the disk, even part way', async () => {
    const storage = new LocalPrivateStorageService();
    const source = new PassThrough();
    const written = storage.storeExport(source);
    source.write(Buffer.alloc(3 * CHUNK_BYTES, 'SYNTHETIC-MARKER '));

    let partial = Buffer.alloc(0);
    for (let i = 0; i < 100 && partial.length < CHUNK_BYTES; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      const [name] = await staging().catch(() => []);
      if (name) partial = await readFile(path.join(root, '.staging', name));
    }
    expect(startsAsEncryptedFile(partial)).toBe(true);
    expect(partial.includes(Buffer.from('SYNTHETIC-MARKER'))).toBe(false);

    source.end();
    const { storageKey, size } = await written;
    expect(storageKey).toMatch(/^exports\/[a-f0-9-]{36}\.zip$/);
    expect(size).toBe(3 * CHUNK_BYTES);
    expect(await staging()).toEqual([]);
    expect((await buffer(await storage.openExportStream(storageKey))).length).toBe(size);
  });

  it('keeps nothing when the source fails or is empty', async () => {
    const storage = new LocalPrivateStorageService();
    const failing = Readable.from(
      (async function* () {
        yield randomBytes(2 * CHUNK_BYTES);
        throw new Error('synthetic failure');
      })(),
    );
    await expect(storage.storeExport(failing)).rejects.toThrow('synthetic failure');
    await expect(storage.storeExport(Readable.from([]))).rejects.toThrow('Nothing to store');
    expect(await staging()).toEqual([]);
    expect(await readdir(path.join(root, 'exports'))).toEqual([]);
  });

  it('refuses to open a file damaged at its beginning', async () => {
    const { storage, stored, file } = await storedDocument(content());
    await damage(file, 0);
    await expect(storage.openReadStream(stored.storageKey)).rejects.toThrow('STORED_FILE_INTEGRITY_FAILED');
  });

  it('fails the stream when damage is further in, having given only the verified part', async () => {
    const original = content();
    const { storage, stored, file } = await storedDocument(original);
    await damage(file, 2);
    const stream = await storage.openReadStream(stored.storageKey);
    const received: Buffer[] = [];
    await expect(
      (async () => {
        for await (const piece of stream) received.push(piece as Buffer);
      })(),
    ).rejects.toThrow('STORED_FILE_INTEGRITY_FAILED');
    expect(Buffer.concat(received).equals(original.subarray(0, Buffer.concat(received).length))).toBe(true);
    expect(Buffer.concat(received).length).toBeLessThanOrEqual(2 * CHUNK_BYTES);
  });

  it('does not open a plain file, a file moved to another key, or a document as an export', async () => {
    const { storage, stored, file } = await storedDocument(content());
    const moved = 'documents/zz/00000000-0000-0000-0000-000000000000';
    await mkdir(path.join(root, 'documents/zz'), { recursive: true });
    await writeFile(path.join(root, moved), await readFile(file));
    await expect(storage.openReadStream(moved)).rejects.toThrow('STORED_FILE_KEY_UNWRAP_FAILED');
    await writeFile(path.join(root, moved), '%PDF-1.7 left over from before encryption');
    await expect(storage.openReadStream(moved)).rejects.toThrow('STORED_FILE_NOT_ENCRYPTED');
    await expect(storage.openExportStream(stored.storageKey)).rejects.toThrow('Document not found');
  });

  it('can be dropped unread', async () => {
    const { storage, stored } = await storedDocument(content());
    const stream = await storage.openReadStream(stored.storageKey);
    stream.destroy();
    await new Promise((resolve) => stream.once('close', resolve));
    await storage.delete(stored.storageKey);
  });

  it('answers 503 and stores nothing without a key; deletion still works', async () => {
    const { stored } = await storedDocument(content());
    delete process.env.FEMME_STORAGE_MASTER_KEYS;
    const storage = new LocalPrivateStorageService();
    await expect(storage.store(await staged(content()), 'application/pdf')).rejects.toThrow(ServiceUnavailableException);
    await expect(storage.openReadStream(stored.storageKey)).rejects.toThrow(ServiceUnavailableException);
    await expect(storage.storeExport(createReadStream(path.join(root, '.staging', 'upload')))).rejects.toThrow(ServiceUnavailableException);
    await expect(storage.delete(stored.storageKey)).resolves.toBeUndefined();
  });

  it('stops production without a key, and anywhere with a wrong one', () => {
    process.env.NODE_ENV = 'production';
    expect(() => new StorageKeys().onModuleInit()).not.toThrow();
    delete process.env.FEMME_STORAGE_MASTER_KEYS;
    expect(() => new StorageKeys().onModuleInit()).toThrow('FEMME_STORAGE_MASTER_KEYS must be configured in production.');
    process.env.NODE_ENV = 'development';
    expect(() => new StorageKeys().onModuleInit()).not.toThrow();
    process.env.FEMME_STORAGE_MASTER_KEYS = 'broken';
    expect(() => new StorageKeys().onModuleInit()).toThrow(/FEMME_STORAGE_MASTER_KEYS/);
  });
});
