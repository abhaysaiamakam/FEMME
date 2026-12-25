import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';

import { AuditAction, Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { MfaCryptoService } from './mfa-crypto.service.js';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  matchTotp,
  normaliseRecoveryCode,
  otpauthUri,
  base32Encode,
} from './totp.js';

/** Exactly one of the two is expected; validated by the DTOs. */
export interface SecondFactorInput {
  code?: string;
  recoveryCode?: string;
}

export type SecondFactorMethod = 'totp' | 'recovery_code';

export type SecondFactorResult =
  | { ok: true; method: SecondFactorMethod }
  | { ok: false; reason: 'INVALID' | 'LOCKED' | 'NOT_ENROLLED' };

/** Consecutive wrong codes before second-factor verification is locked. */
export const MFA_MAX_FAILED_ATTEMPTS = 10;
export const MFA_LOCK_MINUTES = 15;

export interface MfaStatus {
  enabled: boolean;
  enabledAt: Date | null;
  recoveryCodesRemaining: number;
}

/**
 * TOTP multi-factor authentication with single-use recovery codes
 * (IDN-037, ADR-028). Secrets are encrypted at rest; recovery codes are
 * stored as keyed hashes; every accepted TOTP step is remembered so a code
 * cannot be replayed; wrong codes from every entry point (sign-in, step-up,
 * password reset) count towards one per-account lock.
 */
@Injectable()
export class MfaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: MfaCryptoService,
    private readonly auditService: AuditService,
    private readonly config: ConfigService,
  ) {}

  /** Minutes a successful second-factor check satisfies step-up. */
  stepUpWindowMs(): number {
    const minutes = Number(this.config.get<string>('MFA_STEP_UP_WINDOW_MINUTES', '10'));

    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
      throw new Error('MFA_STEP_UP_WINDOW_MINUTES must be an integer between 1 and 60.');
    }

    return minutes * 60_000;
  }

  async isEnabled(userId: string, client: Prisma.TransactionClient = this.prisma): Promise<boolean> {
    const factor = await client.mfaTotpFactor.findUnique({
      where: { userId },
      select: { enabledAt: true },
    });

    return Boolean(factor?.enabledAt);
  }

  async status(userId: string): Promise<MfaStatus> {
    const [factor, remaining] = await Promise.all([
      this.prisma.mfaTotpFactor.findUnique({
        where: { userId },
        select: { enabledAt: true },
      }),
      this.prisma.mfaRecoveryCode.count({ where: { userId, usedAt: null } }),
    ]);

    const enabled = Boolean(factor?.enabledAt);

    return {
      enabled,
      enabledAt: factor?.enabledAt ?? null,
      recoveryCodesRemaining: enabled ? remaining : 0,
    };
  }

  /**
   * Starts enrolment. Requires the current password, so a stolen access
   * token alone cannot attach an attacker's authenticator to the account.
   * Starting again before confirmation replaces the pending secret.
   */
  async beginSetup(
    userId: string,
    password: string,
  ): Promise<{ secret: string; otpauthUri: string }> {
    const user = await this.verifyPassword(userId, password);

    const existing = await this.prisma.mfaTotpFactor.findUnique({
      where: { userId },
      select: { enabledAt: true },
    });

    if (existing?.enabledAt) {
      throw new ConflictException('Multi-factor authentication is already enabled.');
    }

    const secret = generateTotpSecret();
    const secretCiphertext = this.crypto.encryptSecret(secret, userId);

    await this.prisma.mfaTotpFactor.upsert({
      where: { userId },
      create: { userId, secretCiphertext },
      update: {
        secretCiphertext,
        enabledAt: null,
        lastUsedStep: null,
        failedAttempts: 0,
        lockedUntil: null,
      },
    });

    return {
      secret: base32Encode(secret),
      otpauthUri: otpauthUri(secret, user.email),
    };
  }

  /**
   * Confirms enrolment with a first valid code, enables the factor, issues
   * recovery codes (returned once, never stored in clear) and marks the
   * current session as MFA-verified.
   */
  async confirmSetup(
    userId: string,
    sessionId: string,
    code: string,
  ): Promise<{ recoveryCodes: string[] }> {
    const factor = await this.prisma.mfaTotpFactor.findUnique({ where: { userId } });

    if (!factor || factor.enabledAt) {
      throw new BadRequestException('There is no pending multi-factor enrolment.');
    }

    const now = new Date();
    const step = matchTotp(this.crypto.decryptSecret(factor.secretCiphertext, userId), code, now.getTime(), null);

    if (step === null) {
      throw new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        error: 'MFA_CODE_INVALID',
        message: 'The verification code is not valid.',
      });
    }

    const recoveryCodes = generateRecoveryCodes();

    await this.prisma.$transaction(async (tx) => {
      const enabled = await tx.mfaTotpFactor.updateMany({
        where: { id: factor.id, enabledAt: null, secretCiphertext: factor.secretCiphertext },
        data: { enabledAt: now, lastUsedStep: step, failedAttempts: 0, lockedUntil: null },
      });

      if (enabled.count !== 1) {
        throw new ConflictException('Enrolment changed concurrently. Please start again.');
      }

      await this.replaceRecoveryCodes(tx, userId, recoveryCodes);

      await tx.authSession.updateMany({
        where: { id: sessionId, userId },
        data: { mfaVerifiedAt: now },
      });

      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.UPDATE,
          resourceType: 'MFA_FACTOR',
          resourceId: userId,
          metadata: { operation: 'mfa_enabled', factor: 'totp' },
        },
        tx,
      );
    });

    return { recoveryCodes };
  }

  /** Disables MFA. The route also requires a recent step-up. */
  async disable(userId: string, password: string): Promise<void> {
    await this.verifyPassword(userId, password);

    await this.prisma.$transaction(async (tx) => {
      const removed = await tx.mfaTotpFactor.deleteMany({
        where: { userId, enabledAt: { not: null } },
      });

      if (removed.count !== 1) {
        throw new BadRequestException('Multi-factor authentication is not enabled.');
      }

      await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
      await tx.mfaLoginChallenge.updateMany({
        where: { userId, consumedAt: null },
        data: { consumedAt: new Date() },
      });

      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.UPDATE,
          resourceType: 'MFA_FACTOR',
          resourceId: userId,
          metadata: { operation: 'mfa_disabled', factor: 'totp' },
        },
        tx,
      );
    });
  }

  /** Replaces every recovery code. The route requires a recent step-up. */
  async regenerateRecoveryCodes(userId: string): Promise<{ recoveryCodes: string[] }> {
    const recoveryCodes = generateRecoveryCodes();

    await this.prisma.$transaction(async (tx) => {
      if (!(await this.isEnabled(userId, tx))) {
        throw new BadRequestException('Multi-factor authentication is not enabled.');
      }

      await this.replaceRecoveryCodes(tx, userId, recoveryCodes);

      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.UPDATE,
          resourceType: 'MFA_RECOVERY_CODES',
          resourceId: userId,
          metadata: { operation: 'mfa_recovery_codes_regenerated', count: recoveryCodes.length },
        },
        tx,
      );
    });

    return { recoveryCodes };
  }

  /** Step-up: verifies a second factor and stamps the current session. */
  async stepUp(
    userId: string,
    sessionId: string,
    input: SecondFactorInput,
  ): Promise<{ verifiedAt: Date; validUntil: Date; method: SecondFactorMethod }> {
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      const verified = await this.verifySecondFactor(tx, userId, input);

      if (verified.ok) {
        await tx.authSession.updateMany({
          where: { id: sessionId, userId },
          data: { mfaVerifiedAt: now },
        });
      }

      return verified;
    });

    const method = await this.settle(userId, result);

    return {
      verifiedAt: now,
      validUntil: new Date(now.getTime() + this.stepUpWindowMs()),
      method,
    };
  }

  /**
   * Verifies a TOTP or recovery code inside the caller's transaction.
   * Successful use is written in `tx` (replay step, consumed recovery code,
   * reset failure counter). Failures write nothing here: the caller commits
   * or rolls back, then calls settle(), which records the failure on its
   * own connection so it survives any rollback.
   */
  async verifySecondFactor(
    tx: Prisma.TransactionClient,
    userId: string,
    input: SecondFactorInput,
  ): Promise<SecondFactorResult> {
    const factor = await tx.mfaTotpFactor.findUnique({ where: { userId } });

    if (!factor?.enabledAt) {
      return { ok: false, reason: 'NOT_ENROLLED' };
    }

    const now = new Date();

    if (factor.lockedUntil && factor.lockedUntil > now) {
      return { ok: false, reason: 'LOCKED' };
    }

    if (typeof input.code === 'string') {
      const step = matchTotp(
        this.crypto.decryptSecret(factor.secretCiphertext, userId),
        input.code,
        now.getTime(),
        factor.lastUsedStep,
      );

      if (step === null) {
        return { ok: false, reason: 'INVALID' };
      }

      // Conditional update: two concurrent uses of one code cannot both win.
      const accepted = await tx.mfaTotpFactor.updateMany({
        where: {
          id: factor.id,
          OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }],
        },
        data: { lastUsedStep: step, failedAttempts: 0, lockedUntil: null },
      });

      return accepted.count === 1 ? { ok: true, method: 'totp' } : { ok: false, reason: 'INVALID' };
    }

    if (typeof input.recoveryCode === 'string') {
      const normalised = normaliseRecoveryCode(input.recoveryCode);

      if (!normalised) {
        return { ok: false, reason: 'INVALID' };
      }

      const consumed = await tx.mfaRecoveryCode.updateMany({
        where: {
          userId,
          codeHash: this.crypto.hashRecoveryCode(userId, normalised),
          usedAt: null,
        },
        data: { usedAt: now },
      });

      if (consumed.count !== 1) {
        return { ok: false, reason: 'INVALID' };
      }

      await tx.mfaTotpFactor.update({
        where: { id: factor.id },
        data: { failedAttempts: 0, lockedUntil: null },
      });

      const remaining = await tx.mfaRecoveryCode.count({ where: { userId, usedAt: null } });

      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.UPDATE,
          resourceType: 'MFA_RECOVERY_CODES',
          resourceId: userId,
          metadata: { operation: 'mfa_recovery_code_used', remaining },
        },
        tx,
      );

      return { ok: true, method: 'recovery_code' };
    }

    return { ok: false, reason: 'INVALID' };
  }

  /**
   * Converts a verification result into the method used, or throws the
   * matching HTTP error after recording a failed attempt.
   */
  async settle(userId: string, result: SecondFactorResult): Promise<SecondFactorMethod> {
    if (result.ok) {
      return result.method;
    }

    if (result.reason === 'INVALID') {
      await this.recordFailure(userId);
    }

    throw this.failureException(result.reason);
  }

  failureException(reason: 'INVALID' | 'LOCKED' | 'NOT_ENROLLED'): HttpException {
    if (reason === 'LOCKED') {
      return new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: 'MFA_TEMPORARILY_LOCKED',
          message: 'Too many incorrect codes. Try again later.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (reason === 'NOT_ENROLLED') {
      return new BadRequestException('Multi-factor authentication is not enabled.');
    }

    return new UnauthorizedException({
      statusCode: HttpStatus.UNAUTHORIZED,
      error: 'MFA_CODE_INVALID',
      message: 'The verification code is not valid.',
    });
  }

  /** Atomic increment; reaching the limit sets the lock. */
  private async recordFailure(userId: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE "MfaTotpFactor"
      SET "failedAttempts" = "failedAttempts" + 1,
          "lockedUntil" = CASE
            WHEN "failedAttempts" + 1 >= ${MFA_MAX_FAILED_ATTEMPTS}
            THEN NOW() + make_interval(mins => ${MFA_LOCK_MINUTES})
            ELSE "lockedUntil"
          END,
          "updatedAt" = NOW()
      WHERE "userId" = ${userId} AND "enabledAt" IS NOT NULL
    `;
  }

  private async replaceRecoveryCodes(
    tx: Prisma.TransactionClient,
    userId: string,
    codes: string[],
  ): Promise<void> {
    await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
    await tx.mfaRecoveryCode.createMany({
      data: codes.map((code) => ({
        userId,
        codeHash: this.crypto.hashRecoveryCode(userId, normaliseRecoveryCode(code) as string),
      })),
    });
  }

  private async verifyPassword(userId: string, password: string): Promise<{ email: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, passwordHash: true },
    });

    const valid = user ? await argon2.verify(user.passwordHash, password).catch(() => false) : false;

    if (!user || !valid) {
      throw new UnauthorizedException({
        statusCode: HttpStatus.UNAUTHORIZED,
        error: 'PASSWORD_INVALID',
        message: 'The password is not correct.',
      });
    }

    return { email: user.email };
  }
}
