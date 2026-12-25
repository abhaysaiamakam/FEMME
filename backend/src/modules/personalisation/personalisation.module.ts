import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConsentModule } from '../consent/consent.module.js';
import { ExperienceModule } from '../experience/experience.module.js';
import { HealthProfileModule } from '../health-profile/health-profile.module.js';
import { LifeStageModule } from '../life-stage/life-stage.module.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { EvaluationService } from './evaluation.service.js';
import { OutcomesService } from './outcomes.service.js';
import { PersonalisationController, StaffPersonalisationEvaluationController } from './personalisation.controller.js';
import { PERSONALISATION_QUEUE, PersonalisationProcessor } from './personalisation.processor.js';
import { PersonalisationService } from './personalisation.service.js';

/**
 * Preference store and transparency (M14.1). **Nothing exports this module**: no health, findings, cross-condition or AI-context
 * module may import it, so how she uses the app cannot reach a health conclusion (PAH-012).
 */
@Module({
  imports: [StaffModule, AuditModule, AuthenticationModule, ConsentModule, ExperienceModule, HealthProfileModule, LifeStageModule, OnboardingModule, BullModule.registerQueue({ name: PERSONALISATION_QUEUE })],
  controllers: [PersonalisationController, StaffPersonalisationEvaluationController],
  providers: [PersonalisationService, PersonalisationProcessor, OutcomesService, EvaluationService],
})
export class PersonalisationModule {}
