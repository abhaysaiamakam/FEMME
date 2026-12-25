import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';

import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { RecordRevisionsService } from './record-revisions.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/records')
@UseGuards(JwtAuthGuard)
export class RecordRevisionsController {
  constructor(private readonly revisions: RecordRevisionsService) {}

  /** `type` is a registry route key, e.g. `measurements` or `laboratory-results`. */
  @Get(':type/:id/revisions')
  listRevisions(
    @Req() req: AuthenticatedRequest,
    @Param('type') type: string,
    @Param('id') recordId: string,
  ) {
    return this.revisions.listRevisions(req.user.userId, type, recordId);
  }
}
