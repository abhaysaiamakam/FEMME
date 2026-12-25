import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';

import { LaboratoryResultsController } from './laboratory-results.controller.js';
import { LabHistoryService } from './lab-history.service.js';
import { LaboratoryResultsService } from './laboratory-results.service.js';

@Module({
  imports: [AuthenticationModule, AccessControlModule, AuditModule],
  controllers: [LaboratoryResultsController],
  providers: [LaboratoryResultsService, LabHistoryService],
  exports: [LabHistoryService],
})
export class LaboratoryResultsModule {}
