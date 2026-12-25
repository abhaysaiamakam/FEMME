import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import { BodyAreasDto, UpdateBodyAreasDto } from './dto/skin-hair.dto.js';
import { PcosSummaryService } from './pcos-summary.service.js';
import { SkinHairService } from './skin-hair.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Where on her body her skin and hair records are (M10.4). The signed-in user's own records only. */
@Controller('health/modules/pcos')
@UseGuards(JwtAuthGuard)
export class PcosController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly areas: SkinHairService,
    private readonly summaries: PcosSummaryService,
  ) {}

  /** What she recorded, month by month. */
  @Get('summary')
  summary(@Req() req: AuthenticatedRequest) {
    return this.summaries.summary(req.user.userId);
  }

  @Post('symptoms/:symptomEntryId/areas')
  @IdempotentCreate()
  add(@Req() req: AuthenticatedRequest, @Param('symptomEntryId') symptomEntryId: string, @Body() dto: BodyAreasDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/modules/pcos/symptoms/:symptomEntryId/areas', 'SkinHairDetail', { symptomEntryId }, dto),
      (claim) => this.areas.add(req.user.userId, symptomEntryId, dto, claim),
      (id) => this.areas.get(req.user.userId, id),
    );
  }

  @Get('areas/:id')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.areas.get(req.user.userId, id);
  }

  @Patch('areas/:id')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateBodyAreasDto) {
    return this.areas.update(req.user.userId, id, dto);
  }

  @Delete('areas/:id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.areas.remove(req.user.userId, id);
  }
}
