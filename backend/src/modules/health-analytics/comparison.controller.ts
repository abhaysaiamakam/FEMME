import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { ComparisonQueryDto, SeriesQueryDto } from './comparison.dto.js';
import { ComparisonService } from './comparison.service.js';

type AuthenticatedRequest = Request & { user: { userId: string } };

/** Her recorded values over a period, and two periods side by side (M11.4). */
@Controller('health/analytics')
@UseGuards(JwtAuthGuard)
export class ComparisonController {
  constructor(private readonly comparisons: ComparisonService) {}

  @Get('series')
  series(@Req() req: AuthenticatedRequest, @Query() query: SeriesQueryDto) {
    const { from, to, ...choice } = query;
    return this.comparisons.series(req.user.userId, choice, { from, to });
  }

  @Get('comparison')
  compare(@Req() req: AuthenticatedRequest, @Query() query: ComparisonQueryDto) {
    const { firstFrom, firstTo, secondFrom, secondTo, ...choice } = query;
    return this.comparisons.compare(req.user.userId, choice, { from: firstFrom, to: firstTo }, { from: secondFrom, to: secondTo });
  }
}
