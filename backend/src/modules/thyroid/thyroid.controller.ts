import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { ThyroidSummaryService } from './thyroid-summary.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her thyroid module's summary (M10.5). The signed-in user's own records only. */
@Controller('health/modules/thyroid')
@UseGuards(JwtAuthGuard)
export class ThyroidController {
  constructor(private readonly summaries: ThyroidSummaryService) {}

  @Get('summary')
  summary(@Req() req: AuthenticatedRequest) {
    return this.summaries.summary(req.user.userId);
  }
}
