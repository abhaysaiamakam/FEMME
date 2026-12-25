
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IdempotencyService, IdempotentCreate, OfflineChangeable, idempotentRequest } from '../idempotency/idempotency.service.js';

import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { CreateSymptomEntryDto } from './dto/create-symptom-entry.dto.js';
import { UpdateSymptomEntryDto } from './dto/update-symptom-entry.dto.js';
import { SymptomEntriesService } from './symptom-entries.service.js';
import { SafetyChecked } from '../safety/safety.interceptor.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/symptoms')
@UseGuards(JwtAuthGuard)
export class SymptomEntriesController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly symptomEntriesService: SymptomEntriesService,
  ) {}

  @Get()
  listMySymptoms(@Req() req: AuthenticatedRequest) {
    return this.symptomEntriesService.listMySymptoms(
      req.user.userId,
    );
  }

  @Get(':id')
  getSymptom(
    @Req() req: AuthenticatedRequest,
    @Param('id') symptomId: string,
  ) {
    return this.symptomEntriesService.getSymptom(
      req.user.userId,
      symptomId,
    );
  }

  @Post()
  @SafetyChecked('SYMPTOM')
  @IdempotentCreate()
  createSymptom(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateSymptomEntryDto,
  ) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/symptoms', 'SymptomEntry', {}, dto),
      (claim) => this.symptomEntriesService.createSymptom(req.user.userId, dto, claim),
      (id) => this.symptomEntriesService.getSymptom(req.user.userId, id),
    );
  }

  /** The one-request write behind a quick interaction (such as a pain slider): the same record, marked as a quick log. */
  @Post('quick')
  @SafetyChecked('SYMPTOM')
  @IdempotentCreate()
  createQuickSymptom(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateSymptomEntryDto,
  ) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/symptoms/quick', 'SymptomEntry', {}, dto),
      (claim) => this.symptomEntriesService.createSymptom(req.user.userId, dto, claim, 'QUICK_LOG'),
      (id) => this.symptomEntriesService.getSymptom(req.user.userId, id),
    );
  }

  @Patch(':id')
  @SafetyChecked('SYMPTOM')
  @OfflineChangeable('PATCH')
  updateSymptom(
    @Req() req: AuthenticatedRequest,
    @Param('id') symptomId: string,
    @Body() dto: UpdateSymptomEntryDto,
  ) {
    return this.idempotency.change(
      req,
      'SymptomEntry',
      symptomId,
      () => this.symptomEntriesService.updateSymptom(req.user.userId, symptomId, dto),
      () => this.symptomEntriesService.getSymptom(req.user.userId, symptomId),
    );
  }

  @Delete(':id')
  @OfflineChangeable('DELETE')
  deleteSymptom(
    @Req() req: AuthenticatedRequest,
    @Param('id') symptomId: string,
  ) {
    return this.idempotency.change(
      req,
      'SymptomEntry',
      symptomId,
      () => this.symptomEntriesService.deleteSymptom(req.user.userId, symptomId),
      () => ({ id: symptomId, deleted: true }),
    );
  }
}
