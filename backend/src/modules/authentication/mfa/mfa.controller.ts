import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';

import { RateLimitPolicy } from '../../../security/rate-limit.policies.js';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';
import { MfaService } from './mfa.service.js';
import { RequireMfaStepUp } from './mfa-step-up.guard.js';
import {
  MfaConfirmDto,
  MfaDisableDto,
  MfaSetupDto,
  SecondFactorDto,
  exactlyOneFactor,
} from './mfa.dto.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** TOTP enrolment, step-up and MFA management (IDN-037). */
@Controller('auth/mfa')
@UseGuards(JwtAuthGuard)
export class MfaController {
  constructor(private readonly mfa: MfaService) {}

  @Get()
  status(@Req() request: AuthenticatedRequest) {
    return this.mfa.status(request.user.userId);
  }

  /** Returns the secret and otpauth:// URI once; requires the password. */
  @Post('totp/setup')
  @RateLimitPolicy('mfaVerify')
  @HttpCode(HttpStatus.OK)
  setup(@Req() request: AuthenticatedRequest, @Body() dto: MfaSetupDto) {
    return this.mfa.beginSetup(request.user.userId, dto.password);
  }

  /** Enables MFA; the response carries the recovery codes, shown once. */
  @Post('totp/confirm')
  @RateLimitPolicy('mfaVerify')
  @HttpCode(HttpStatus.OK)
  confirm(@Req() request: AuthenticatedRequest, @Body() dto: MfaConfirmDto) {
    return this.mfa.confirmSetup(request.user.userId, request.user.sessionId, dto.code);
  }

  @Post('step-up')
  @RateLimitPolicy('mfaVerify')
  @HttpCode(HttpStatus.OK)
  stepUp(@Req() request: AuthenticatedRequest, @Body() dto: SecondFactorDto) {
    if (!exactlyOneFactor(dto)) {
      throw new BadRequestException('Provide either code or recoveryCode.');
    }

    return this.mfa.stepUp(request.user.userId, request.user.sessionId, dto);
  }

  @Post('recovery-codes')
  @RequireMfaStepUp()
  @RateLimitPolicy('mfaVerify')
  @HttpCode(HttpStatus.OK)
  regenerateRecoveryCodes(@Req() request: AuthenticatedRequest) {
    return this.mfa.regenerateRecoveryCodes(request.user.userId);
  }

  @Post('disable')
  @RequireMfaStepUp()
  @RateLimitPolicy('mfaVerify')
  @HttpCode(HttpStatus.NO_CONTENT)
  async disable(@Req() request: AuthenticatedRequest, @Body() dto: MfaDisableDto): Promise<void> {
    await this.mfa.disable(request.user.userId, dto.password);
  }
}
