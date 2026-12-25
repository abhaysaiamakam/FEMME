import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { CreateDuplicateDecisionDto } from './dto/create-duplicate-decision.dto.js';
import { ListDuplicateDecisionsDto } from './dto/list-duplicate-decisions.dto.js';
import { ListDuplicatesDto } from './dto/list-duplicates.dto.js';
import { DuplicatesService } from './duplicates.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

@Controller('health/duplicates')
@UseGuards(JwtAuthGuard)
export class DuplicatesController {
  constructor(private readonly duplicates: DuplicatesService) {}

  /** Her own only: there is no shared form of this list. */
  @Get()
  list(@Req() req: AuthenticatedRequest, @Query() query: ListDuplicatesDto) {
    return this.duplicates.list(req.user.userId, req.user.userId, query);
  }

  @Get('decisions')
  decisions(@Req() req: AuthenticatedRequest, @Query() query: ListDuplicateDecisionsDto) {
    return this.duplicates.listDecisions(req.user.userId, req.user.userId, query);
  }

  /** Safe to repeat: the same pair, unchanged, returns the same standing decision. */
  @Post('decisions')
  decide(@Req() req: AuthenticatedRequest, @Body() dto: CreateDuplicateDecisionDto) {
    return this.duplicates.decide(req.user.userId, req.user.userId, dto);
  }

  @Post('decisions/:id/undo')
  @HttpCode(HttpStatus.OK)
  undo(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.duplicates.undo(req.user.userId, req.user.userId, id);
  }
}
