import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { WrapService } from './wrap.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her year with FEMME. Owner only; no route names another account. */
@Controller('health/wrap')
@UseGuards(JwtAuthGuard)
export class WrapController {
  constructor(private readonly wrap: WrapService) {}

  @Get()
  get(@Req() req: AuthenticatedRequest, @Query('year') year?: string) {
    return this.wrap.get(req.user.userId, year === undefined ? undefined : Number(year));
  }
}
