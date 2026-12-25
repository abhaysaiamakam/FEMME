import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PrivateStorageHealth } from '../private-storage.health.js';

describe('PrivateStorageHealth', () => {
  const health = new PrivateStorageHealth();
  let base: string;

  beforeEach(async () => {
    base = await mkdtemp(path.join(tmpdir(), 'femme-storage-health-'));
  });

  afterEach(async () => {
    await chmod(base, 0o700).catch(() => undefined);
    await rm(base, { recursive: true, force: true });
  });

  it('passes for an existing writable directory', async () => {
    await expect(health.check(base)).resolves.toBeUndefined();
  });

  it('passes for a not-yet-created root under a writable parent, without creating it', async () => {
    const root = path.join(base, 'not', 'created', 'yet');

    await expect(health.check(root)).resolves.toBeUndefined();
    await expect(import('node:fs/promises').then((fs) => fs.stat(root))).rejects.toThrow();
  });

  it('fails when the root is a file, not a directory', async () => {
    const file = path.join(base, 'storage-root');
    await writeFile(file, 'x');

    await expect(health.check(file)).rejects.toThrow('PRIVATE_STORAGE_NOT_A_DIRECTORY');
  });

  it.skipIf(process.getuid?.() === 0)('fails when the directory is not writable', async () => {
    await chmod(base, 0o500);

    await expect(health.check(base)).rejects.toThrow('PRIVATE_STORAGE_NOT_WRITABLE');
  });
});
