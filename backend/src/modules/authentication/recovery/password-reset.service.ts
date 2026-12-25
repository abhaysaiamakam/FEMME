import {
  BadRequestException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'node:crypto';

import { AuditAction } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { runSerializable } from '../../../database/serializable-transaction.js';
import { AuditService } from '../../audit/audit.service.js';
import { EmailService } from '../../email/email.service.js';
import { PASSWORD_HASH_OPTIONS } from '../../identity/password-hashing.js';
import { MfaService, type SecondFactorInput, type SecondFactorResult } from '../mfa/mfa.service.js';

/** Identical response whether or not the address has an account (SEC-010). */
export const PASSWORD_RESET_REQUESTED = {
  message:
    'If an account exists for this email address, a password reset link will be sent. Please check your inbox.',
} as const;

export const PASSWORD_RESET_COMPLETED = {
  message: 'Your password has been reset and every session has been signed out. Sign in with your new password.',
} as const;

/** Second-factor attempts allowed per reset token (MFA-enrolled accounts). */
export const RESET_TOKEN_MAX_ATTEMPTS = 5;

const INVALID_LINK = 'Invalid or expired password reset link.';

export interface ConfirmPasswordResetInput extends SecondFactorInput {
  token: string;
  newPassword: string;
}

type ResetOutcome =
  | { kind: 'INVALID' }
  | { kind: 'FACTOR_FAILED'; userId: string; verified: SecondFactorResult }
  | { kind: 'DONE' };

/**
 * Password recovery (IDN-034, IDN-071) and its account-recovery safeguards
 * (IDN-070, IDN-077):
 * - tokens are 256-bit, stored as SHA-256 hashes, single-use, expire after
 *   PASSWORD_RESET_TTL_MINUTES, and issuing one invalidates older ones;
 * - the request endpoint answers identically for every address and never
 *   waits for SMTP;
 * - an MFA-enrolled account also needs a TOTP or recovery code, so control
 *   of the mailbox alone does not take over the account;
 * - completion revokes every session, clears a lockdown, and, when no
 *   second factor was presented, starts a recovery hold during which shared
 *   records of other people are not accessible (ADR-029).
 */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly config: ConfigService,
    private readonly mfa: MfaService,
    private readonly auditService: AuditService,
  ) {}

  ttlMinutes(): number {
    return this.intSetting('PASSWORD_RESET_TTL_MINUTES', 30, 5, 120);
  }

  recoveryHoldMs(): number {
    return this.intSetting('ACCOUNT_RECOVERY_HOLD_HOURS', 24, 1, 168) * 3_600_000;
  }

  async requestReset(emailInput: string): Promise<typeof PASSWORD_RESET_REQUESTED> {
    const email = emailInput.trim().toLowerCase();

    const user = await this.prisma.user.findFirst({
      where: {
        email,
        status: 'ACTIVE',
        emailVerifiedAt: { not: null },
        deletedAt: null,
      },
      select: { id: true, email: true },
    });

    if (user) {
      this.issueInBackground(user.id, user.email);
    }

    return PASSWORD_RESET_REQUESTED;
  }

  /** Fire-and-forget issue used where the response must not wait for SMTP. */
  issueInBackground(userId: string, email: string): void {
    void this.issue(userId, email).catch((error: unknown) => {
      this.logger.error({
        msg: 'Password reset email could not be issued',
        userId,
        err: error,
      });
    });
  }

  async issue(userId: string, email: string): Promise<void> {
    const rawToken = randomBytes(32).toString('base64url');
    const ttlMinutes = this.ttlMinutes();
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      // Only the newest link works.
      await tx.passwordResetToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: now },
      });

      await tx.passwordResetToken.create({
        data: {
          userId,
          tokenHash: this.hashToken(rawToken),
          expiresAt: new Date(now.getTime() + ttlMinutes * 60_000),
        },
      });
    });

    await this.emailService.sendPasswordResetEmail(email, rawToken, ttlMinutes);
  }

  async confirmReset(input: ConfirmPasswordResetInput): Promise<typeof PASSWORD_RESET_COMPLETED> {
    if (typeof input.token !== 'string' || input.token.length < 40 || input.token.length > 128) {
      throw new BadRequestException(INVALID_LINK);
    }

    const tokenHash = this.hashToken(input.token);
    const now = new Date();

    const token = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, usedAt: true, expiresAt: true },
    });

    if (!token || token.usedAt || token.expiresAt <= now) {
      throw new BadRequestException(INVALID_LINK);
    }

    const mfaEnabled = await this.mfa.isEnabled(token.userId);
    const factorProvided = input.code !== undefined || input.recoveryCode !== undefined;

    if (mfaEnabled && !factorProvided) {
      // The token is not consumed: the client asks for a code and retries.
      throw new UnauthorizedException({
        statusCode: HttpStatus.UNAUTHORIZED,
        error: 'MFA_REQUIRED',
        message: 'Enter a code from your authenticator app or a recovery code to reset your password.',
      });
    }

    if (mfaEnabled) {
      // Reserve one attempt atomically before checking the code.
      const reserved = await this.prisma.passwordResetToken.updateMany({
        where: {
          id: token.id,
          usedAt: null,
          expiresAt: { gt: now },
          attempts: { lt: RESET_TOKEN_MAX_ATTEMPTS },
        },
        data: { attempts: { increment: 1 } },
      });

      if (reserved.count !== 1) {
        throw new BadRequestException(INVALID_LINK);
      }
    }

    const passwordHash = await argon2.hash(input.newPassword, PASSWORD_HASH_OPTIONS);

    const outcome = await runSerializable<ResetOutcome>(
      this.prisma,
      async (tx) => {
        const current = await tx.passwordResetToken.findUnique({
          where: { tokenHash },
          select: {
            id: true,
            usedAt: true,
            expiresAt: true,
            user: {
              select: { id: true, status: true, emailVerifiedAt: true, deletedAt: true },
            },
          },
        });

        const at = new Date();

        if (
          !current ||
          current.usedAt ||
          current.expiresAt <= at ||
          current.user.status !== 'ACTIVE' ||
          !current.user.emailVerifiedAt ||
          current.user.deletedAt
        ) {
          return { kind: 'INVALID' };
        }

        const userId = current.user.id;

        // Enrolment state must not have changed since the pre-check.
        if ((await this.mfa.isEnabled(userId, tx)) !== mfaEnabled) {
          return { kind: 'INVALID' };
        }

        let secondFactor: 'totp' | 'recovery_code' | 'none' = 'none';

        if (mfaEnabled) {
          const verified = await this.mfa.verifySecondFactor(tx, userId, input);

          if (!verified.ok) {
            return { kind: 'FACTOR_FAILED', userId, verified };
          }

          secondFactor = verified.method;
        }

        const consumed = await tx.passwordResetToken.updateMany({
          where: { id: current.id, usedAt: null },
          data: { usedAt: at },
        });

        if (consumed.count !== 1) {
          return { kind: 'INVALID' };
        }

        const recoveryHoldUntil =
          secondFactor === 'none' ? new Date(at.getTime() + this.recoveryHoldMs()) : null;

        await tx.user.update({
          where: { id: userId },
          data: {
            passwordHash,
            passwordChangedAt: at,
            lockedDownAt: null,
            recoveryHoldUntil,
          },
        });

        await tx.passwordResetToken.updateMany({
          where: { userId, usedAt: null },
          data: { usedAt: at },
        });

        const sessions = await tx.authSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: at },
        });

        await tx.mfaLoginChallenge.updateMany({
          where: { userId, consumedAt: null },
          data: { consumedAt: at },
        });

        await this.auditService.record(
          {
            subjectId: userId,
            actorId: userId,
            action: AuditAction.UPDATE,
            resourceType: 'ACCOUNT_CREDENTIALS',
            resourceId: userId,
            metadata: {
              operation: 'password_reset_completed',
              secondFactor,
              sessionRowsRevoked: sessions.count,
              recoveryHold: recoveryHoldUntil !== null,
            },
          },
          tx,
        );

        return { kind: 'DONE' };
      },
      'Password reset could not be completed. Please retry.',
    );

    if (outcome.kind === 'INVALID') {
      throw new BadRequestException(INVALID_LINK);
    }

    if (outcome.kind === 'FACTOR_FAILED') {
      await this.mfa.settle(outcome.userId, outcome.verified);
      throw new BadRequestException(INVALID_LINK);
    }

    return PASSWORD_RESET_COMPLETED;
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private intSetting(name: string, fallback: number, min: number, max: number): number {
    const value = Number(this.config.get<string>(name, String(fallback)));

    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`${name} must be an integer between ${min} and ${max}.`);
    }

    return value;
  }
}
