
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
import { CreateCycleRecordDto } from './dto/create-cycle-record.dto.js';
import { UpdateCycleRecordDto } from './dto/update-cycle-record.dto.js';
import { CycleRecordsService } from './cycle-records.service.js';
import { SafetyChecked } from '../safety/safety.interceptor.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/cycles')
@UseGuards(JwtAuthGuard)
export class CycleRecordsController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly cycleRecordsService: CycleRecordsService,
  ) {}

  @Get()
  listMyCycleRecords(@Req() req: AuthenticatedRequest) {
    return this.cycleRecordsService.listMyCycleRecords(
      req.user.userId,
    );
  }

  @Get(':id')
  getCycleRecord(
    @Req() req: AuthenticatedRequest,
    @Param('id') cycleRecordId: string,
  ) {
    return this.cycleRecordsService.getCycleRecord(
      req.user.userId,
      cycleRecordId,
    );
  }

  @Post()
  @SafetyChecked('CYCLE')
  @IdempotentCreate()
  createCycleRecord(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateCycleRecordDto,
  ) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/cycles', 'CycleRecord', {}, dto),
      (claim) => this.cycleRecordsService.createCycleRecord(req.user.userId, dto, claim),
      (id) => this.cycleRecordsService.getCycleRecord(req.user.userId, id),
    );
  }

  @Patch(':id')
  @SafetyChecked('CYCLE')
  @OfflineChangeable('PATCH')
  updateCycleRecord(
    @Req() req: AuthenticatedRequest,
    @Param('id') cycleRecordId: string,
    @Body() dto: UpdateCycleRecordDto,
  ) {
    return this.idempotency.change(
      req,
      'CycleRecord',
      cycleRecordId,
      () => this.cycleRecordsService.updateCycleRecord(req.user.userId, cycleRecordId, dto),
      () => this.cycleRecordsService.getCycleRecord(req.user.userId, cycleRecordId),
    );
  }

  @Delete(':id')
  @OfflineChangeable('DELETE')
  deleteCycleRecord(
    @Req() req: AuthenticatedRequest,
    @Param('id') cycleRecordId: string,
  ) {
    return this.idempotency.change(
      req,
      'CycleRecord',
      cycleRecordId,
      () => this.cycleRecordsService.deleteCycleRecord(req.user.userId, cycleRecordId),
      () => ({ id: cycleRecordId, deleted: true }),
    );
  }
}
