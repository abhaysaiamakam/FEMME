import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import { ConfirmStageDto, CorrectStageEntryDto, GetLifeStageDto } from './life-stage.dto.js';
import { LifeStageService } from './life-stage.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her life stage (M12.1). Owner only; no route names another account. */
@Controller('life-stage')
@UseGuards(JwtAuthGuard)
export class LifeStageController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly stages: LifeStageService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  get(@Req() req: AuthenticatedRequest, @Query() query: GetLifeStageDto) {
    return this.stages.get(req.user.userId, query.hide);
  }

  @Get('catalogue')
  @Header('Cache-Control', 'private, no-store')
  catalogue() {
    return this.stages.catalogue();
  }

  @Post('transitions')
  @IdempotentCreate()
  confirm(@Req() req: AuthenticatedRequest, @Body() dto: ConfirmStageDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /life-stage/transitions', 'LifeStageEntry', {}, dto),
      (claim) => this.stages.confirm(req.user.userId, dto, claim),
      async (id) => (await this.stages.get(req.user.userId)).history.find((entry) => entry.id === id)!,
    );
  }

  @Patch('entries/:id')
  correct(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: CorrectStageEntryDto) {
    return this.stages.correct(req.user.userId, id, dto);
  }

  @Delete('entries/:id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.stages.remove(req.user.userId, id);
  }

  @Get('entries/:id/revisions')
  @Header('Cache-Control', 'private, no-store')
  revisions(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.stages.revisionsOf(req.user.userId, id);
  }
}
