import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import { CreatePmddDayDto, ListPmddDaysDto, UpdatePmddDayDto } from './dto/pmdd-day.dto.js';
import { PmddDaysService } from './pmdd-days.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

@Controller('health/modules/pmdd')
@UseGuards(JwtAuthGuard)
export class PmddSummaryController {
  constructor(private readonly days: PmddDaysService) {}

  @Get('summary')
  @Header('Cache-Control', 'private, no-store')
  summary(@Req() req: AuthenticatedRequest) {
    return this.days.summary(req.user.userId);
  }
}

/** Her private daily PMDD entries (M10.8). No route names another account. */
@Controller('health/modules/pmdd/days')
@UseGuards(JwtAuthGuard)
export class PmddDaysController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly days: PmddDaysService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Query() query: ListPmddDaysDto) {
    return this.days.list(req.user.userId, query);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.days.get(req.user.userId, id);
  }

  @Post()
  @IdempotentCreate()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreatePmddDayDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/modules/pmdd/days', 'PmddDay', {}, dto),
      (claim) => this.days.create(req.user.userId, dto, claim),
      (id) => this.days.get(req.user.userId, id),
    );
  }

  @Patch(':id')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdatePmddDayDto) {
    return this.days.update(req.user.userId, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.days.delete(req.user.userId, id);
  }
}
