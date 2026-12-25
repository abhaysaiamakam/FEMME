import { Body, Controller, Delete, Get, Header, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import type { FeedingKind } from '../../generated/prisma/client.js';
import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import { FeedingService } from './feeding.service.js';
import { CreateFeedingEntryDto } from './postpartum.dto.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her feeding log (H3 stage C). Owner only; no route names another account. An entry is deleted and added again to correct it. */
@Controller('health/feeding')
@UseGuards(JwtAuthGuard)
export class FeedingController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly feeding: FeedingService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Query('kind') kind?: FeedingKind, @Query('from') from?: string, @Query('to') to?: string) {
    return this.feeding.list(req.user.userId, { kind, from, to });
  }

  @Get('daily')
  @Header('Cache-Control', 'private, no-store')
  daily(@Req() req: AuthenticatedRequest, @Query('from') from?: string, @Query('to') to?: string) {
    return this.feeding.daily(req.user.userId, { from, to });
  }

  @Post()
  @IdempotentCreate()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateFeedingEntryDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/feeding', 'FeedingEntry', {}, dto),
      (claim) => this.feeding.create(req.user.userId, dto, claim),
      (id) => this.feeding.get(req.user.userId, id),
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.feeding.get(req.user.userId, id);
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.feeding.remove(req.user.userId, id);
  }
}
