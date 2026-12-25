import { Module } from '@nestjs/common';

import {
  PRIVATE_DOCUMENT_STORAGE,
} from './private-storage.constants.js';

import {
  LocalPrivateStorageService,
} from './local-private-storage.service.js';

import {
  DocumentFileValidationService,
} from './document-file-validation.service.js';

import {
  StagedUploadCleanupInterceptor,
} from './staged-upload-cleanup.interceptor.js';

import { PrivateStorageHealth } from './private-storage.health.js';
import { MalwareScanner } from './scanning/malware-scanner.service.js';
import { StorageKeys } from './storage-keys.service.js';

@Module({
  providers: [
    StorageKeys,
    MalwareScanner,
    LocalPrivateStorageService,

    {
      provide: PRIVATE_DOCUMENT_STORAGE,
      useExisting: LocalPrivateStorageService,
    },

    DocumentFileValidationService,
    StagedUploadCleanupInterceptor,
    PrivateStorageHealth,
  ],

  exports: [
    PRIVATE_DOCUMENT_STORAGE,
    LocalPrivateStorageService,
    DocumentFileValidationService,
    StagedUploadCleanupInterceptor,
    PrivateStorageHealth,
    StorageKeys,
  ],
})
export class PrivateStorageModule {}