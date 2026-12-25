import { Controller, Delete, Get, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { NoHormonalMedicinesService } from './no-hormonal-medicines.service.js';

type AuthenticatedRequest = Request & { user: { userId: string } };

/** Her statement that she does not use hormonal medicines (M11.6 amendment 3). Hers alone. */
@Controller('health/no-hormonal-medicines')
@UseGuards(JwtAuthGuard)
export class NoHormonalMedicinesController {
  constructor(private readonly statements: NoHormonalMedicinesService) {}

  @Get()
  get(@Req() req: AuthenticatedRequest) {
    return this.statements.get(req.user.userId);
  }

  @Put()
  state(@Req() req: AuthenticatedRequest) {
    return this.statements.state(req.user.userId);
  }

  @Delete()
  withdraw(@Req() req: AuthenticatedRequest) {
    return this.statements.withdraw(req.user.userId);
  }
}
