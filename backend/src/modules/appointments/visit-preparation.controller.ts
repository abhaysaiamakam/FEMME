import { Controller, Get, Header, Param, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { VisitPreparationService } from './visit-preparation.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her records since her last visit, gathered for the visit ahead (H4 stage A, M9.6). Owner only. */
@Controller('health/appointments/:appointmentId/preparation')
@UseGuards(JwtAuthGuard)
export class VisitPreparationController {
  constructor(private readonly preparation: VisitPreparationService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  brief(@Req() req: AuthenticatedRequest, @Param('appointmentId') appointmentId: string) {
    return this.preparation.brief(req.user.userId, appointmentId);
  }
}
