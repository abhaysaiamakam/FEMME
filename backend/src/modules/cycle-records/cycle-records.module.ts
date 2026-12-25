
import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';

import { CycleRecordsController } from './cycle-records.controller.js';
import { CycleRecordsService } from './cycle-records.service.js';

@Module({
  imports: [
    AuthenticationModule,
    AccessControlModule,
    AuditModule,
  ],
  controllers: [CycleRecordsController],
  providers: [CycleRecordsService],
  exports: [CycleRecordsService],
})
export class CycleRecordsModule {}
