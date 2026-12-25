import { Controller, Get, Header } from '@nestjs/common';

import { RequireStaffPermission, StaffAuthenticated } from '../staff/staff-auth.guard.js';
import { AiSafetyMetrics } from './ai-safety-metrics.service.js';

/** Staff monitoring of the AI safety layer: numbers only, never a question, an answer or a person. */
@Controller('staff/ai')
@StaffAuthenticated()
export class StaffAiSafetyController {
  constructor(private readonly metrics: AiSafetyMetrics) {}

  @Get('safety-metrics')
  @Header('Cache-Control', 'no-store')
  @RequireStaffPermission('INTELLIGENCE_MONITOR')
  snapshot() {
    return { ...this.metrics.snapshot(), alerts: this.metrics.alerts() };
  }
}
