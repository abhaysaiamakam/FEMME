import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';

import { ReproductiveObservationsController } from './reproductive-observations.controller.js';
import { ReproductiveObservationsService } from './reproductive-observations.service.js';

@Module({
  imports: [
    AuthenticationModule,
    AccessControlModule,
    AuditModule,
  ],
  controllers: [ReproductiveObservationsController],
  providers: [ReproductiveObservationsService],
  exports: [ReproductiveObservationsService],
})
export class ReproductiveObservationsModule {}