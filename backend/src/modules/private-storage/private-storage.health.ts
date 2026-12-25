import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import path from 'node:path';

import { Injectable } from '@nestjs/common';

import { getPrivateStorageRoot } from './private-storage.constants.js';

/**
 * Readiness probe for private document storage. Read-only: it never
 * creates directories or files. The storage root is created lazily on the
 * first upload, so a missing root is healthy as long as the nearest
 * existing ancestor is a writable directory.
 */
@Injectable()
export class PrivateStorageHealth {
  async check(root: string = getPrivateStorageRoot()): Promise<void> {
    let candidate = path.resolve(root);

    for (;;) {
      try {
        const info = await stat(candidate);

        if (!info.isDirectory()) {
          throw new Error('PRIVATE_STORAGE_NOT_A_DIRECTORY');
        }

        await access(candidate, constants.W_OK | constants.X_OK);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;

        if (code !== 'ENOENT') {
          throw new Error(
            code === 'EACCES' || code === 'EPERM'
              ? 'PRIVATE_STORAGE_NOT_WRITABLE'
              : error instanceof Error && error.message.startsWith('PRIVATE_STORAGE')
                ? error.message
                : 'PRIVATE_STORAGE_UNAVAILABLE',
          );
        }

        const parent = path.dirname(candidate);

        if (parent === candidate) {
          throw new Error('PRIVATE_STORAGE_UNAVAILABLE');
        }

        candidate = parent;
      }
    }
  }
}
