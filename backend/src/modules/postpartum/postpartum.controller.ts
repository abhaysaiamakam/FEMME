import { Controller, Get, Header, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { PostpartumOverviewService } from './postpartum-overview.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her recovery after a birth, from records she already keeps (H3 stage C). Owner only. */
@Controller('health/postpartum')
@UseGuards(JwtAuthGuard)
export class PostpartumController {
  constructor(private readonly overview: PostpartumOverviewService) {}

  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  summary(@Req() req: AuthenticatedRequest) {
    return this.overview.overview(req.user.userId, new Date().toISOString().slice(0, 10));
  }
}
