import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, OfflineChangeable, idempotentRequest } from '../idempotency/idempotency.service.js';
import { ListLogEntriesDto } from './dto/list-log-entries.dto.js';
import { CreateJournalEntryDto, UpdateJournalEntryDto } from './dto/journal-entry.dto.js';
import { JournalService } from './journal.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

@Controller('health/journal')
@UseGuards(JwtAuthGuard)
export class JournalController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly entries: JournalService,
  ) {}

  @Get()
  listMine(@Req() req: AuthenticatedRequest, @Query() query: ListLogEntriesDto) {
    return this.entries.list(req.user.userId, req.user.userId, query);
  }

  @Get(':id')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.entries.get(req.user.userId, id);
  }

  @Post()
  @IdempotentCreate()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateJournalEntryDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/journal', 'JournalEntry', {}, dto),
      (claim) => this.entries.create(req.user.userId, dto, 'FORM', claim),
      (id) => this.entries.get(req.user.userId, id),
    );
  }

  @Patch(':id')
  @OfflineChangeable('PATCH')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateJournalEntryDto) {
    return this.idempotency.change(
      req,
      'JournalEntry',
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
      'JournalEntry',
      id,
      () => this.entries.delete(req.user.userId, id),
      () => ({ id, deleted: true }),
    );
  }
}
