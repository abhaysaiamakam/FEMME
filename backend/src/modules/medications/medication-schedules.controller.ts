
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

import { CreateMedicationScheduleDto } from './dto/create-medication-schedule.dto.js';
import { UpdateMedicationScheduleDto } from './dto/update-medication-schedule.dto.js';
import { MedicationSchedulesService } from './medication-schedules.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/medications/:medicationId/schedules')
@UseGuards(JwtAuthGuard)
export class MedicationSchedulesController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly medicationSchedulesService: MedicationSchedulesService,
  ) {}

  @Post()
  @IdempotentCreate()
  createSchedule(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
    @Body() dto: CreateMedicationScheduleDto,
  ) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/medications/:medicationId/schedules', 'MedicationSchedule', { medicationId }, dto),
      (claim) => this.medicationSchedulesService.createSchedule(req.user.userId, medicationId, dto, claim),
      (id) => this.medicationSchedulesService.getSchedule(req.user.userId, medicationId, id),
    );
  }

  @Get()
  listSchedules(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
  ) {
    return this.medicationSchedulesService.listSchedules(
      req.user.userId,
      medicationId,
    );
  }

  @Get(':scheduleId')
  getSchedule(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
    @Param('scheduleId') scheduleId: string,
  ) {
    return this.medicationSchedulesService.getSchedule(
      req.user.userId,
      medicationId,
      scheduleId,
    );
  }

  @Patch(':scheduleId')
  updateSchedule(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
    @Param('scheduleId') scheduleId: string,
    @Body() dto: UpdateMedicationScheduleDto,
  ) {
    return this.medicationSchedulesService.updateSchedule(
      req.user.userId,
      medicationId,
      scheduleId,
      dto,
    );
  }

  @Delete(':scheduleId')
  deleteSchedule(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
    @Param('scheduleId') scheduleId: string,
  ) {
    return this.medicationSchedulesService.deleteSchedule(
      req.user.userId,
      medicationId,
      scheduleId,
    );
  }
}
