import { Module } from '@nestjs/common';

import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { MedicalConditionsModule } from '../medical-conditions/medical-conditions.module.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { ConditionMentionsController } from './condition-mentions.controller.js';
import { ConditionMentionsService } from './condition-mentions.service.js';

@Module({
  imports: [AccessControlModule, AuditModule, AuthenticationModule, MedicalConditionsModule, OnboardingModule],
  controllers: [ConditionMentionsController],
  providers: [ConditionMentionsService],
})
export class ConditionMentionsModule {}
