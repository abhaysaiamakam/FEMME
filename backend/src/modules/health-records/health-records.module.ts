import { Module } from '@nestjs/common';

import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';

import { RecordRevisionsController } from './record-revisions.controller.js';
import { RecordRevisionsService } from './record-revisions.service.js';

/**
 * Revision history of editable records (M2.2, ADR-043). Provenance markers
 * are added by each health route's `recordResponse` mapper (M2.6, TD-39,
 * ADR-055), not by an app-wide interceptor.
 */
@Module({
  imports: [AuthenticationModule, AccessControlModule],
  controllers: [RecordRevisionsController],
  providers: [
    RecordRevisionsService,
  ],
  exports: [RecordRevisionsService],
})
export class HealthRecordsModule {}
