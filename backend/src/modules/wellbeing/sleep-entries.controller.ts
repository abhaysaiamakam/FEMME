import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, OfflineChangeable, idempotentRequest } from '../idempotency/idempotency.service.js';
import { ListLogEntriesDto } from './dto/list-log-entries.dto.js';
import { CreateSleepEntryDto, UpdateSleepEntryDto } from './dto/sleep-entry.dto.js';
import type { LogChannel } from './log-entries.js';
import { SleepEntriesService } from './sleep-entries.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

@Controller('health/sleep')
@UseGuards(JwtAuthGuard)
export class SleepEntriesController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly entries: SleepEntriesService,
  ) {}

  @Get()
  listMine(@Req() req: AuthenticatedRequest, @Query() query: ListLogEntriesDto) {
    return this.entries.list(req.user.userId, req.user.userId, query);
  }

  @Get('shared/:ownerId')
  listShared(@Req() req: AuthenticatedRequest, @Param('ownerId') ownerId: string, @Query() query: ListLogEntriesDto) {
    return this.entries.list(req.user.userId, ownerId, query);
  }

  @Get(':id')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.entries.get(req.user.userId, id);
  }

  @Post()
  @IdempotentCreate()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateSleepEntryDto) {
    return this.createBy(req, dto, 'FORM', 'POST /health/sleep');
  }

  /** The one-request write behind a quick interaction: the same record, marked as a quick log. */
  @Post('quick')
  @IdempotentCreate()
  createQuick(@Req() req: AuthenticatedRequest, @Body() dto: CreateSleepEntryDto) {
    return this.createBy(req, dto, 'QUICK_LOG', 'POST /health/sleep/quick');
  }

  @Patch(':id')
  @OfflineChangeable('PATCH')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateSleepEntryDto) {
    return this.idempotency.change(
      req,
      'SleepEntry',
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
      'SleepEntry',
      id,
      () => this.entries.delete(req.user.userId, id),
      () => ({ id, deleted: true }),
    );
  }

  private createBy(req: AuthenticatedRequest, dto: CreateSleepEntryDto, channel: LogChannel, route: string) {
    return this.idempotency.run(
      idempotentRequest(req, route, 'SleepEntry', {}, dto),
      (claim) => this.entries.create(req.user.userId, dto, channel, claim),
      (id) => this.entries.get(req.user.userId, id),
    );
  }
}
