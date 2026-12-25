import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, OfflineChangeable, idempotentRequest } from '../idempotency/idempotency.service.js';
import { BleedingDaysService } from './bleeding-days.service.js';
import { CreateBleedingDayDto, ListBleedingDaysDto, UpdateBleedingDayDto } from './dto/bleeding-day.dto.js';
import { SafetyChecked } from '../safety/safety.interceptor.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

@Controller('health/bleeding-days')
@UseGuards(JwtAuthGuard)
export class BleedingDaysController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly entries: BleedingDaysService,
  ) {}

  @Get()
  listMine(@Req() req: AuthenticatedRequest, @Query() query: ListBleedingDaysDto) {
    return this.entries.list(req.user.userId, req.user.userId, query);
  }

  @Get('shared/:ownerId')
  listShared(@Req() req: AuthenticatedRequest, @Param('ownerId') ownerId: string, @Query() query: ListBleedingDaysDto) {
    return this.entries.list(req.user.userId, ownerId, query);
  }

  @Get(':id')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.entries.get(req.user.userId, id);
  }

  @Post()
  @SafetyChecked('BLEEDING')
  @IdempotentCreate()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateBleedingDayDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/bleeding-days', 'BleedingDay', {}, dto),
      (claim) => this.entries.create(req.user.userId, dto, claim),
      (id) => this.entries.get(req.user.userId, id),
    );
  }

  @Patch(':id')
  @SafetyChecked('BLEEDING')
  @OfflineChangeable('PATCH')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateBleedingDayDto) {
    return this.idempotency.change(
      req,
      'BleedingDay',
      id,
      () => this.entries.update(req.user.userId, id, dto),
      () => this.entries.get(req.user.userId, id),
    );
  }

  @Delete(':id')
  @OfflineChangeable('DELETE')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.idempotency.change(
      req,
      'BleedingDay',
      id,
      () => this.entries.delete(req.user.userId, id),
      () => ({ id, deleted: true }),
    );
  }
}
