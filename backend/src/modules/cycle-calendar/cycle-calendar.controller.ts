import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { CycleCalendarService } from './cycle-calendar.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** `GET /health/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD[&asOf=YYYY-MM-DD]`: her calendar for at most 366 days (M7.3). */
@Controller('health/calendar')
@UseGuards(JwtAuthGuard)
export class CycleCalendarController {
  constructor(private readonly calendar: CycleCalendarService) {}

  @Get()
  get(@Req() req: AuthenticatedRequest, @Query() query: { from?: unknown; to?: unknown; asOf?: unknown }) {
    return this.calendar.getCalendar(req.user.userId, query);
  }
}
