
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';

import { AuthenticationController } from './authentication.controller.js';
import { SessionsController } from './sessions.controller.js';
import { AuthenticationService } from './authentication.service.js';
import { GoogleTokenVerifier } from './google/google-token.verifier.js';
import { GoogleSignInService } from './google/google-sign-in.service.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { SessionManagementService } from './session-management.service.js';
import { AuditModule } from '../audit/audit.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { SecurityEventsService } from './security-events.service.js';
import { SignInRecorderService } from './sign-in-recorder.service.js';
import { EmailModule } from '../email/email.module.js';
import { MfaController } from './mfa/mfa.controller.js';
import { MfaCryptoService } from './mfa/mfa-crypto.service.js';
import { MfaService } from './mfa/mfa.service.js';
import { MfaStepUpGuard } from './mfa/mfa-step-up.guard.js';
import { AccountRecoveryController } from './recovery/account-recovery.controller.js';
import { AccountLockdownService } from './recovery/account-lockdown.service.js';
import { PasswordResetService } from './recovery/password-reset.service.js';

@Module({
  imports: [
    ConfigModule,
    AuditModule,
    EmailModule,
    OutboxModule,
    PassportModule.register({
      defaultStrategy: 'jwt',
    }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        signOptions: {
          expiresIn: '10m',
          issuer: config.get<string>('AUTH_ISSUER', 'femme-api'),
          audience: config.get<string>(
            'AUTH_AUDIENCE',
            'femme-platform',
          ),
        },
      }),
    }),
  ],
  controllers: [
    AuthenticationController,
    SessionsController,
    MfaController,
    AccountRecoveryController,
  ],
  providers: [
    SignInRecorderService,
    SecurityEventsService,
    AuthenticationService,
    GoogleTokenVerifier,
    GoogleSignInService,
    SessionManagementService,
    MfaCryptoService,
    MfaService,
    MfaStepUpGuard,
    PasswordResetService,
    AccountLockdownService,
    JwtStrategy,
    JwtAuthGuard,
  ],
  exports: [
    AuthenticationService,
    JwtModule,
    JwtAuthGuard,
    MfaService,
    MfaStepUpGuard,
    MfaCryptoService,
    AccountLockdownService,
  ],
})
export class AuthenticationModule {}
