import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import { CreatePregnancyBodyChangeDto, UpdatePregnancyBodyChangeDto } from './pregnancy-body-changes.dto.js';
import { PregnancyBodyChangesService } from './pregnancy-body-changes.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** How her body is changing, in a pregnancy (M12.2). Owner only; no route names another account. */
@Controller('health/pregnancy/:pregnancyId/body-changes')
@UseGuards(JwtAuthGuard)
export class PregnancyBodyChangesController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly changes: PregnancyBodyChangesService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string) {
    return this.changes.list(req.user.userId, pregnancyId);
  }

  @Post()
  @IdempotentCreate()
  create(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Body() dto: CreatePregnancyBodyChangeDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/pregnancy/:pregnancyId/body-changes', 'PregnancyBodyChange', { pregnancyId }, dto),
      (claim) => this.changes.create(req.user.userId, pregnancyId, dto, claim),
      (id) => this.changes.get(req.user.userId, pregnancyId, id),
    );
  }

  @Patch(':id')
  update(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string, @Body() dto: UpdatePregnancyBodyChangeDto) {
    return this.changes.update(req.user.userId, pregnancyId, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string) {
    return this.changes.remove(req.user.userId, pregnancyId, id);
  }
}
