import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import { CreatePregnancyMilestoneDto, UpdatePregnancyMilestoneDto } from './pregnancy-milestones.dto.js';
import { PregnancyMilestonesService } from './pregnancy-milestones.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** The milestones she notes in a pregnancy (M12.2). Owner only; no route names another account. */
@Controller('health/pregnancy/:pregnancyId/milestones')
@UseGuards(JwtAuthGuard)
export class PregnancyMilestonesController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly milestones: PregnancyMilestonesService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string) {
    return this.milestones.list(req.user.userId, pregnancyId);
  }

  @Post()
  @IdempotentCreate()
  create(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Body() dto: CreatePregnancyMilestoneDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/pregnancy/:pregnancyId/milestones', 'PregnancyMilestone', { pregnancyId }, dto),
      (claim) => this.milestones.create(req.user.userId, pregnancyId, dto, claim),
      (id) => this.milestones.get(req.user.userId, pregnancyId, id),
    );
  }

  @Patch(':id')
  update(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string, @Body() dto: UpdatePregnancyMilestoneDto) {
    return this.milestones.update(req.user.userId, pregnancyId, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string) {
    return this.milestones.remove(req.user.userId, pregnancyId, id);
  }
}
