import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import { AddPainDetailDto, LinkPainMedicineDto, UpdatePainDetailDto, UpdatePainMedicineDto } from './dto/pain.dto.js';
import { PainDetailsService } from './pain-details.service.js';
import { PainMedicinesService } from './pain-medicines.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Pain details and linked medicines, for endometriosis and adenomyosis. The signed-in user's own records only. */
@Controller('health/modules/pain')
@UseGuards(JwtAuthGuard)
export class PainController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly details: PainDetailsService,
    private readonly medicines: PainMedicinesService,
  ) {}

  @Post('symptoms/:symptomEntryId/details')
  @IdempotentCreate()
  add(@Req() req: AuthenticatedRequest, @Param('symptomEntryId') symptomEntryId: string, @Body() dto: AddPainDetailDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/modules/pain/symptoms/:symptomEntryId/details', 'PainDetail', { symptomEntryId }, dto),
      (claim) => this.details.add(req.user.userId, symptomEntryId, dto, claim),
      (id) => this.details.get(req.user.userId, id),
    );
  }

  @Get('details/:id')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.details.get(req.user.userId, id);
  }

  @Patch('details/:id')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdatePainDetailDto) {
    return this.details.update(req.user.userId, id, dto);
  }

  @Delete('details/:id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.details.remove(req.user.userId, id);
  }

  @Post('details/:id/medicines')
  @IdempotentCreate()
  link(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: LinkPainMedicineDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/modules/pain/details/:id/medicines', 'PainDetailMedicine', { id }, dto),
      (claim) => this.medicines.link(req.user.userId, id, dto, claim),
      (linkId) => this.medicines.get(req.user.userId, linkId),
    );
  }

  @Patch('medicines/:id')
  updateMedicine(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdatePainMedicineDto) {
    return this.medicines.update(req.user.userId, id, dto);
  }

  @Delete('medicines/:id')
  unlink(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.medicines.remove(req.user.userId, id);
  }
}
