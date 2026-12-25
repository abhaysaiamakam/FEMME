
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
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';

import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';

import { CreateMedicationDto } from './dto/create-medication.dto.js';
import { UpdateMedicationDto } from './dto/update-medication.dto.js';
import { MedicationsService } from './medications.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/medications')
@UseGuards(JwtAuthGuard)
export class MedicationsController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly medicationsService: MedicationsService,
  ) {}

  @Get()
  listMyMedications(@Req() req: AuthenticatedRequest) {
    return this.medicationsService.listMyMedications(
      req.user.userId,
    );
  }

  @Get(':id')
  getMedication(
    @Req() req: AuthenticatedRequest,
    @Param('id') medicationId: string,
  ) {
    return this.medicationsService.getMedication(
      req.user.userId,
      medicationId,
    );
  }

  @Post()
  @IdempotentCreate()
  createMedication(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateMedicationDto,
  ) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/medications', 'Medication', {}, dto),
      (claim) => this.medicationsService.createMedication(req.user.userId, dto, claim),
      (id) => this.medicationsService.getMedication(req.user.userId, id),
    );
  }

  @Patch(':id')
  updateMedication(
    @Req() req: AuthenticatedRequest,
    @Param('id') medicationId: string,
    @Body() dto: UpdateMedicationDto,
  ) {
    return this.medicationsService.updateMedication(
      req.user.userId,
      medicationId,
      dto,
    );
  }

  @Delete(':id')
  deleteMedication(
    @Req() req: AuthenticatedRequest,
    @Param('id') medicationId: string,
  ) {
    return this.medicationsService.deleteMedication(
      req.user.userId,
      medicationId,
    );
  }
}
