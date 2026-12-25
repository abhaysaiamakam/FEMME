import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import type { AppointmentNoteKind } from '../../generated/prisma/client.js';
import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import { AppointmentNotesService } from './appointment-notes.service.js';
import { CreateAppointmentNoteDto, UpdateAppointmentNoteDto } from './appointment-notes.dto.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her notes about one of her appointments (H4 stage A, M9.6). Owner only; no route names another account. */
@Controller('health/appointments/:appointmentId/notes')
@UseGuards(JwtAuthGuard)
export class AppointmentNotesController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly notes: AppointmentNotesService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Param('appointmentId') appointmentId: string, @Query('kind') kind?: AppointmentNoteKind) {
    return this.notes.list(req.user.userId, appointmentId, kind);
  }

  @Post()
  @IdempotentCreate()
  create(@Req() req: AuthenticatedRequest, @Param('appointmentId') appointmentId: string, @Body() dto: CreateAppointmentNoteDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/appointments/:appointmentId/notes', 'AppointmentNote', { appointmentId }, dto),
      (claim) => this.notes.create(req.user.userId, appointmentId, dto, claim),
      (id) => this.notes.get(req.user.userId, appointmentId, id),
    );
  }

  @Patch(':id')
  update(@Req() req: AuthenticatedRequest, @Param('appointmentId') appointmentId: string, @Param('id') id: string, @Body() dto: UpdateAppointmentNoteDto) {
    return this.notes.update(req.user.userId, appointmentId, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('appointmentId') appointmentId: string, @Param('id') id: string) {
    return this.notes.remove(req.user.userId, appointmentId, id);
  }
}
