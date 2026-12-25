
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

import { OffersModule } from '../onboarding/module-offer.js';
import {
  CreateMedicalConditionDto,
} from './dto/create-medical-condition.dto.js';

import {
  UpdateMedicalConditionDto,
} from './dto/update-medical-condition.dto.js';

import {
  MedicalConditionsService,
} from './medical-conditions.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/conditions')
@UseGuards(JwtAuthGuard)
export class MedicalConditionsController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly medicalConditionsService: MedicalConditionsService,
  ) {}

  @Get()
  listMyConditions(@Req() req: AuthenticatedRequest) {
    return this.medicalConditionsService.listMyConditions(
      req.user.userId,
    );
  }

  @Get(':id')
  getCondition(
    @Req() req: AuthenticatedRequest,
    @Param('id') conditionId: string,
  ) {
    return this.medicalConditionsService.getCondition(
      req.user.userId,
      conditionId,
    );
  }

  @Post()
  @OffersModule()
  @IdempotentCreate()
  createCondition(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateMedicalConditionDto,
  ) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/conditions', 'MedicalCondition', {}, dto),
      (claim) => this.medicalConditionsService.createCondition(req.user.userId, dto, claim),
      (id) => this.medicalConditionsService.getCondition(req.user.userId, id),
    );
  }

  @Patch(':id')
  updateCondition(
    @Req() req: AuthenticatedRequest,
    @Param('id') conditionId: string,
    @Body() dto: UpdateMedicalConditionDto,
  ) {
    return this.medicalConditionsService.updateCondition(
      req.user.userId,
      conditionId,
      dto,
    );
  }

  @Delete(':id')
  deleteCondition(
    @Req() req: AuthenticatedRequest,
    @Param('id') conditionId: string,
  ) {
    return this.medicalConditionsService.deleteCondition(
      req.user.userId,
      conditionId,
    );
  }
}
