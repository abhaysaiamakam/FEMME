import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { MenopauseSummaryService } from './menopause-summary.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her perimenopause and menopause summary (M10.9). The signed-in user's own records only. */
@Controller('health/modules/menopause')
@UseGuards(JwtAuthGuard)
export class MenopauseController {
  constructor(private readonly summaries: MenopauseSummaryService) {}

  @Get('summary')
  summary(@Req() req: AuthenticatedRequest) {
    return this.summaries.summary(req.user.userId);
  }
}
