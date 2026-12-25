import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { WellbeingModule } from '../wellbeing/wellbeing.module.js';
import { CHECK_IN_PLANNER_QUEUE, CheckInPlannerProcessor } from './check-in-planner.processor.js';
import { CheckInPlannerService } from './check-in-planner.service.js';
import { CheckInSenderService } from './check-in-sender.service.js';
import { CheckInFollowUpsService } from './check-in-follow-ups.service.js';
import { CheckInInactivityService } from './check-in-inactivity.service.js';
import { CheckInOccurrencesController } from './check-in-occurrences.controller.js';
import { CheckInResponsesService } from './check-in-responses.service.js';
import { CheckInSchedulesController } from './check-in-schedules.controller.js';
import { CheckInSchedulesService } from './check-in-schedules.service.js';

/** M8.3: her check-ins and tracking reminders. Nothing outside this module may write a schedule (D5). */
@Module({
  imports: [AuthenticationModule, AuditModule, NotificationsModule, WellbeingModule, BullModule.registerQueue({ name: CHECK_IN_PLANNER_QUEUE })],
  controllers: [CheckInSchedulesController, CheckInOccurrencesController],
  providers: [CheckInSchedulesService, CheckInResponsesService, CheckInPlannerService, CheckInSenderService, CheckInFollowUpsService, CheckInInactivityService, CheckInPlannerProcessor],
  // M13.6: a tracking reminder or a pause of all check-ins she asked FEMME AI for is made by this service, with her confirmation token
  exports: [CheckInSchedulesService],
})
export class CheckInSchedulesModule {}
