import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, OfflineChangeable, idempotentRequest } from '../idempotency/idempotency.service.js';
import { ListLogEntriesDto } from './dto/list-log-entries.dto.js';
import { CreateActivityEntryDto, UpdateActivityEntryDto } from './dto/activity-entry.dto.js';
import type { LogChannel } from './log-entries.js';
import { ActivityEntriesService } from './activity-entries.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

@Controller('health/activities')
@UseGuards(JwtAuthGuard)
export class ActivityEntriesController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly entries: ActivityEntriesService,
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
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateActivityEntryDto) {
    return this.createBy(req, dto, 'FORM', 'POST /health/activities');
  }

  /** The one-request write behind a quick interaction: the same record, marked as a quick log. */
  @Post('quick')
  @IdempotentCreate()
  createQuick(@Req() req: AuthenticatedRequest, @Body() dto: CreateActivityEntryDto) {
    return this.createBy(req, dto, 'QUICK_LOG', 'POST /health/activities/quick');
  }

  @Patch(':id')
  @OfflineChangeable('PATCH')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateActivityEntryDto) {
    return this.idempotency.change(
      req,
      'ActivityEntry',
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
      'ActivityEntry',
      id,
      () => this.entries.delete(req.user.userId, id),
      () => ({ id, deleted: true }),
    );
  }

  private createBy(req: AuthenticatedRequest, dto: CreateActivityEntryDto, channel: LogChannel, route: string) {
    return this.idempotency.run(
      idempotentRequest(req, route, 'ActivityEntry', {}, dto),
      (claim) => this.entries.create(req.user.userId, dto, channel, claim),
      (id) => this.entries.get(req.user.userId, id),
    );
  }
}
