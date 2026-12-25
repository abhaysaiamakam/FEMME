import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import { SafetyChecked } from '../safety/safety.interceptor.js';
import { LinkMedicineDto, ListEpisodesDto, LogEpisodeDto, MarkEpisodeDto, UpdateEpisodeDto, UpdateMedicineDto } from './dto/migraine.dto.js';
import { MigraineEpisodesService } from './migraine-episodes.service.js';
import { MigraineMedicinesService } from './migraine-medicines.service.js';
import { MigraineSummaryService } from './migraine-summary.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her migraine episodes and the doses she linked to them (M10.3). The signed-in user's own records only. */
@Controller('health/modules/migraine')
@UseGuards(JwtAuthGuard)
export class MigraineController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly episodes: MigraineEpisodesService,
    private readonly medicines: MigraineMedicinesService,
    private readonly summaries: MigraineSummaryService,
  ) {}

  /** Counts per month of the episodes she marked. */
  @Get('summary')
  summary(@Req() req: AuthenticatedRequest) {
    return this.summaries.summary(req.user.userId);
  }

  @Get('episodes')
  list(@Req() req: AuthenticatedRequest, @Query() query: ListEpisodesDto) {
    return this.episodes.list(req.user.userId, query);
  }

  @Get('episodes/:id')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.episodes.get(req.user.userId, id);
  }

  /** A headache and its episode in one step. The answer is checked by the safety rules, as every headache is. */
  @Post('episodes')
  @SafetyChecked('SYMPTOM')
  @IdempotentCreate()
  log(@Req() req: AuthenticatedRequest, @Body() dto: LogEpisodeDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/modules/migraine/episodes', 'MigraineEpisode', {}, dto),
      (claim) => this.episodes.log(req.user.userId, dto, claim),
      (id) => this.episodes.logged(req.user.userId, id),
    );
  }

  @Post('headaches/:symptomEntryId/episode')
  @IdempotentCreate()
  mark(@Req() req: AuthenticatedRequest, @Param('symptomEntryId') symptomEntryId: string, @Body() dto: MarkEpisodeDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/modules/migraine/headaches/:symptomEntryId/episode', 'MigraineEpisode', { symptomEntryId }, dto),
      (claim) => this.episodes.mark(req.user.userId, symptomEntryId, dto, claim),
      (id) => this.episodes.get(req.user.userId, id),
    );
  }

  @Patch('episodes/:id')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateEpisodeDto) {
    return this.episodes.update(req.user.userId, id, dto);
  }

  @Delete('episodes/:id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.episodes.remove(req.user.userId, id);
  }

  @Post('episodes/:id/medicines')
  @IdempotentCreate()
  link(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: LinkMedicineDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/modules/migraine/episodes/:id/medicines', 'MigraineEpisodeMedicine', { id }, dto),
      (claim) => this.medicines.link(req.user.userId, id, dto, claim),
      (linkId) => this.medicines.get(req.user.userId, linkId),
    );
  }

  @Patch('medicines/:id')
  updateMedicine(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateMedicineDto) {
    return this.medicines.update(req.user.userId, id, dto);
  }

  @Delete('medicines/:id')
  @HttpCode(HttpStatus.OK)
  unlink(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.medicines.remove(req.user.userId, id);
  }
}
