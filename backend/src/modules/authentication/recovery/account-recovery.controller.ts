import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';

import { RateLimitPolicy } from '../../../security/rate-limit.policies.js';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';
import { clearRefreshCookie } from '../refresh-cookie.js';
import { AccountLockdownService } from './account-lockdown.service.js';
import { PasswordResetService } from './password-reset.service.js';
import { PasswordResetConfirmDto, PasswordResetRequestDto } from './recovery.dto.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Password recovery and compromised-account lockdown (IDN-034, IDN-072). */
@Controller('auth')
export class AccountRecoveryController {
  constructor(
    private readonly passwordReset: PasswordResetService,
    private readonly lockdownService: AccountLockdownService,
    private readonly config: ConfigService,
  ) {}

  /** Always 202 with the same body, whether or not the account exists. */
  @Post('password-reset/request')
  @RateLimitPolicy('passwordResetRequest')
  @HttpCode(HttpStatus.ACCEPTED)
  requestReset(@Body() dto: PasswordResetRequestDto) {
    return this.passwordReset.requestReset(dto.email);
  }

  @Post('password-reset/confirm')
  @RateLimitPolicy('passwordResetConfirm')
  @HttpCode(HttpStatus.OK)
  async confirmReset(
    @Body() dto: PasswordResetConfirmDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (dto.code !== undefined && dto.recoveryCode !== undefined) {
      throw new BadRequestException('Provide either code or recoveryCode, not both.');
    }

    const result = await this.passwordReset.confirmReset(dto);
    // Every session was revoked; drop this browser's refresh cookie too.
    clearRefreshCookie(response, this.config);

    return result;
  }

  /**
   * "This wasn't me": locks the account, signs out everywhere, suspends her
   * shares and emails a reset link. Deliberately not behind step-up: it only
   * removes access, and must work when her second factor is gone.
   */
  @Post('lockdown')
  @UseGuards(JwtAuthGuard)
  @RateLimitPolicy('lockdown')
  @HttpCode(HttpStatus.OK)
  async lockdown(
    @Req() request: AuthenticatedRequest,
    @Headers('user-agent') userAgent: string | undefined,
    @Ip() ipAddress: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.lockdownService.lockdown(request.user.userId, {
      userAgent,
      ipAddress,
    });

    clearRefreshCookie(response, this.config);

    return {
      ...result,
      message: 'Your account is locked. Check your email for a link to set a new password.',
    };
  }
}

