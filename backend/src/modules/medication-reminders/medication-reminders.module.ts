import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { MedicationsModule } from '../medications/medications.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { MedicationRemindersController, ReminderControlsController } from './medication-reminders.controller.js';
import { MedicationRemindersService } from './medication-reminders.service.js';
import { REMINDER_PLANNER_QUEUE, ReminderPlannerProcessor } from './reminder-planner.processor.js';
import { ReminderMissedService } from './reminder-missed.service.js';
import { ReminderPlannerService } from './reminder-planner.service.js';
import { ReminderSenderService } from './reminder-sender.service.js';

/** M8.2: medication reminders. From medications it uses the dose log service only; nothing that writes a schedule. */
@Module({
  imports: [AuthenticationModule, AuditModule, MedicationsModule, NotificationsModule, BullModule.registerQueue({ name: REMINDER_PLANNER_QUEUE })],
  controllers: [MedicationRemindersController, ReminderControlsController],
  providers: [MedicationRemindersService, ReminderPlannerService, ReminderSenderService, ReminderMissedService, ReminderPlannerProcessor],
  // M13.6: switching one medicine's reminder on or off, or its minutes, at her request is done by this service, with her confirmation token
  exports: [MedicationRemindersService],
})
export class MedicationRemindersModule {}
