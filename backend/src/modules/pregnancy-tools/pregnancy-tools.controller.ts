import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import type { PlanItemKind } from '../../generated/prisma/client.js';
import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import { ContractionsService } from './contractions.service.js';
import { MovementSessionsService } from './movement-sessions.service.js';
import { PlanItemsService } from './plan-items.service.js';
import { PregnancyOverviewService } from './pregnancy-overview.service.js';
import { CreateContractionDto, CreateMovementSessionDto, CreatePlanItemDto, UpdatePlanItemDto } from './pregnancy-tools.dto.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** The tools of one pregnancy (H3): movement sessions, contractions, checklist and birth plan, calendar and overview. Owner only. */
@Controller('health/pregnancy/:pregnancyId')
@UseGuards(JwtAuthGuard)
export class PregnancyToolsController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly sessions: MovementSessionsService,
    private readonly contractions: ContractionsService,
    private readonly plan: PlanItemsService,
    private readonly overview: PregnancyOverviewService,
  ) {}

  @Get('movement-sessions')
  @Header('Cache-Control', 'private, no-store')
  listSessions(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string) {
    return this.sessions.list(req.user.userId, pregnancyId);
  }

  @Post('movement-sessions')
  @IdempotentCreate()
  createSession(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Body() dto: CreateMovementSessionDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/pregnancy/:pregnancyId/movement-sessions', 'MovementSession', { pregnancyId }, dto),
      (claim) => this.sessions.create(req.user.userId, pregnancyId, dto, claim),
      (id) => this.sessions.get(req.user.userId, pregnancyId, id),
    );
  }

  @Delete('movement-sessions/:id')
  removeSession(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string) {
    return this.sessions.remove(req.user.userId, pregnancyId, id);
  }

  @Get('contractions')
  @Header('Cache-Control', 'private, no-store')
  listContractions(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string) {
    return this.contractions.list(req.user.userId, pregnancyId);
  }

  @Post('contractions')
  @IdempotentCreate()
  createContraction(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Body() dto: CreateContractionDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/pregnancy/:pregnancyId/contractions', 'Contraction', { pregnancyId }, dto),
      (claim) => this.contractions.create(req.user.userId, pregnancyId, dto, claim),
      (id) => this.contractions.get(req.user.userId, pregnancyId, id),
    );
  }

  @Delete('contractions/:id')
  removeContraction(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string) {
    return this.contractions.remove(req.user.userId, pregnancyId, id);
  }

  @Get('plan-items')
  @Header('Cache-Control', 'private, no-store')
  listPlan(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Query('kind') kind?: PlanItemKind) {
    return this.plan.list(req.user.userId, pregnancyId, kind);
  }

  @Post('plan-items')
  @IdempotentCreate()
  createPlan(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Body() dto: CreatePlanItemDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/pregnancy/:pregnancyId/plan-items', 'PlanItem', { pregnancyId }, dto),
      (claim) => this.plan.create(req.user.userId, pregnancyId, dto, claim),
      (id) => this.plan.get(req.user.userId, pregnancyId, id),
    );
  }

  @Post('plan-items/default-checklist')
  defaults(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string) {
    return this.plan.addDefaults(req.user.userId, pregnancyId);
  }

  @Patch('plan-items/:id')
  updatePlan(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string, @Body() dto: UpdatePlanItemDto) {
    return this.plan.update(req.user.userId, pregnancyId, id, dto);
  }

  @Delete('plan-items/:id')
  removePlan(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string) {
    return this.plan.remove(req.user.userId, pregnancyId, id);
  }

  @Get('calendar')
  @Header('Cache-Control', 'private, no-store')
  calendar(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.overview.calendar(req.user.userId, pregnancyId, { from, to });
  }

  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  summary(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string) {
    return this.overview.overview(req.user.userId, pregnancyId, new Date().toISOString().slice(0, 10));
  }
}
