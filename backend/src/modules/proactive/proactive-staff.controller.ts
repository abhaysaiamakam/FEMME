import { Controller, Get, Header, Query } from '@nestjs/common';

import { RequireStaffPermission, StaffAuthenticated } from '../staff/staff-auth.guard.js';
import { ProactiveInsightsService } from './insights.service.js';

/** Staff's view of how the proactive engine behaves: aggregates and reason codes only, a group under five withheld, never a woman or a value (M14.4 D35, D36). */
@Controller('staff/proactive')
@StaffAuthenticated()
export class StaffProactiveController {
  constructor(private readonly insights: ProactiveInsightsService) {}

  /** What women did with what was pointed out: the reminder-usefulness slot of the personalisation evaluation. */
  @Get('usefulness')
  @Header('Cache-Control', 'no-store')
  @RequireStaffPermission('INTELLIGENCE_MONITOR')
  usefulness() {
    return this.insights.usefulness();
  }

  /** Why the engine said or held back, as counts by policy version, kind, outcome and reason. */
  @Get('decisions')
  @Header('Cache-Control', 'no-store')
  @RequireStaffPermission('INTELLIGENCE_MONITOR')
  decisions(@Query('days') days?: string) {
    return this.insights.decisions(new Date(), Number.parseInt(days ?? '30', 10) || 30);
  }
}
