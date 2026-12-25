
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  writeFile,
  lstat,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { NotFoundException } from '@nestjs/common';
import { LocalPrivateStorageService } from '../local-private-storage.service.js';

describe('LocalPrivateStorageService', () => {
  let root: string;
  let service: LocalPrivateStorageService;
  let previousRoot: string | undefined;

  beforeEach(async () => {
    previousRoot = process.env.FEMME_PRIVATE_STORAGE_ROOT;
    root = await mkdtemp(
      path.join(tmpdir(), 'femme-storage-unit-'),
    );

    process.env.FEMME_PRIVATE_STORAGE_ROOT = root;
    process.env.FEMME_STORAGE_MASTER_KEYS = `unit:${Buffer.alloc(32, 4).toString('base64')}`;
    service = new LocalPrivateStorageService();
  });

  afterEach(async () => {
    delete process.env.FEMME_STORAGE_MASTER_KEYS;
    await rm(root, { recursive: true, force: true });

    if (previousRoot === undefined) {
      delete process.env.FEMME_PRIVATE_STORAGE_ROOT;
    } else {
      process.env.FEMME_PRIVATE_STORAGE_ROOT = previousRoot;
    }
  });

  async function createStagedFile(
    name: string,
    content: Buffer,
  ): Promise<string> {
    const staging = path.join(root, '.staging');
    await mkdir(staging, { recursive: true });

    const filePath = path.join(staging, name);
    await writeFile(filePath, content);

    return filePath;
  }

  it('stores a file under an opaque generated key', async () => {
    const content = Buffer.from('%PDF-1.7\nFEMME test document');
    const source = await createStagedFile('upload-1', content);

    const stored = await service.store(
      source,
      'application/pdf',
    );

    expect(stored.storageKey).toMatch(
      /^documents\/[a-f0-9-]{2}\/[a-f0-9-]{36}$/,
    );
    expect(stored.storageKey).not.toContain('upload-1');
    expect(stored.size).toBe(content.length);
    expect(stored.mimeType).toBe('application/pdf');
    expect(stored.checksum).toBe(
      createHash('sha256').update(content).digest('hex'),
    );
  });

  it('stores files with restrictive permissions', async () => {
    const source = await createStagedFile(
      'upload-2',
      Buffer.from('%PDF-1.7\nPrivate'),
    );

    const stored = await service.store(
      source,
      'application/pdf',
    );

    const file = await lstat(
      path.join(root, stored.storageKey),
    );

    expect(file.isFile()).toBe(true);
    expect(file.mode & 0o777).toBe(0o600);
  });

  it('opens the stored file as a readable stream', async () => {
    const content = Buffer.from('%PDF-1.7\nStream content');
    const source = await createStagedFile('upload-3', content);

    const stored = await service.store(
      source,
      'application/pdf',
    );

    const stream = await service.openReadStream(
      stored.storageKey,
    );

    const chunks: Buffer[] = [];

    for await (const chunk of stream) {
      chunks.push(Buffer.from(chunk));
    }

    expect(Buffer.concat(chunks)).toEqual(content);
  });

  it('does not allow storage path traversal', async () => {
    await expect(
      service.openReadStream('documents/../../etc/passwd'),
    ).rejects.toThrow(NotFoundException);

    await expect(
      service.delete('documents/../../etc/passwd'),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects a missing file when opening a stream', async () => {
    await expect(
      service.openReadStream(
        'documents/aa/00000000-0000-0000-0000-000000000000',
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('deletes a stored file', async () => {
    const source = await createStagedFile(
      'upload-4',
      Buffer.from('%PDF-1.7\nDelete me'),
    );

    const stored = await service.store(
      source,
      'application/pdf',
    );

    await service.delete(stored.storageKey);

    await expect(
      readFile(path.join(root, stored.storageKey)),
    ).rejects.toThrow();
  });

  it('treats deleting an already missing file as idempotent', async () => {
    await expect(
      service.delete(
        'documents/aa/00000000-0000-0000-0000-000000000000',
      ),
    ).resolves.toBeUndefined();
  });

  it('does not accept an empty source file', async () => {
    const source = await createStagedFile(
      'empty-upload',
      Buffer.alloc(0),
    );

    await expect(
      service.store(source, 'application/pdf'),
    ).rejects.toThrow('Invalid staged document');
  });
});
