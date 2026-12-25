import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { PainSummaryService } from './pain-summary.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** The endometriosis and adenomyosis summaries. The signed-in user's own records only. */
@Controller('health/modules')
@UseGuards(JwtAuthGuard)
export class PainSummaryController {
  constructor(private readonly summaries: PainSummaryService) {}

  @Get('endometriosis/summary')
  endometriosis(@Req() req: AuthenticatedRequest) {
    return this.summaries.summary(req.user.userId, 'endometriosis');
  }

  @Get('adenomyosis/summary')
  adenomyosis(@Req() req: AuthenticatedRequest) {
    return this.summaries.summary(req.user.userId, 'adenomyosis');
  }
}
