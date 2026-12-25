import { BadRequestException, Controller, Get, Header, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { GoalProgressService } from './goal-progress.service.js';
import { DEFAULT_PERIOD, LifestyleSummaryService, PERIODS } from './lifestyle-summary.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

function period(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_PERIOD;
  const days = Number(raw);
  if (!(PERIODS as readonly number[]).includes(days)) throw new BadRequestException(`days must be one of ${PERIODS.join(', ')}`);
  return days;
}

/** Her own everyday records, counted and never judged (H4 stage C, M17.3). Owner only; no route names another account. */
@Controller('health/lifestyle')
@UseGuards(JwtAuthGuard)
export class LifestyleSummaryController {
  constructor(
    private readonly summary: LifestyleSummaryService,
    private readonly goals: GoalProgressService,
  ) {}

  @Get('activity-consistency')
  @Header('Cache-Control', 'private, no-store')
  consistency(@Req() req: AuthenticatedRequest, @Query('days') days?: string) {
    return this.summary.activityConsistency(req.user.userId, period(days));
  }

  @Get('observations')
  @Header('Cache-Control', 'private, no-store')
  observations(@Req() req: AuthenticatedRequest, @Query('days') days?: string) {
    return this.summary.observations(req.user.userId, period(days));
  }

  @Get('goal-progress')
  @Header('Cache-Control', 'private, no-store')
  goalProgress(@Req() req: AuthenticatedRequest) {
    return this.goals.progress(req.user.userId);
  }
}
