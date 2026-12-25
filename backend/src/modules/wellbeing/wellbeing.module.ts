import { Module } from '@nestjs/common';

import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ActivityEntriesController } from './activity-entries.controller.js';
import { ActivityEntriesService } from './activity-entries.service.js';
import { CheckInsController } from './check-ins.controller.js';
import { CheckInsService } from './check-ins.service.js';
import { JournalController } from './journal.controller.js';
import { JournalService } from './journal.service.js';
import { FoodEntriesController } from './food-entries.controller.js';
import { FoodEntriesService } from './food-entries.service.js';
import { HydrationEntriesController } from './hydration-entries.controller.js';
import { HydrationEntriesService } from './hydration-entries.service.js';
import { SleepEntriesController } from './sleep-entries.controller.js';
import { SleepEntriesService } from './sleep-entries.service.js';

/** Everyday lifestyle and wellbeing logs (M10.1). Records only: nothing here scores, advises or infers. */
@Module({
  imports: [AuthenticationModule, AccessControlModule, AuditModule],
  controllers: [SleepEntriesController, ActivityEntriesController, FoodEntriesController, HydrationEntriesController, CheckInsController, JournalController],
  providers: [SleepEntriesService, ActivityEntriesService, FoodEntriesService, HydrationEntriesService, CheckInsService, JournalService],
  // M8.3: an answer to a check-in prompt makes its record through this service, the only writer of the table
  // M12.2: her pregnancy view asks the journal service for the dates of her entries, and gets nothing else
  exports: [CheckInsService, JournalService, SleepEntriesService, HydrationEntriesService, FoodEntriesService, ActivityEntriesService],
})
export class WellbeingModule {}
