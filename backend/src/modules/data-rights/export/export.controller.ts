import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';

import { JwtAuthGuard } from '../../authentication/guards/jwt-auth.guard.js';
import { RequireMfaStepUp } from '../../authentication/mfa/mfa-step-up.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../../idempotency/idempotency.service.js';
import { ConfirmIdentityDto, CreateExportDto } from './dto/create-export.dto.js';
import { ExportService } from './export.service.js';

type AuthenticatedRequest = Request & { user: { userId: string; email: string; sessionId: string } };

@Controller('data-rights/exports')
@UseGuards(JwtAuthGuard)
export class ExportController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly exports: ExportService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @RequireMfaStepUp()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @IdempotentCreate()
  request(@Req() req: AuthenticatedRequest, @Body() dto: CreateExportDto) {
    const userId = req.user.userId;
    // The password is not part of what identifies a retried request, and no hash of it is ever kept.
    const { password: _password, ...what } = dto;
    return this.idempotency.run(
      idempotentRequest(req, 'POST /data-rights/exports', 'ExportRequest', {}, what),
      (claim) => this.exports.request(userId, userId, dto, claim),
      (id) => this.exports.get(userId, userId, id),
    );
  }

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.exports.list(req.user.userId, req.user.userId);
  }

  @Get(':id')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.exports.get(req.user.userId, req.user.userId, id);
  }

  /** A POST, so that her password can accompany it: this is where the copy of everything leaves. */
  @Post(':id/download')
  @HttpCode(HttpStatus.OK)
  @RequireMfaStepUp()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  download(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: ConfirmIdentityDto): Promise<StreamableFile> {
    return this.exports.download(req.user.userId, req.user.userId, id, dto.password);
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.exports.remove(req.user.userId, req.user.userId, id);
  }
}
