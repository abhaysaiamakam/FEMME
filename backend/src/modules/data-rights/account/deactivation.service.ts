import { createHash, randomBytes } from 'node:crypto';

import { BadRequestException, ConflictException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { runSerializable } from '../../../database/serializable-transaction.js';
import { AccountStatus, AuditAction, Prisma, SharePermissionStatus } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';
import { MfaService, type SecondFactorInput, type SecondFactorResult } from '../../authentication/mfa/mfa.service.js';
import { LOCKDOWN_SUSPENSION_REASON } from '../../authentication/recovery/account-lockdown.service.js';
import { EmailService } from '../../email/email.service.js';
import { IdentityConfirmationService } from '../export/identity-confirmation.service.js';

export const REACTIVATION_REQUESTED = {
  message: 'If a deactivated account exists for this email address, a reactivation link will be sent. Please check your inbox.',
} as const;
export const REACTIVATION_TTL_MINUTES = 30;
export const REACTIVATION_MAX_ATTEMPTS = 5;
export const DEACTIVATION_SUSPENSION_REASON = 'OWNER_DEACTIVATED';
const INVALID_LINK = 'Invalid or expired reactivation link.';

type Outcome = { kind: 'DONE' } | { kind: 'INVALID' } | { kind: 'FACTOR_FAILED'; userId: string; verified: SecondFactorResult };

/**
 * Pausing and resuming her account (M2.7 stage C; D15, IDN-081, IDN-103). Deactivation changes no health record and
 * moves nothing: sign-in is refused, sessions end and the shares she owns are suspended and marked, so that reactivation
 * restores those and no others. It is a state of its own, apart from a suspension by staff.
 */
@Injectable()
export class DeactivationService {
  private readonly logger = new Logger(DeactivationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly identity: IdentityConfirmationService,
    private readonly email: EmailService,
    private readonly mfa: MfaService,
  ) {}

  async deactivate(userId: string, password: string | undefined) {
    await this.identity.confirm(userId, password, 'account_deactivation', 'ACCOUNT');

    return runSerializable(
      this.prisma,
      async (tx) => {
        const now = new Date();
        const changed = await tx.user.updateMany({ where: { id: userId, status: AccountStatus.ACTIVE }, data: { status: AccountStatus.DEACTIVATED } });
        if (changed.count !== 1) {
          throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'ACCOUNT_NOT_ACTIVE', message: 'This account cannot be deactivated now.' });
        }
        // only the shares that were giving access are suspended here, and marked as ours to restore
        const shares = await tx.sharePermission.updateMany({
          where: { ownerId: userId, status: SharePermissionStatus.ACTIVE },
          data: { status: SharePermissionStatus.SUSPENDED, suspendedAt: now, suspensionReason: DEACTIVATION_SUSPENSION_REASON, suspendedByDeactivation: true },
        });
        const sessions = await this.endAccess(tx, userId, now);
        // IDN-104, D10: nothing waiting is sent later, even if she comes back before it was due
        await tx.notificationDelivery.updateMany({ where: { userId, status: 'SCHEDULED' }, data: { status: 'SUPPRESSED', failureCode: 'ACCOUNT_INACTIVE', nextAttemptAt: null } });
        await this.audit.record(
          { subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'ACCOUNT', resourceId: userId, metadata: { operation: 'account_deactivated', sharesSuspended: shares.count, sessionRowsRevoked: sessions } },
          tx,
        );
        return { deactivated: true, sharesSuspended: shares.count };
      },
      'The account could not be deactivated. Please retry.',
    );
  }

  /** Answers the same for every address, and never waits for the mail server. */
  async requestReactivation(emailInput: string): Promise<typeof REACTIVATION_REQUESTED> {
    const user = await this.prisma.user.findFirst({
      where: { email: emailInput.trim().toLowerCase(), status: AccountStatus.DEACTIVATED, emailVerifiedAt: { not: null }, deletedAt: null },
      select: { id: true, email: true },
    });
    if (user) {
      void this.issue(user.id, user.email).catch((error: unknown) => {
        this.logger.error({ msg: 'Reactivation email could not be issued', userId: user.id, error: error instanceof Error ? error.name : 'unknown' });
      });
    }
    return REACTIVATION_REQUESTED;
  }

  /**
   * Completes reactivation. As with a password reset, an account with a second factor needs it here too, so that control
   * of the mailbox alone cannot give her shares back. It does not sign her in.
   */
  async confirmReactivation(token: string, factor: SecondFactorInput): Promise<{ reactivated: true; sharesRestored: number }> {
    const tokenHash = this.hash(token);
    const found = await this.prisma.accountReactivationToken.findUnique({ where: { tokenHash } });
    if (!found || found.usedAt || found.expiresAt <= new Date()) throw new BadRequestException(INVALID_LINK);

    const mfaEnabled = await this.mfa.isEnabled(found.userId);
    if (mfaEnabled) {
      if (factor.code === undefined && factor.recoveryCode === undefined) {
        throw new UnauthorizedException({ statusCode: HttpStatus.UNAUTHORIZED, error: 'MFA_REQUIRED', message: 'Enter a code from your authenticator app or a recovery code.' });
      }
      // one attempt is reserved before the code is checked, so parallel guesses cannot exceed the limit
      const reserved = await this.prisma.accountReactivationToken.updateMany({
        where: { id: found.id, usedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: REACTIVATION_MAX_ATTEMPTS } },
        data: { attempts: { increment: 1 } },
      });
      if (reserved.count !== 1) throw new BadRequestException(INVALID_LINK);
    }

    let restored = 0;
    const outcome = await runSerializable<Outcome>(
      this.prisma,
      async (tx) => {
        const now = new Date();
        const current = await tx.accountReactivationToken.findUnique({ where: { tokenHash }, select: { id: true, userId: true, usedAt: true, expiresAt: true, user: { select: { status: true, deletedAt: true, lockedDownAt: true } } } });
        if (!current || current.usedAt || current.expiresAt <= now || current.user.status !== AccountStatus.DEACTIVATED || current.user.deletedAt) return { kind: 'INVALID' };
        const userId = current.userId;
        if ((await this.mfa.isEnabled(userId, tx)) !== mfaEnabled) return { kind: 'INVALID' };
        if (mfaEnabled) {
          const verified = await this.mfa.verifySecondFactor(tx, userId, factor);
          if (!verified.ok) return { kind: 'FACTOR_FAILED', userId, verified };
        }
        const consumed = await tx.accountReactivationToken.updateMany({ where: { id: current.id, usedAt: null }, data: { usedAt: now } });
        if (consumed.count !== 1) return { kind: 'INVALID' };

        await tx.user.update({ where: { id: userId }, data: { status: AccountStatus.ACTIVE } });
        // An account locked down while it was paused (by support, for a suspected compromise) gets no share back.
        const shares = await tx.sharePermission.updateMany({
          where: { ownerId: userId, status: SharePermissionStatus.SUSPENDED, suspendedByDeactivation: true },
          data: current.user.lockedDownAt
            ? { suspensionReason: LOCKDOWN_SUSPENSION_REASON, suspendedByDeactivation: false }
            : { status: SharePermissionStatus.ACTIVE, suspendedAt: null, suspensionReason: null, suspendedByDeactivation: false },
        });
        restored = current.user.lockedDownAt ? 0 : shares.count;
        await tx.accountReactivationToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
        // nothing that could have been started while it was paused carries over
        await this.endAccess(tx, userId, now);
        await this.audit.record(
          { subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'ACCOUNT', resourceId: userId, metadata: { operation: 'account_reactivated', sharesRestored: restored, secondFactor: mfaEnabled } },
          tx,
        );
        return { kind: 'DONE' };
      },
      'The account could not be reactivated. Please retry.',
    );

    if (outcome.kind === 'FACTOR_FAILED') {
      await this.mfa.settle(outcome.userId, outcome.verified);
      throw new BadRequestException(INVALID_LINK);
    }
    if (outcome.kind === 'INVALID') throw new BadRequestException(INVALID_LINK);
    return { reactivated: true, sharesRestored: restored };
  }

  private async issue(userId: string, email: string): Promise<void> {
    const raw = randomBytes(32).toString('base64url');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      // Only the newest link works.
      await tx.accountReactivationToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
      await tx.accountReactivationToken.create({ data: { userId, tokenHash: this.hash(raw), expiresAt: new Date(now.getTime() + REACTIVATION_TTL_MINUTES * 60_000) } });
    });
    await this.email.sendReactivationEmail(email, raw, REACTIVATION_TTL_MINUTES);
  }

  /** Ends sessions, pending sign-in challenges and password reset links. Returns how many session rows ended. */
  private async endAccess(tx: Prisma.TransactionClient, userId: string, now: Date): Promise<number> {
    const sessions = await tx.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
    await tx.mfaLoginChallenge.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: now } });
    await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
    return sessions.count;
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
