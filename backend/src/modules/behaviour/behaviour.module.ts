import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConsentModule } from '../consent/consent.module.js';
import { WellbeingModule } from '../wellbeing/wellbeing.module.js';
import { BehaviourController } from './behaviour.controller.js';
import { BehaviourService } from './behaviour.service.js';

/** Phone signals with her permission and her own usual (M17.1, M17.2). */
@Module({
  imports: [AuthenticationModule, AuditModule, ConsentModule, WellbeingModule],
  controllers: [BehaviourController],
  providers: [BehaviourService],
  exports: [BehaviourService],
})
export class BehaviourModule {}
