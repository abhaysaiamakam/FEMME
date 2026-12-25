import { Controller, Get, Header, Param, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { PregnancyDatingService } from './pregnancy-dating.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her week, trimester and due date, worked out on request from the basis she gave (M12.2). Owner only. */
@Controller('health/pregnancy/:pregnancyId/summary')
@UseGuards(JwtAuthGuard)
export class PregnancySummaryController {
  constructor(private readonly dating: PregnancyDatingService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  summary(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string) {
    return this.dating.summary(req.user.userId, pregnancyId);
  }
}
