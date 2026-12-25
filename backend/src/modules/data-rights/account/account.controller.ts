import { BadRequestException, Body, Controller, HttpCode, HttpStatus, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import { RateLimitPolicy } from '../../../security/rate-limit.policies.js';
import { JwtAuthGuard } from '../../authentication/guards/jwt-auth.guard.js';
import { RequireMfaStepUp } from '../../authentication/mfa/mfa-step-up.guard.js';
import { clearRefreshCookie } from '../../authentication/refresh-cookie.js';
import { ConfirmIdentityDto } from '../export/dto/create-export.dto.js';
import { ReactivationConfirmDto, ReactivationRequestDto } from './account.dto.js';
import { DeactivationService } from './deactivation.service.js';

type AuthenticatedRequest = Request & { user: { userId: string; email: string; sessionId: string } };

/** Signed-in account actions. The sign-in guard is on the class, so that it runs before the step-up guard on a route. */
@Controller('account')
@UseGuards(JwtAuthGuard)
export class AccountController {
  constructor(
    private readonly accounts: DeactivationService,
    private readonly config: ConfigService,
  ) {}

  @Post('deactivate')
  @RequireMfaStepUp()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async deactivate(@Req() req: AuthenticatedRequest, @Body() dto: ConfirmIdentityDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.accounts.deactivate(req.user.userId, dto.password);
    clearRefreshCookie(response, this.config);
    return result;
  }
}

/** Reached without signing in: a deactivated account cannot. */
@Controller('auth/reactivation')
export class ReactivationController {
  constructor(private readonly accounts: DeactivationService) {}

  /** Always 202 with the same body, whether or not such an account exists. */
  @Post('request')
  @RateLimitPolicy('passwordResetRequest')
  @HttpCode(HttpStatus.ACCEPTED)
  request(@Body() dto: ReactivationRequestDto) {
    return this.accounts.requestReactivation(dto.email);
  }

  @Post('confirm')
  @RateLimitPolicy('passwordResetConfirm')
  @HttpCode(HttpStatus.OK)
  confirm(@Body() dto: ReactivationConfirmDto) {
    if (dto.code !== undefined && dto.recoveryCode !== undefined) {
      throw new BadRequestException('Provide either code or recoveryCode, not both.');
    }
    return this.accounts.confirmReactivation(dto.token, dto);
  }
}
