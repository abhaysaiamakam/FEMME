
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
import { CreateHealthEventDto } from './dto/create-health-event.dto.js';
import { UpdateHealthEventDto } from './dto/update-health-event.dto.js';
import { HealthEventsService } from './health-events.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/events')
@UseGuards(JwtAuthGuard)
export class HealthEventsController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly healthEventsService: HealthEventsService,
  ) {}

  @Get()
  listMyEvents(@Req() req: AuthenticatedRequest) {
    return this.healthEventsService.listMyEvents(
      req.user.userId,
    );
  }

  @Get(':id')
  getEvent(
    @Req() req: AuthenticatedRequest,
    @Param('id') eventId: string,
  ) {
    return this.healthEventsService.getEvent(
      req.user.userId,
      eventId,
    );
  }

  @Post()
  @IdempotentCreate()
  createEvent(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateHealthEventDto,
  ) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/events', 'HealthEvent', {}, dto),
      (claim) => this.healthEventsService.createEvent(req.user.userId, dto, claim),
      (id) => this.healthEventsService.getEvent(req.user.userId, id),
    );
  }

  @Patch(':id')
  updateEvent(
    @Req() req: AuthenticatedRequest,
    @Param('id') eventId: string,
    @Body() dto: UpdateHealthEventDto,
  ) {
    return this.healthEventsService.updateEvent(
      req.user.userId,
      eventId,
      dto,
    );
  }

  @Delete(':id')
  deleteEvent(
    @Req() req: AuthenticatedRequest,
    @Param('id') eventId: string,
  ) {
    return this.healthEventsService.deleteEvent(
      req.user.userId,
      eventId,
    );
  }
}
