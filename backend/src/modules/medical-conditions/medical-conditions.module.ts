import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';

import { MedicalConditionsController } from './medical-conditions.controller.js';
import { MedicalConditionsService } from './medical-conditions.service.js';

@Module({
  imports: [
    AuthenticationModule,
    AccessControlModule,
    AuditModule,
  ],
  controllers: [MedicalConditionsController],
  providers: [MedicalConditionsService],
  exports: [MedicalConditionsService],
})
export class MedicalConditionsModule {}