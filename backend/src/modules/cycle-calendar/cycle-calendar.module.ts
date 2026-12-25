import { Module } from '@nestjs/common';

import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { CycleCalendarController } from './cycle-calendar.controller.js';
import { CycleCalendarService } from './cycle-calendar.service.js';

@Module({
  imports: [AuthenticationModule, AccessControlModule],
  controllers: [CycleCalendarController],
  providers: [CycleCalendarService],
  exports: [CycleCalendarService],
})
export class CycleCalendarModule {}
