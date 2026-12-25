import { Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { CycleAnalyticsService } from './cycle-analytics.service.js';
import { CyclePatternsService } from './cycle-patterns.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/**
 * Her cycle analytics (M7.3). The routes share the `health/cycles` prefix with the record routes, whose `:id` route
 * would otherwise take these literals for identifiers: this module is imported before the cycle-records module (an
 * end-to-end test proves the order holds).
 */
@Controller('health/cycles')
@UseGuards(JwtAuthGuard)
export class CycleAnalyticsController {
  constructor(
    private readonly analytics: CycleAnalyticsService,
    private readonly patterns: CyclePatternsService,
  ) {}

  @Get('history')
  history(@Req() req: AuthenticatedRequest) {
    return this.analytics.getHistory(req.user.userId);
  }

  @Get('summary')
  summary(@Req() req: AuthenticatedRequest) {
    return this.analytics.getSummary(req.user.userId);
  }

  @Get('trends')
  trends(@Req() req: AuthenticatedRequest) {
    return this.analytics.getTrends(req.user.userId);
  }

  @Get('patterns')
  getPatterns(@Req() req: AuthenticatedRequest) {
    return this.patterns.getPatterns(req.user.userId);
  }

  /** Asks for a calculation when none is current; 202 because the work happens in the background. */
  @Post('patterns/refresh')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  refreshPatterns(@Req() req: AuthenticatedRequest) {
    return this.patterns.requestRefresh(req.user.userId);
  }
}
