import {
  BadRequestException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'node:crypto';

import { AuditAction, StaffAccountStatus, type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { MfaCryptoService } from '../authentication/mfa/mfa-crypto.service.js';
import { generateTotpSecret, matchTotp, otpauthUri, base32Encode } from '../authentication/mfa/totp.js';
import { DUMMY_PASSWORD_HASH } from '../identity/dummy-password-hash.js';
import { PASSWORD_HASH_OPTIONS } from '../identity/password-hashing.js';
import { STAFF_SESSION_MINUTES, StaffTokenService } from './staff-token.service.js';

export const STAFF_INVITATION_TTL_HOURS = 72;
const ENROLMENT_TTL_MS = 15 * 60_000;
const MFA_MAX_FAILED_ATTEMPTS = 10;
const MFA_LOCK_MINUTES = 15;

/** One generic answer for every sign-in failure (no account, password, code or lock disclosure). */
const INVALID_SIGN_IN = 'Invalid staff credentials.';
const INVALID_INVITATION = 'Invalid or expired invitation.';

/** Associated-data domain that keeps staff TOTP secrets apart from patient ones. */
export const staffMfaDomain = (staffId: string) => `staff:${staffId}`;

export const hashStaffToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Only the newest invitation works; the raw token is returned for emailing only. */
/**
 * Issues a hashed, single-use invitation inside the caller's transaction and
 * returns the raw token for emailing only. Earlier unused invitations are
 * spent. Callers create or reset the staff account in the same transaction,
 * so an account never exists without a usable invitation (OPS-001); the email
 * is sent after commit, because delivery cannot be transactional.
 */
export async function issueStaffInvitation(tx: Prisma.TransactionClient, staffId: string): Promise<string> {
  const raw = randomBytes(32).toString('base64url');
  const now = new Date();

  await tx.staffInvitation.updateMany({ where: { staffId, usedAt: null }, data: { usedAt: now } });
  await tx.staffInvitation.create({
    data: {
      staffId,
      tokenHash: hashStaffToken(raw),
      expiresAt: new Date(now.getTime() + STAFF_INVITATION_TTL_HOURS * 3_600_000),
    },
  });

  return raw;
}

/**
 * Staff authentication (M1.4, ADR-036): invitation → password and TOTP
 * enrolment → sign-in with password and TOTP together. No session is ever
 * issued without a verified second factor.
 */
@Injectable()
export class StaffAuthService {
  private readonly logger = new Logger(StaffAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: MfaCryptoService,
    private readonly tokens: StaffTokenService,
    private readonly auditService: AuditService,
  ) {}

  /** Step 1: consume the invitation, set the password, start TOTP enrolment. */
  async acceptInvitation(token: string, password: string) {
    const passwordHash = await argon2.hash(password, PASSWORD_HASH_OPTIONS);
    const enrolmentToken = randomBytes(32).toString('base64url');
    const secret = generateTotpSecret();
    const now = new Date();

    const staff = await this.prisma.$transaction(async (tx) => {
      const invitation = await tx.staffInvitation.findUnique({
        where: { tokenHash: hashStaffToken(token) },
        include: { staff: true },
      });

      if (
        !invitation ||
        invitation.usedAt ||
        invitation.expiresAt <= now ||
        invitation.staff.status !== StaffAccountStatus.INVITED
      ) {
        throw new BadRequestException(INVALID_INVITATION);
      }

      const consumed = await tx.staffInvitation.updateMany({
        where: { id: invitation.id, usedAt: null },
        data: {
          usedAt: now,
          enrolmentTokenHash: hashStaffToken(enrolmentToken),
          enrolmentExpiresAt: new Date(now.getTime() + ENROLMENT_TTL_MS),
        },
      });

      if (consumed.count !== 1) {
        throw new BadRequestException(INVALID_INVITATION);
      }

      return tx.staffAccount.update({
        where: { id: invitation.staffId },
        data: {
          passwordHash,
          mfaSecretCiphertext: this.crypto.encryptSecret(secret, staffMfaDomain(invitation.staffId)),
          mfaEnabledAt: null,
          mfaLastUsedStep: null,
          mfaFailedAttempts: 0,
          mfaLockedUntil: null,
        },
      });
    });

    return {
      enrolmentToken,
      secret: base32Encode(secret),
      otpauthUri: otpauthUri(secret, staff.email, 'FEMME Staff'),
    };
  }

  /** Step 2: a valid code activates the account. Still no session: sign in next. */
  async confirmEnrolment(enrolmentToken: string, code: string): Promise<{ activated: true }> {
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const invitation = await tx.staffInvitation.findUnique({
        where: { enrolmentTokenHash: hashStaffToken(enrolmentToken) },
        include: { staff: true },
      });

      if (
        !invitation ||
        invitation.enrolmentCompletedAt ||
        !invitation.enrolmentExpiresAt ||
        invitation.enrolmentExpiresAt <= now ||
        invitation.staff.status !== StaffAccountStatus.INVITED ||
        !invitation.staff.mfaSecretCiphertext
      ) {
        throw new BadRequestException(INVALID_INVITATION);
      }

      const step = matchTotp(
        this.crypto.decryptSecret(invitation.staff.mfaSecretCiphertext, staffMfaDomain(invitation.staffId)),
        code,
        now.getTime(),
        null,
      );

      if (step === null) {
        throw new BadRequestException({
          statusCode: HttpStatus.BAD_REQUEST,
          error: 'MFA_CODE_INVALID',
          message: 'The verification code is not valid.',
        });
      }

      const completed = await tx.staffInvitation.updateMany({
        where: { id: invitation.id, enrolmentCompletedAt: null },
        data: { enrolmentCompletedAt: now },
      });

      if (completed.count !== 1) {
        throw new BadRequestException(INVALID_INVITATION);
      }

      await tx.staffAccount.update({
        where: { id: invitation.staffId },
        data: { status: StaffAccountStatus.ACTIVE, mfaEnabledAt: now, mfaLastUsedStep: step },
      });

      await this.auditService.record(
        {
          subjectId: null,
          staffActorId: invitation.staffId,
          action: AuditAction.UPDATE,
          resourceType: 'STAFF_ACCOUNT',
          resourceId: invitation.staffId,
          metadata: { operation: 'staff_enrolment_completed', factor: 'totp' },
        },
        tx,
      );
    });

    return { activated: true };
  }

  /** Password and TOTP together; any failure answers the same 401. */
  async login(
    emailInput: string,
    password: string,
    code: string,
    metadata: { ipAddress?: string; userAgent?: string },
  ): Promise<{ accessToken: string; expiresAt: Date }> {
    const email = emailInput.trim().toLowerCase();
    const staff = await this.prisma.staffAccount.findUnique({ where: { email } });

    // Equal argon2 work whether or not the account exists.
    const passwordValid = await argon2
      .verify(staff?.passwordHash ?? DUMMY_PASSWORD_HASH, password)
      .catch(() => false);

    if (!staff || !staff.passwordHash || !passwordValid) {
      if (staff) {
        await this.recordLoginFailure(staff.id, 'PASSWORD');
      }
      throw new UnauthorizedException(INVALID_SIGN_IN);
    }

    const now = new Date();

    if (
      staff.status !== StaffAccountStatus.ACTIVE ||
      !staff.mfaEnabledAt ||
      !staff.mfaSecretCiphertext ||
      (staff.mfaLockedUntil && staff.mfaLockedUntil > now)
    ) {
      await this.recordLoginFailure(staff.id, staff.status !== StaffAccountStatus.ACTIVE ? 'NOT_ACTIVE' : 'MFA_LOCKED_OR_MISSING');
      throw new UnauthorizedException(INVALID_SIGN_IN);
    }

    const step = matchTotp(
      this.crypto.decryptSecret(staff.mfaSecretCiphertext, staffMfaDomain(staff.id)),
      code,
      now.getTime(),
      staff.mfaLastUsedStep,
    );

    if (step === null) {
      await this.recordMfaFailure(staff.id);
      throw new UnauthorizedException(INVALID_SIGN_IN);
    }

    const session = await this.prisma.$transaction(async (tx) => {
      // Conditional update: a code (or an older one) cannot be replayed concurrently.
      const accepted = await tx.staffAccount.updateMany({
        where: {
          id: staff.id,
          status: StaffAccountStatus.ACTIVE,
          OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: step } }],
        },
        data: { mfaLastUsedStep: step, mfaFailedAttempts: 0, mfaLockedUntil: null, lastLoginAt: now },
      });

      if (accepted.count !== 1) {
        return null;
      }

      const created = await tx.staffSession.create({
        data: {
          staffId: staff.id,
          expiresAt: new Date(now.getTime() + STAFF_SESSION_MINUTES * 60_000),
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent?.slice(0, 200),
        },
      });

      await this.auditService.record(
        {
          subjectId: null,
          staffActorId: staff.id,
          action: AuditAction.LOGIN,
          resourceType: 'STAFF_SESSION',
          resourceId: created.id,
          metadata: { operation: 'staff_login', factor: 'totp' },
          ipAddress: metadata.ipAddress ?? null,
          userAgent: metadata.userAgent?.slice(0, 200) ?? null,
        },
        tx,
      );

      return created;
    });

    if (!session) {
      throw new UnauthorizedException(INVALID_SIGN_IN);
    }

    return { accessToken: await this.tokens.sign(staff.id, session.id), expiresAt: session.expiresAt };
  }

  async logout(staffId: string, sessionId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const revoked = await tx.staffSession.updateMany({
        where: { id: sessionId, staffId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      if (revoked.count === 1) {
        await this.auditService.record(
          {
            subjectId: null,
            staffActorId: staffId,
            action: AuditAction.LOGOUT,
            resourceType: 'STAFF_SESSION',
            resourceId: sessionId,
            metadata: { operation: 'staff_logout' },
          },
          tx,
        );
      }
    });
  }

  /** Consecutive wrong codes lock the staff factor (atomic). */
  private async recordMfaFailure(staffId: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE "StaffAccount"
      SET "mfaFailedAttempts" = "mfaFailedAttempts" + 1,
          "mfaLockedUntil" = CASE
            WHEN "mfaFailedAttempts" + 1 >= ${MFA_MAX_FAILED_ATTEMPTS}
            THEN NOW() + make_interval(mins => ${MFA_LOCK_MINUTES})
            ELSE "mfaLockedUntil"
          END,
          "updatedAt" = NOW()
      WHERE "id" = ${staffId}
    `;
    await this.recordLoginFailure(staffId, 'MFA_CODE');
  }

  private async recordLoginFailure(staffId: string, reason: string): Promise<void> {
    try {
      await this.auditService.record({
        subjectId: null,
        staffActorId: staffId,
        action: AuditAction.ACCESS_DENIED,
        resourceType: 'STAFF_SESSION',
        metadata: { operation: 'staff_login_failed', reason },
      });
    } catch {
      this.logger.error('Staff sign-in failure could not be audited.');
    }
  }
}
