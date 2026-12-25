import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { TodayService } from './today.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her Today view. Owner only; no route names another account. */
@Controller('health/today')
@UseGuards(JwtAuthGuard)
export class TodayController {
  constructor(private readonly today: TodayService) {}

  @Get()
  get(@Req() req: AuthenticatedRequest) {
    return this.today.get(req.user.userId);
  }
}
