
import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';

import { SymptomEntriesController } from './symptom-entries.controller.js';
import { SymptomEntriesService } from './symptom-entries.service.js';

@Module({
  imports: [
    AuthenticationModule,
    AccessControlModule,
    AuditModule,
  ],
  controllers: [SymptomEntriesController],
  providers: [SymptomEntriesService],
  exports: [SymptomEntriesService],
})
export class SymptomEntriesModule {}
