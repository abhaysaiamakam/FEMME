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

import { CreateReproductiveObservationDto } from './dto/create-reproductive-observation.dto.js';
import { UpdateReproductiveObservationDto } from './dto/update-reproductive-observation.dto.js';
import { ListReproductiveObservationsDto } from './dto/list-reproductive-observations.dto.js';

import { ReproductiveObservationsService } from './reproductive-observations.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/reproductive-observations')
@UseGuards(JwtAuthGuard)
export class ReproductiveObservationsController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly reproductiveObservationsService: ReproductiveObservationsService,
  ) {}

  @Get()
  listMyObservations(
    @Req() req: AuthenticatedRequest,
    @Query() filters: ListReproductiveObservationsDto,
  ) {
    return this.reproductiveObservationsService.listMyObservations(
      req.user.userId,
      filters,
    );
  }

  @Get(':id')
  getObservation(
    @Req() req: AuthenticatedRequest,
    @Param('id') observationId: string,
  ) {
    return this.reproductiveObservationsService.getObservation(
      req.user.userId,
      observationId,
    );
  }

  @Post()
  @IdempotentCreate()
  createObservation(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateReproductiveObservationDto,
  ) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/reproductive-observations', 'ReproductiveObservation', {}, dto),
      (claim) => this.reproductiveObservationsService.createObservation(req.user.userId, dto, claim),
      (id) => this.reproductiveObservationsService.getObservation(req.user.userId, id),
    );
  }

  @Patch(':id')
  @OfflineChangeable('PATCH')
  updateObservation(
    @Req() req: AuthenticatedRequest,
    @Param('id') observationId: string,
    @Body() dto: UpdateReproductiveObservationDto,
  ) {
    return this.idempotency.change(
      req,
      'ReproductiveObservation',
      observationId,
      () => this.reproductiveObservationsService.updateObservation(req.user.userId, observationId, dto),
      () => this.reproductiveObservationsService.getObservation(req.user.userId, observationId),
    );
  }

  @Delete(':id')
  @OfflineChangeable('DELETE')
  deleteObservation(
    @Req() req: AuthenticatedRequest,
    @Param('id') observationId: string,
  ) {
    return this.idempotency.change(
      req,
      'ReproductiveObservation',
      observationId,
      () => this.reproductiveObservationsService.deleteObservation(req.user.userId, observationId),
      () => ({ id: observationId, deleted: true }),
    );
  }
}