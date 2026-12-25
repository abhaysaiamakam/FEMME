import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { BehaviourModule } from '../behaviour/behaviour.module.js';
import { CyclePredictionsModule } from '../cycle-predictions/cycle-predictions.module.js';
import { ExperienceModule } from '../experience/experience.module.js';
import { MedicalDocumentsModule } from '../medical-documents/medical-documents.module.js';
import { PregnancyDatingModule } from '../pregnancy-dating/pregnancy-dating.module.js';
import { PregnancyToolsModule } from '../pregnancy-tools/pregnancy-tools.module.js';
import { ProactiveModule } from '../proactive/proactive.module.js';
import { TodayController } from './today.controller.js';
import { TodayService } from './today.service.js';

/** Her Today view, assembled from the services that already hold each part. No table of its own. */
@Module({
  imports: [AuthenticationModule, ExperienceModule, ProactiveModule, PregnancyToolsModule, PregnancyDatingModule, CyclePredictionsModule, MedicalDocumentsModule, BehaviourModule],
  controllers: [TodayController],
  providers: [TodayService],
})
export class TodayModule {}
