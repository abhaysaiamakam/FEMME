
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IdempotencyService, IdempotentCreate, OfflineChangeable, idempotentRequest } from '../idempotency/idempotency.service.js';

import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';

import { CreateMeasurementDto } from './dto/create-measurement.dto.js';
import { UpdateMeasurementDto } from './dto/update-measurement.dto.js';
import { ListMeasurementsDto } from './dto/list-measurements.dto.js';
import {
  CreateBloodPressureDto,
  UpdateBloodPressureDto,
} from './dto/blood-pressure.dto.js';
import { MeasurementsService } from './measurements.service.js';
import { SafetyChecked } from '../safety/safety.interceptor.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/measurements')
@UseGuards(JwtAuthGuard)
export class MeasurementsController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly measurementsService: MeasurementsService,
  ) {}

  @Get()
  listMyMeasurements(
    @Req() req: AuthenticatedRequest,
    @Query() filters: ListMeasurementsDto,
  ) {
    return this.measurementsService.listMyMeasurements(
      req.user.userId,
      filters,
    );
  }

  @Get('shared/:ownerId')
  listSharedMeasurements(
    @Req() req: AuthenticatedRequest,
    @Param('ownerId') ownerId: string,
    @Query() filters: ListMeasurementsDto,
  ) {
    return this.measurementsService.listSharedMeasurements(
      req.user.userId,
      ownerId,
      filters,
    );
  }

  // Blood pressure is one reading with two components (ADR-044).
  @Post('blood-pressure')
  @SafetyChecked('BLOOD_PRESSURE')
  @IdempotentCreate()
  createBloodPressure(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateBloodPressureDto,
  ) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/measurements/blood-pressure', 'BloodPressurePair', {}, dto),
      (claim) => this.measurementsService.createBloodPressure(req.user.userId, dto, claim),
      (id) => this.measurementsService.getBloodPressure(req.user.userId, id),
    );
  }

  @Get('blood-pressure/:pairingId')
  getBloodPressure(
    @Req() req: AuthenticatedRequest,
    @Param('pairingId') pairingId: string,
  ) {
    return this.measurementsService.getBloodPressure(
      req.user.userId,
      pairingId,
    );
  }

  @Patch('blood-pressure/:pairingId')
  @SafetyChecked('BLOOD_PRESSURE')
  @OfflineChangeable('PATCH')
  updateBloodPressure(
    @Req() req: AuthenticatedRequest,
    @Param('pairingId') pairingId: string,
    @Body() dto: UpdateBloodPressureDto,
  ) {
    return this.idempotency.change(
      req,
      'BloodPressurePair',
      pairingId,
      () => this.measurementsService.updateBloodPressure(req.user.userId, pairingId, dto),
      () => this.measurementsService.getBloodPressure(req.user.userId, pairingId),
    );
  }

  @Delete('blood-pressure/:pairingId')
  @OfflineChangeable('DELETE')
  deleteBloodPressure(
    @Req() req: AuthenticatedRequest,
    @Param('pairingId') pairingId: string,
  ) {
    return this.idempotency.change(
      req,
      'BloodPressurePair',
      pairingId,
      () => this.measurementsService.deleteBloodPressure(req.user.userId, pairingId),
      () => ({ pairingId, deleted: true }),
    );
  }

  @Get(':id')
  getMeasurement(
    @Req() req: AuthenticatedRequest,
    @Param('id') measurementId: string,
  ) {
    return this.measurementsService.getMeasurement(
      req.user.userId,
      measurementId,
    );
  }

  @Post()
  @SafetyChecked('MEASUREMENT')
  @IdempotentCreate()
  createMeasurement(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateMeasurementDto,
  ) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/measurements', 'Measurement', {}, dto),
      (claim) => this.measurementsService.createMeasurement(req.user.userId, dto, claim),
      (id) => this.measurementsService.getMeasurement(req.user.userId, id),
    );
  }

  @Patch(':id')
  @SafetyChecked('MEASUREMENT')
  @OfflineChangeable('PATCH')
  updateMeasurement(
    @Req() req: AuthenticatedRequest,
    @Param('id') measurementId: string,
    @Body() dto: UpdateMeasurementDto,
  ) {
    return this.idempotency.change(
      req,
      'Measurement',
      measurementId,
      () => this.measurementsService.updateMeasurement(req.user.userId, measurementId, dto),
      () => this.measurementsService.getMeasurement(req.user.userId, measurementId),
    );
  }

  @Delete(':id')
  @OfflineChangeable('DELETE')
  deleteMeasurement(
    @Req() req: AuthenticatedRequest,
    @Param('id') measurementId: string,
  ) {
    return this.idempotency.change(
      req,
      'Measurement',
      measurementId,
      () => this.measurementsService.deleteMeasurement(req.user.userId, measurementId),
      () => ({ id: measurementId, deleted: true }),
    );
  }
}

