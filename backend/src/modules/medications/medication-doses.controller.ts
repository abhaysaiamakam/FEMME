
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

import { CreateMedicationDoseDto } from './dto/create-medication-dose.dto.js';
import { UpdateMedicationDoseDto } from './dto/update-medication-dose.dto.js';
import { MedicationDosesService } from './medication-doses.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/medications/:medicationId/doses')
@UseGuards(JwtAuthGuard)
export class MedicationDosesController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly medicationDosesService: MedicationDosesService,
  ) {}

  @Post()
  @IdempotentCreate()
  recordDose(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
    @Body() dto: CreateMedicationDoseDto,
  ) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/medications/:medicationId/doses', 'MedicationDoseLog', { medicationId }, dto),
      (claim) => this.medicationDosesService.recordDose(req.user.userId, medicationId, dto, claim),
      (id) => this.medicationDosesService.getDoseLog(req.user.userId, medicationId, id),
    );
  }

  @Get()
  listDoseLogs(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
  ) {
    return this.medicationDosesService.listDoseLogs(
      req.user.userId,
      medicationId,
    );
  }

  @Get(':doseLogId')
  getDoseLog(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
    @Param('doseLogId') doseLogId: string,
  ) {
    return this.medicationDosesService.getDoseLog(
      req.user.userId,
      medicationId,
      doseLogId,
    );
  }

  @Patch(':doseLogId')
  @OfflineChangeable('PATCH')
  correctDoseLog(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
    @Param('doseLogId') doseLogId: string,
    @Body() dto: UpdateMedicationDoseDto,
  ) {
    return this.idempotency.change(
      req,
      'MedicationDoseLog',
      doseLogId,
      () => this.medicationDosesService.correctDoseLog(req.user.userId, medicationId, doseLogId, dto),
      () => this.medicationDosesService.getDoseLog(req.user.userId, medicationId, doseLogId),
    );
  }

  @Delete(':doseLogId')
  @OfflineChangeable('DELETE')
  deleteDoseLog(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
    @Param('doseLogId') doseLogId: string,
  ) {
    return this.idempotency.change(
      req,
      'MedicationDoseLog',
      doseLogId,
      () => this.medicationDosesService.deleteDoseLog(req.user.userId, medicationId, doseLogId),
      () => ({ id: doseLogId, deleted: true }),
    );
  }
}
