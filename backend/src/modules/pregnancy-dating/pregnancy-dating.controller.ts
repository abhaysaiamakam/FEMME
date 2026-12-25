import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import { CreatePregnancyDatingDto, UpdatePregnancyDatingDto } from './pregnancy-dating.dto.js';
import { PregnancyDatingService } from './pregnancy-dating.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** The basis she gives for dating a pregnancy (M12.2). Owner only; no route names another account. */
@Controller('health/pregnancy/:pregnancyId/dating')
@UseGuards(JwtAuthGuard)
export class PregnancyDatingController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly dating: PregnancyDatingService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string) {
    return this.dating.list(req.user.userId, pregnancyId);
  }

  @Post()
  @IdempotentCreate()
  create(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Body() dto: CreatePregnancyDatingDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/pregnancy/:pregnancyId/dating', 'PregnancyDating', { pregnancyId }, dto),
      (claim) => this.dating.create(req.user.userId, pregnancyId, dto, claim),
      (id) => this.dating.get(req.user.userId, pregnancyId, id),
    );
  }

  @Patch(':id')
  update(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string, @Body() dto: UpdatePregnancyDatingDto) {
    return this.dating.update(req.user.userId, pregnancyId, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string) {
    return this.dating.remove(req.user.userId, pregnancyId, id);
  }
}
