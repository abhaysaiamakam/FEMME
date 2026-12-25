import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { AccountStatus, AuditAction } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { runSerializable } from '../../database/serializable-transaction.js';
import { AuditService } from '../audit/audit.service.js';
import { AccountLockdownService } from '../authentication/recovery/account-lockdown.service.js';

/**
 * Support account administration (GOV-002, IDN-079). Exposes account and
 * security state only — never health records, profile health fields,
 * consent content or shares — and only these actions: suspend, reactivate,
 * lockdown, revoke sessions. There is deliberately no MFA or password reset
 * for patients here: that needs identity proofing (DD-005, IDN-073).
 */
@Injectable()
export class AccountSupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly lockdownService: AccountLockdownService,
  ) {}

  /** Exact-email lookup; no listing or search. */
  async lookup(staffId: string, emailInput: string) {
    const email = emailInput.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        status: true,
        emailVerifiedAt: true,
        createdAt: true,
        lastLoginAt: true,
        lockedDownAt: true,
        recoveryHoldUntil: true,
        deletedAt: true,
        mfaTotpFactor: { select: { enabledAt: true } },
      },
    });

    await this.auditService.record({
      subjectId: user?.id ?? null,
      staffActorId: staffId,
      action: AuditAction.READ,
      resourceType: 'ACCOUNT',
      resourceId: user?.id ?? null,
      metadata: { operation: 'support_account_lookup', found: Boolean(user) },
    });

    if (!user) {
      throw new NotFoundException('Account not found');
    }

    const activeSessions = await this.prisma.authSession.count({
      where: { userId: user.id, revokedAt: null, rotatedAt: null, expiresAt: { gt: new Date() } },
    });

    return {
      id: user.id,
      email: user.email,
      status: user.status,
      emailVerified: user.emailVerifiedAt !== null,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      lockedDown: user.lockedDownAt !== null,
      lockedDownAt: user.lockedDownAt,
      recoveryHoldActive: user.recoveryHoldUntil !== null && user.recoveryHoldUntil > new Date(),
      deleted: user.deletedAt !== null,
      mfaEnabled: Boolean(user.mfaTotpFactor?.enabledAt),
      activeSessions,
    };
  }

  async suspend(staffId: string, userId: string, reason: string) {
    return this.changeStatus(staffId, userId, reason, AccountStatus.ACTIVE, AccountStatus.SUSPENDED, 'support_account_suspended');
  }

  async reactivate(staffId: string, userId: string, reason: string) {
    return this.changeStatus(staffId, userId, reason, AccountStatus.SUSPENDED, AccountStatus.ACTIVE, 'support_account_reactivated');
  }

  async lockdown(staffId: string, userId: string, reason: string) {
    await this.requireUser(userId);
    const result = await this.lockdownService.lockdown(userId, {}, { staffId, reason });
    return { ...result, lockedDown: true };
  }

  async revokeSessions(staffId: string, userId: string, reason: string) {
    await this.requireUser(userId);

    return runSerializable(this.prisma, async (tx) => {
      const revoked = await tx.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });

      await this.auditService.record(
        {
          subjectId: userId,
          staffActorId: staffId,
          action: AuditAction.REVOKE_ACCESS,
          resourceType: 'ACCOUNT',
          resourceId: userId,
          metadata: { operation: 'support_sessions_revoked', reason, sessionRowsRevoked: revoked.count },
        },
        tx,
      );

      return { sessionRowsRevoked: revoked.count };
    });
  }

  private async changeStatus(
    staffId: string,
    userId: string,
    reason: string,
    from: AccountStatus,
    to: AccountStatus,
    operation: string,
  ) {
    return runSerializable(this.prisma, async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { status: true } });
      if (!user) throw new NotFoundException('Account not found');
      if (user.status !== from) {
        throw new ConflictException(`Only ${from} accounts can be changed to ${to}.`);
      }

      await tx.user.update({ where: { id: userId }, data: { status: to } });
      const sessions =
        to === AccountStatus.SUSPENDED
          ? await tx.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } })
          : { count: 0 };

      await this.auditService.record(
        {
          subjectId: userId,
          staffActorId: staffId,
          action: AuditAction.UPDATE,
          resourceType: 'ACCOUNT',
          resourceId: userId,
          metadata: { operation, reason, from, to, sessionRowsRevoked: sessions.count },
        },
        tx,
      );

      return { status: to };
    });
  }

  private async requireUser(userId: string): Promise<void> {
    if ((await this.prisma.user.count({ where: { id: userId } })) === 0) {
      throw new NotFoundException('Account not found');
    }
  }
}
