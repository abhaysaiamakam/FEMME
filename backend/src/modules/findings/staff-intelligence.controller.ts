import { Controller, Get } from '@nestjs/common';

import { RequireStaffPermission, StaffAuthenticated } from '../staff/staff-auth.guard.js';
import { IntelligenceMetrics, type IntelligenceStatus } from './intelligence-metrics.service.js';

/**
 * Intelligence monitoring for staff (OPS-025, OPS-026). Aggregates only: counts and ages, no patient, no
 * record, no finding identifier, no health data. Needs the monitoring permission; no role gets health-record
 * access by it.
 */
@Controller('staff/intelligence')
@StaffAuthenticated()
export class StaffIntelligenceController {
  constructor(private readonly metrics: IntelligenceMetrics) {}

  @Get('status')
  @RequireStaffPermission('INTELLIGENCE_MONITOR')
  status(): Promise<IntelligenceStatus> {
    return this.metrics.snapshot();
  }
}
