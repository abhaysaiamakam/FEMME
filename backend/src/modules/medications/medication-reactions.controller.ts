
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

import { CreateMedicationReactionDto } from './dto/create-medication-reaction.dto.js';
import { UpdateMedicationReactionDto } from './dto/update-medication-reaction.dto.js';
import { MedicationReactionsService } from './medication-reactions.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/medications/:medicationId/reactions')
@UseGuards(JwtAuthGuard)
export class MedicationReactionsController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly medicationReactionsService: MedicationReactionsService,
  ) {}

  @Post()
  @IdempotentCreate()
  createReaction(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
    @Body() dto: CreateMedicationReactionDto,
  ) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/medications/:medicationId/reactions', 'MedicationReaction', { medicationId }, dto),
      (claim) => this.medicationReactionsService.createReaction(req.user.userId, medicationId, dto, claim),
      (id) => this.medicationReactionsService.getReaction(req.user.userId, medicationId, id),
    );
  }

  @Get()
  listReactions(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
  ) {
    return this.medicationReactionsService.listReactions(
      req.user.userId,
      medicationId,
    );
  }

  @Get(':reactionId')
  getReaction(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
    @Param('reactionId') reactionId: string,
  ) {
    return this.medicationReactionsService.getReaction(
      req.user.userId,
      medicationId,
      reactionId,
    );
  }

  @Patch(':reactionId')
  updateReaction(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
    @Param('reactionId') reactionId: string,
    @Body() dto: UpdateMedicationReactionDto,
  ) {
    return this.medicationReactionsService.updateReaction(
      req.user.userId,
      medicationId,
      reactionId,
      dto,
    );
  }

  @Delete(':reactionId')
  deleteReaction(
    @Req() req: AuthenticatedRequest,
    @Param('medicationId') medicationId: string,
    @Param('reactionId') reactionId: string,
  ) {
    return this.medicationReactionsService.deleteReaction(
      req.user.userId,
      medicationId,
      reactionId,
    );
  }
}
