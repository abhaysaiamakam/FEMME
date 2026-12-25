
import {
  HttpStatus,
  Injectable,
  UnauthorizedException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';

import {
  createHash,
  randomBytes,
} from 'node:crypto';

import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { LoginDto } from '../identity/dto/login.dto.js';
import { DUMMY_PASSWORD_HASH } from '../identity/dummy-password-hash.js';
import { SignInRecorderService } from './sign-in-recorder.service.js';
import { MfaService, type SecondFactorInput } from './mfa/mfa.service.js';

interface SessionMetadata {
  userAgent?: string;
  ipAddress?: string;
}

export interface SessionLoginResult {
  mfaRequired: false;
  accessToken: string;
  refreshToken: string;
  user: { id: string; email: string; status: string };
}

/** Password accepted; a second factor is needed (IDN-037, IDN-070). */
export interface MfaChallengeResult {
  mfaRequired: true;
  mfaToken: string;
  expiresAt: Date;
}

export type LoginResult = SessionLoginResult | MfaChallengeResult;

/** Sign-in challenges live 5 minutes and allow 5 code attempts. */
const MFA_CHALLENGE_TTL_MS = 5 * 60_000;
export const MFA_CHALLENGE_MAX_ATTEMPTS = 5;

const ACCOUNT_LOCKED = {
  statusCode: HttpStatus.UNAUTHORIZED,
  error: 'PASSWORD_RESET_REQUIRED',
  message: 'This account is locked for your protection. Reset your password to continue.',
} as const;

const INVALID_CHALLENGE = 'Sign-in challenge is invalid or expired. Please sign in again.';

interface RotationResult {
  userId: string;
  email: string;
  sessionId: string;
  refreshToken: string;
}

type RotationOutcome =
  | { status: 'SUCCESS'; result: RotationResult }
  | { status: 'INVALID' }
  | { status: 'REUSED' }
  | { status: 'EXPIRED' }
  | { status: 'INACTIVE' };

class RefreshRaceError extends Error {
  constructor() {
    super('Refresh token was concurrently modified');
    this.name = 'RefreshRaceError';
  }
}

@Injectable()
export class AuthenticationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly mfa?: MfaService,
    /** Optional so that unit tests of sign-in need no audit or outbox; the module always provides it. */
    private readonly signIns?: SignInRecorderService,
  ) {}

  private hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private getRefreshTtlDays(): number {
    const days = Number(
      this.config.get('AUTH_REFRESH_TTL_DAYS', '30'),
    );

    if (!Number.isInteger(days) || days < 1 || days > 90) {
      throw new Error('Invalid AUTH_REFRESH_TTL_DAYS configuration');
    }

    return days;
  }

  private createRefreshExpiry(): Date {
    return new Date(
      Date.now() + this.getRefreshTtlDays() * 24 * 60 * 60 * 1000,
    );
  }

  // ============================================================
  // LOGIN
  // ============================================================

  async login(
    dto: LoginDto,
    metadata: SessionMetadata,
  ): Promise<LoginResult> {
    const email = dto.email.trim().toLowerCase();

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { mfaTotpFactor: { select: { enabledAt: true } } },
    });

    if (!user) {
      // Spend the same argon2 work as a real verification so that response
      // timing does not reveal whether the account exists (SEC-010).
      try {
        await argon2.verify(DUMMY_PASSWORD_HASH, dto.password);
      } catch {
        // The result is irrelevant; only the time spent matters.
      }
      throw new UnauthorizedException('Invalid email or password');
    }

    const passwordValid = await argon2.verify(
      user.passwordHash,
      dto.password,
    );

    // A deactivated account (M2.7, D15) answers exactly as a wrong password does.
    if (!passwordValid || user.status === 'DEACTIVATED') {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (
      user.status !== 'ACTIVE' ||
      !user.emailVerifiedAt ||
      user.deletedAt
    ) {
      throw new UnauthorizedException(
        'Account is not eligible for authentication',
      );
    }

    if (user.lockedDownAt) {
      throw new UnauthorizedException(ACCOUNT_LOCKED);
    }

    if (user.mfaTotpFactor?.enabledAt) {
      return this.createMfaChallenge(user.id, metadata);
    }

    return this.startSession(user, metadata, null);
  }

  /**
   * Second step of sign-in for MFA-enrolled accounts. A challenge allows
   * MFA_CHALLENGE_MAX_ATTEMPTS code attempts; each attempt is reserved
   * atomically before verification, so parallel guesses cannot exceed it.
   */
  async completeMfaLogin(
    mfaToken: string,
    factor: SecondFactorInput,
    metadata: SessionMetadata,
  ): Promise<SessionLoginResult> {
    const mfa = this.requireMfa();
    const tokenHash = this.hashRefreshToken(mfaToken);
    const now = new Date();

    const reserved = await this.prisma.mfaLoginChallenge.updateMany({
      where: {
        tokenHash,
        consumedAt: null,
        expiresAt: { gt: now },
        attempts: { lt: MFA_CHALLENGE_MAX_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
    });

    if (reserved.count !== 1) {
      throw new UnauthorizedException(INVALID_CHALLENGE);
    }

    const outcome = await this.prisma.$transaction(async (tx) => {
      const challenge = await tx.mfaLoginChallenge.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          userId: true,
          user: {
            select: {
              id: true,
              email: true,
              status: true,
              emailVerifiedAt: true,
              deletedAt: true,
              lockedDownAt: true,
            },
          },
        },
      });

      if (!challenge) {
        return { kind: 'INVALID' as const };
      }

      const { user } = challenge;

      if (
        user.status !== 'ACTIVE' ||
        !user.emailVerifiedAt ||
        user.deletedAt ||
        user.lockedDownAt
      ) {
        return { kind: 'INVALID' as const };
      }

      const verified = await mfa.verifySecondFactor(tx, user.id, factor);

      if (!verified.ok) {
        return { kind: 'FACTOR_FAILED' as const, userId: user.id, verified };
      }

      const consumed = await tx.mfaLoginChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null, expiresAt: { gt: new Date() } },
        data: { consumedAt: new Date() },
      });

      if (consumed.count !== 1) {
        // Concurrent completion of the same challenge: roll back the
        // factor use as well.
        throw new UnauthorizedException(INVALID_CHALLENGE);
      }

      const session = await this.createSessionRows(tx, user.id, metadata, new Date());

      return { kind: 'SUCCESS' as const, user, session };
    });

    if (outcome.kind === 'INVALID') {
      throw new UnauthorizedException(INVALID_CHALLENGE);
    }

    if (outcome.kind === 'FACTOR_FAILED') {
      if (!outcome.verified.ok && outcome.verified.reason !== 'NOT_ENROLLED') {
        // Records the failure; throws 401 MFA_CODE_INVALID or 429 when locked.
        await mfa.settle(outcome.userId, outcome.verified);
      }

      throw new UnauthorizedException(INVALID_CHALLENGE);
    }

    return this.signSession(outcome.user, outcome.session);
  }

  private requireMfa(): MfaService {
    if (!this.mfa) {
      throw new ServiceUnavailableException('Multi-factor authentication is unavailable.');
    }

    return this.mfa;
  }

  /**
   * A session for someone already proven to own the account by another route
   * (Sign in with Google): the lock and second-factor rules still apply.
   */
  async openSession(
    user: { id: string; email: string; status: string; lockedDownAt: Date | null; mfaTotpFactor: { enabledAt: Date | null } | null },
    metadata: SessionMetadata,
  ): Promise<LoginResult> {
    if (user.lockedDownAt) throw new UnauthorizedException(ACCOUNT_LOCKED);
    if (user.mfaTotpFactor?.enabledAt) return this.createMfaChallenge(user.id, metadata);
    return this.startSession(user, metadata, null);
  }

  private async createMfaChallenge(
    userId: string,
    metadata: SessionMetadata,
  ): Promise<MfaChallengeResult> {
    const mfaToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + MFA_CHALLENGE_TTL_MS);

    await this.prisma.mfaLoginChallenge.create({
      data: {
        userId,
        tokenHash: this.hashRefreshToken(mfaToken),
        expiresAt,
        userAgent: metadata.userAgent,
        ipAddress: metadata.ipAddress,
      },
    });

    return { mfaRequired: true, mfaToken, expiresAt };
  }

  private async startSession(
    user: { id: string; email: string; status: string },
    metadata: SessionMetadata,
    mfaVerifiedAt: Date | null,
  ): Promise<SessionLoginResult> {
    // Create the session and update last login atomically.
    const authSession = await this.prisma.$transaction((tx) =>
      this.createSessionRows(tx, user.id, metadata, mfaVerifiedAt),
    );

    return this.signSession(user, authSession);
  }

  private async createSessionRows(
    tx: Prisma.TransactionClient,
    userId: string,
    metadata: SessionMetadata,
    mfaVerifiedAt: Date | null,
  ): Promise<{ id: string; refreshToken: string }> {
    const refreshToken = randomBytes(48).toString('base64url');
    const familyId = randomBytes(24).toString('hex');

    const session = await tx.authSession.create({
      data: {
        userId,
        familyId,
        refreshTokenHash: this.hashRefreshToken(refreshToken),
        expiresAt: this.createRefreshExpiry(),
        userAgent: metadata.userAgent,
        ipAddress: metadata.ipAddress,
        lastUsedAt: new Date(),
        ...(mfaVerifiedAt ? { mfaVerifiedAt } : {}),
      },
    });

    // before the last sign-in time moves: the recorder needs to know whether there was one
    await this.signIns?.record(tx, { userId, sessionFamilyId: familyId, userAgent: metadata.userAgent, ipAddress: metadata.ipAddress });

    await tx.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });

    return { id: session.id, refreshToken };
  }

  private async signSession(
    user: { id: string; email: string; status: string },
    session: { id: string; refreshToken: string },
  ): Promise<SessionLoginResult> {
    // Bind the access token to the newly created session.
    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      email: user.email,
      sid: session.id,
    });

    return {
      mfaRequired: false,
      accessToken,
      refreshToken: session.refreshToken,
      user: {
        id: user.id,
        email: user.email,
        status: user.status,
      },
    };
  }

  // ============================================================
  // REFRESH TOKEN ROTATION
  // ============================================================

  async refresh(
    rawRefreshToken: string,
    metadata: SessionMetadata,
  ) {
    if (
      typeof rawRefreshToken !== 'string' ||
      !/^[A-Za-z0-9_-]{64}$/.test(rawRefreshToken)
    ) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const oldHash = this.hashRefreshToken(rawRefreshToken);

    const maxAttempts = 3;
    let outcome: RotationOutcome | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const newRefreshToken = randomBytes(48).toString('base64url');
      const newHash = this.hashRefreshToken(newRefreshToken);

      try {
        outcome = await this.prisma.$transaction(
          async (tx): Promise<RotationOutcome> => {
            const oldSession = await tx.authSession.findUnique({
              where: { refreshTokenHash: oldHash },
            });

            if (!oldSession) {
              return { status: 'INVALID' };
            }

            const now = new Date();

            // A previously rotated token must never be reused.
            if (oldSession.rotatedAt) {
              await tx.authSession.updateMany({
                where: {
                  familyId: oldSession.familyId,
                  revokedAt: null,
                },
                data: { revokedAt: now },
              });

              return { status: 'REUSED' };
            }

            // Explicitly revoked tokens cannot be refreshed.
            if (oldSession.revokedAt) {
              return { status: 'INVALID' };
            }

            // Expired tokens cannot be refreshed.
            if (oldSession.expiresAt <= now) {
              await tx.authSession.updateMany({
                where: {
                  id: oldSession.id,
                  revokedAt: null,
                },
                data: { revokedAt: now },
              });

              return { status: 'EXPIRED' };
            }

            const user = await tx.user.findUnique({
              where: { id: oldSession.userId },
              select: {
                id: true,
                email: true,
                status: true,
                emailVerifiedAt: true,
                deletedAt: true,
                lockedDownAt: true,
              },
            });

            if (
              !user ||
              user.status !== 'ACTIVE' ||
              !user.emailVerifiedAt ||
              user.deletedAt ||
              user.lockedDownAt
            ) {
              await tx.authSession.updateMany({
                where: {
                  familyId: oldSession.familyId,
                  revokedAt: null,
                },
                data: { revokedAt: now },
              });

              return { status: 'INACTIVE' };
            }

            // Create the replacement session.
            const newSession = await tx.authSession.create({
              data: {
                userId: user.id,
                familyId: oldSession.familyId,
                refreshTokenHash: newHash,
                expiresAt: this.createRefreshExpiry(),
                userAgent: metadata.userAgent,
                ipAddress: metadata.ipAddress,
                lastUsedAt: now,
                // Step-up state belongs to the session family.
                mfaVerifiedAt: oldSession.mfaVerifiedAt ?? null,
              },
            });

            // Consume the old token exactly once.
            const updated = await tx.authSession.updateMany({
              where: {
                id: oldSession.id,
                rotatedAt: null,
                revokedAt: null,
                expiresAt: { gt: now },
              },
              data: {
                rotatedAt: now,
                lastUsedAt: now,
                replacedBySessionId: newSession.id,
              },
            });

            if (updated.count !== 1) {
              throw new RefreshRaceError();
            }

            return {
              status: 'SUCCESS',
              result: {
                userId: user.id,
                email: user.email,
                sessionId: newSession.id,
                refreshToken: newRefreshToken,
              },
            };
          },
          {
            isolationLevel:
              Prisma.TransactionIsolationLevel.Serializable,
          },
        );

        break;
      } catch (error) {
        const isSerializationConflict =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2034';

        const isRefreshRace = error instanceof RefreshRaceError;

        if (
          (isSerializationConflict || isRefreshRace) &&
          attempt < maxAttempts
        ) {
          continue;
        }

        if (isSerializationConflict || isRefreshRace) {
          throw new ServiceUnavailableException(
            'Session refresh could not be completed. Please retry.',
          );
        }

        throw error;
      }
    }

    // ==========================================================
    // HANDLE ROTATION OUTCOME
    // ==========================================================

    if (!outcome || outcome.status === 'INVALID') {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (outcome.status === 'REUSED') {
      throw new UnauthorizedException(
        'Session reuse detected. Please log in again.',
      );
    }

    if (outcome.status === 'EXPIRED') {
      throw new UnauthorizedException('Refresh token expired');
    }

    if (outcome.status === 'INACTIVE') {
      throw new UnauthorizedException(
        'Account is not eligible for authentication',
      );
    }

    // Bind the replacement access token to the new session.
    const accessToken = await this.jwtService.signAsync({
      sub: outcome.result.userId,
      email: outcome.result.email,
      sid: outcome.result.sessionId,
    });

    return {
      accessToken,
      refreshToken: outcome.result.refreshToken,
    };
  }
}
