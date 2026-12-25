import { Controller, Get, Header, Param, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { PregnancyJournalService } from './pregnancy-journal.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her journal entries for the days of a pregnancy, by date only (M12.2). Owner only. */
@Controller('health/pregnancy/:pregnancyId/journal')
@UseGuards(JwtAuthGuard)
export class PregnancyJournalController {
  constructor(private readonly journal: PregnancyJournalService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  view(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string) {
    return this.journal.view(req.user.userId, pregnancyId);
  }
}
