import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConditionModulesModule } from '../condition-modules/condition-modules.module.js';
import { EmailModule } from '../email/email.module.js';
import { HealthTimelineModule } from '../health-timeline/health-timeline.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { PrivateStorageModule } from '../private-storage/private-storage.module.js';
import { AccountController, ReactivationController } from './account/account.controller.js';
import { DeactivationService } from './account/deactivation.service.js';
import { DOCUMENT_PROCESSING_QUEUE } from '../document-processing/document-processing.constants.js';
import { ANALYSIS_RECALCULATION_QUEUE } from '../findings/findings.constants.js';
import { DELETION_QUEUE } from './deletion/deletion.constants.js';
import { DeletionController, DerivedDataController } from './deletion/deletion.controller.js';
import { DerivedDataService } from './deletion/derived-data.service.js';
import { FindingDeletionController } from './deletion/finding-deletion.controller.js';
import { FindingDeletionService } from './deletion/finding-deletion.service.js';
import { StorageDeletePublisher } from './deletion/storage-delete.publisher.js';
import { FindingsModule } from '../findings/findings.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { DataRightsOperatorController } from './retention/operator.controller.js';
import { DataRightsOperatorService } from './retention/operator.service.js';
import { RETENTION_QUEUE, RetentionProcessor } from './retention/retention.processor.js';
import { RetentionService } from './retention/retention.service.js';
import { DeletionProcessor } from './deletion/deletion.processor.js';
import { DeletionService } from './deletion/deletion.service.js';
import { ErasureService } from './deletion/erasure.service.js';
import { PurgeHookRegistry } from './deletion/purge-hooks.js';
import { QueuePurge } from './deletion/queue-purge.js';
import { ExportBuilderService } from './export/export-builder.service.js';
import { EXPORT_QUEUE } from './export/export.constants.js';
import { ExportController } from './export/export.controller.js';
import { ExportProcessor } from './export/export.processor.js';
import { ExportPublisher } from './export/export.publisher.js';
import { ExportService } from './export/export.service.js';
import { IdentityConfirmationService } from './export/identity-confirmation.service.js';

/** Data rights (M2.7). Export (stage B), deactivation (C), deletion (D), retention, legal holds and operator views (E). */
@Module({
  imports: [StaffModule, FindingsModule, BullModule.registerQueue({ name: RETENTION_QUEUE }, { name: EXPORT_QUEUE }, { name: DELETION_QUEUE }, { name: DOCUMENT_PROCESSING_QUEUE }, { name: ANALYSIS_RECALCULATION_QUEUE }), AuditModule, AuthenticationModule, ConditionModulesModule, ConfigModule, EmailModule, HealthTimelineModule, OutboxModule, PrivateStorageModule],
  controllers: [ExportController, AccountController, ReactivationController, DeletionController, DerivedDataController, FindingDeletionController, DataRightsOperatorController],
  providers: [ExportService, ExportBuilderService, ExportPublisher, ExportProcessor, IdentityConfirmationService, DeactivationService, DeletionService, ErasureService, DeletionProcessor, PurgeHookRegistry, QueuePurge, DerivedDataService, FindingDeletionService, StorageDeletePublisher, RetentionService, RetentionProcessor, DataRightsOperatorService],
  exports: [ExportBuilderService, PurgeHookRegistry],
})
export class DataRightsModule {}
