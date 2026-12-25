import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsString, MaxLength } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../../authentication/guards/jwt-auth.guard.js';
import { RequireMfaStepUp } from '../../authentication/mfa/mfa-step-up.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../../idempotency/idempotency.service.js';
import { ConfirmIdentityDto } from '../export/dto/create-export.dto.js';
import { DeletionService } from './deletion.service.js';
import { DerivedDataService } from './derived-data.service.js';

type AuthenticatedRequest = Request & { user: { userId: string; email: string; sessionId: string } };

export class RequestDeletionDto extends ConfirmIdentityDto {
  @IsIn(['DELETION', 'CLOSURE'])
  kind!: 'DELETION' | 'CLOSURE';

  /** The confirmation phrase, typed by her (D7). */
  @IsString()
  @MaxLength(64)
  confirm!: string;
}

/** Removes what was calculated under a permission she has withdrawn (D20). */
@Controller('data-rights/derived')
@UseGuards(JwtAuthGuard)
export class DerivedDataController {
  constructor(private readonly derived: DerivedDataService) {}

  @Delete(':purpose')
  remove(@Req() req: AuthenticatedRequest, @Param('purpose') purpose: string) {
    return this.derived.remove(req.user.userId, purpose);
  }
}

@Controller('data-rights/deletion')
@UseGuards(JwtAuthGuard)
export class DeletionController {
  constructor(
    private readonly deletions: DeletionService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @RequireMfaStepUp()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @IdempotentCreate()
  request(@Req() req: AuthenticatedRequest, @Body() dto: RequestDeletionDto) {
    const userId = req.user.userId;
    // as for an export: the password is no part of what identifies a retried request
    const { password: _password, ...what } = dto;
    return this.idempotency.run(
      idempotentRequest(req, 'POST /data-rights/deletion', 'DeletionRequest', {}, what),
      (claim) => this.deletions.request(userId, userId, dto, claim),
      (id) => this.deletions.get(userId, userId, id),
    );
  }

  @Get()
  current(@Req() req: AuthenticatedRequest) {
    return this.deletions.current(req.user.userId, req.user.userId);
  }

  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Req() req: AuthenticatedRequest) {
    return this.deletions.cancel(req.user.userId, req.user.userId);
  }
}
