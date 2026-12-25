import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import type { AppointmentKind } from '../../generated/prisma/client.js';
import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import { AppointmentsService } from './appointments.service.js';
import { CreateAppointmentDto, UpdateAppointmentDto } from './pregnancy-tools.dto.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Appointments, wherever she is in her care (H3). Owner only; no route names another account. */
@Controller('health/appointments')
@UseGuards(JwtAuthGuard)
export class AppointmentsController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly appointments: AppointmentsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Query('kind') kind?: AppointmentKind, @Query('from') from?: string, @Query('to') to?: string, @Query('pregnancyId') pregnancyId?: string) {
    return this.appointments.list(req.user.userId, { kind, from, to, pregnancyId });
  }

  @Post()
  @IdempotentCreate()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateAppointmentDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/appointments', 'Appointment', {}, dto),
      (claim) => this.appointments.create(req.user.userId, dto, claim),
      (id) => this.appointments.get(req.user.userId, id),
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.appointments.get(req.user.userId, id);
  }

  @Patch(':id')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateAppointmentDto) {
    return this.appointments.update(req.user.userId, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.appointments.remove(req.user.userId, id);
  }
}
