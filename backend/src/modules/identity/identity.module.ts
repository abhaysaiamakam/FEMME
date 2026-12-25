
import { Module } from '@nestjs/common';

import { EmailModule } from '../email/email.module.js';
import { IdentityController } from './identity.controller.js';
import { IdentityService } from './identity.service.js';
import { EmailVerificationService } from './email-verification.service.js';

@Module({
  imports: [EmailModule],
  controllers: [IdentityController],
  providers: [
    IdentityService,
    EmailVerificationService,
  ],
  exports: [
    IdentityService,
    EmailVerificationService,
  ],
})
export class IdentityModule {}
