
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { PrivateStorageModule } from '../private-storage/private-storage.module.js';

import {
  DOCUMENT_PROCESSING_QUEUE,
} from './document-processing.constants.js';

import {
  DocumentProcessingService,
} from './document-processing.service.js';

import {
  DocumentOutboxDispatcherService,
} from './document-outbox-dispatcher.service.js';

import {
  DocumentExtractionProcessor,
} from './document-extraction.processor.js';

import { DocumentProcessingHealth } from './document-processing.health.js';
import { QueueConnectionMonitor } from './queue-connection-monitor.js';

@Module({
  imports: [
    BullModule.registerQueue({
      name: DOCUMENT_PROCESSING_QUEUE,
    }),
    AuthenticationModule,
    AccessControlModule,
    AuditModule,
    PrivateStorageModule,
  ],

  providers: [
    DocumentProcessingService,
    DocumentOutboxDispatcherService,
    DocumentExtractionProcessor,
    DocumentProcessingHealth,
    QueueConnectionMonitor,
  ],

  exports: [
    DocumentProcessingService,
    DocumentProcessingHealth,
  ],
})
export class DocumentProcessingModule {}
