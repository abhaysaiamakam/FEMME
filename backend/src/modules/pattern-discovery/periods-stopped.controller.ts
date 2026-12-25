import { Body, Controller, Delete, Get, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { PeriodsStoppedDto } from './periods-stopped.dto.js';
import { PeriodsStoppedService } from './periods-stopped.service.js';

type AuthenticatedRequest = Request & { user: { userId: string } };

/** Her statement that her periods have stopped (M11.6 amendment 1). Hers alone. */
@Controller('health/periods-stopped')
@UseGuards(JwtAuthGuard)
export class PeriodsStoppedController {
  constructor(private readonly statements: PeriodsStoppedService) {}

  @Get()
  get(@Req() req: AuthenticatedRequest) {
    return this.statements.get(req.user.userId);
  }

  @Put()
  state(@Req() req: AuthenticatedRequest, @Body() dto: PeriodsStoppedDto) {
    return this.statements.state(req.user.userId, dto.lastPeriodOn);
  }

  @Delete()
  withdraw(@Req() req: AuthenticatedRequest) {
    return this.statements.withdraw(req.user.userId);
  }
}
