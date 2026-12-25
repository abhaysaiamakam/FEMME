
import { Body, Controller, Post } from '@nestjs/common';

import { IdentityService } from './identity.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { VerifyEmailDto } from './dto/verify-email.dto.js';
import { ResendVerificationDto } from './dto/resend-verification.dto.js';

import { EmailVerificationService } from './email-verification.service.js';
import { RateLimitPolicy } from '../../security/rate-limit.policies.js';

@Controller('auth')
export class IdentityController {
  constructor(
    private readonly identityService: IdentityService,
    private readonly emailVerificationService: EmailVerificationService,
  ) {}

  @Post('register')
  @RateLimitPolicy('register')
  register(@Body() dto: RegisterDto) {
    return this.identityService.register(dto);
  }

  @Post('verify-email')
  @RateLimitPolicy('verifyEmail')
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.emailVerificationService.verify(dto.token);
  }

  @Post('resend-verification')
  @RateLimitPolicy('resendVerification')
  resendVerification(@Body() dto: ResendVerificationDto) {
    return this.identityService.resendVerification(dto.email);
  }
}
