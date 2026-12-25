import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ExperienceModule } from '../experience/experience.module.js';
import { WellbeingModule } from '../wellbeing/wellbeing.module.js';
import { GoalProgressService } from './goal-progress.service.js';
import { LifestyleSummaryController } from './lifestyle-summary.controller.js';
import { LifestyleSummaryService } from './lifestyle-summary.service.js';

/** Activity consistency, lifestyle observations and goal progress, all counted from her own records (H4 stage C, M17.3). */
@Module({
  imports: [AuthenticationModule, ExperienceModule, WellbeingModule],
  controllers: [LifestyleSummaryController],
  providers: [LifestyleSummaryService, GoalProgressService],
  exports: [GoalProgressService, LifestyleSummaryService],
})
export class LifestyleSummaryModule {}
