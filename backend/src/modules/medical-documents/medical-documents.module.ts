import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { PrivateStorageModule } from '../private-storage/private-storage.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { DocumentProcessingModule } from '../document-processing/document-processing.module.js';
import { LaboratoryResultsModule } from '../laboratory-results/laboratory-results.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { ExtractionCorrectionsController } from './extraction-corrections.controller.js';
import { RecordsSummaryController } from './records-summary.controller.js';

import {
  MedicalDocumentsController,
} from './medical-documents.controller.js';

import {
  MedicalDocumentsService,
} from './medical-documents.service.js';

import { DocumentTagsController } from './tags/document-tags.controller.js';
import { DocumentTagsService } from './tags/document-tags.service.js';

@Module({
  imports: [
    AuthenticationModule,
    AccessControlModule,
    AuditModule,
    PrivateStorageModule,
    DocumentProcessingModule,
    OutboxModule,
    LaboratoryResultsModule,
    StaffModule,
  ],

  controllers: [
    MedicalDocumentsController,
    DocumentTagsController,
    ExtractionCorrectionsController,
    RecordsSummaryController,
  ],

  providers: [
    MedicalDocumentsService,
    DocumentTagsService,
  ],

  exports: [
    MedicalDocumentsService,
  ],
})
export class MedicalDocumentsModule {}