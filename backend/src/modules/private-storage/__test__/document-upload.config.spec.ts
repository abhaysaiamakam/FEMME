import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

/** TD-109: uploads are staged in the folder storage uses now, not the one configured when the code loaded. */
describe('upload staging folder', () => {
  const folders: string[] = [];

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
  });

  it('follows a storage root set after the module was loaded', async () => {
    let options: { storage: { getDestination: (request: unknown, file: unknown, done: (error: Error | null, folder: string) => void) => void } } | undefined;
    vi.doMock('multer', async (original) => {
      const real = await original<typeof import('multer')>();
      return { ...real, diskStorage: (settings: { destination: never }) => ({ getDestination: settings.destination }) };
    });
    vi.doMock('@nestjs/platform-express', () => ({ FileInterceptor: (_field: string, given: typeof options) => ((options = given), class {}) }));
    await import('../document-upload.config.js');

    for (let i = 0; i < 2; i += 1) {
      const root = await mkdtemp(path.join(tmpdir(), 'femme-staging-'));
      folders.push(root);
      vi.stubEnv('FEMME_PRIVATE_STORAGE_ROOT', root);
      const folder = await new Promise<string>((resolve, reject) => options!.storage.getDestination({}, {}, (error, to) => (error ? reject(error) : resolve(to))));

      expect(folder).toBe(path.join(root, '.staging'));
      expect((await stat(folder)).mode & 0o777).toBe(0o700);
    }
  });
});
