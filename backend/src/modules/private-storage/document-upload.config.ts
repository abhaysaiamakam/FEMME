import {
  FileInterceptor,
} from '@nestjs/platform-express';

import {
  diskStorage,
} from 'multer';

import {
  chmod,
  mkdir,
} from 'node:fs/promises';

import {
  randomUUID,
} from 'node:crypto';

import {
  getMaximumDocumentSizeBytes,
  getPrivateStorageRoot,
  getPrivateStorageStagingDirectory,
} from './private-storage.constants.js';

/**
 * Resolved for each upload, as storage and retention resolve it: fixed at load time it could differ
 * from theirs, leaving an upload where nothing cleans it (TD-109).
 */
async function prepareStagingDirectory(): Promise<string> {
  const root = getPrivateStorageRoot();
  const staging = getPrivateStorageStagingDirectory();

  await mkdir(root, {
    recursive: true,
    mode: 0o700,
  });

  await chmod(root, 0o700);

  await mkdir(staging, {
    recursive: true,
    mode: 0o700,
  });

  await chmod(staging, 0o700);

  return staging;
}

export const MedicalDocumentUploadInterceptor =
  FileInterceptor('file', {
    storage: diskStorage({
      destination: (_request, _file, callback) => {
        prepareStagingDirectory()
          .then((staging) => callback(null, staging))
          .catch((error: unknown) => {
            callback(
              error instanceof Error
                ? error
                : new Error('Unable to prepare private upload storage'),
              '',
            );
          });
      },

      filename: (_request, _file, callback) => {
        callback(null, randomUUID());
      },
    }),

    limits: {
      fileSize: getMaximumDocumentSizeBytes(),
      files: 1,
      fields: 10,
      parts: 12,
    },
  });