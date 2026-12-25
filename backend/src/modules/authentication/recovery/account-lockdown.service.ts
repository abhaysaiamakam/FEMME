import { Injectable } from '@nestjs/common';

import { AuditAction, SharePermissionStatus } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { runSerializable } from '../../../database/serializable-transaction.js';
import { AuditService } from '../../audit/audit.service.js';
import { PasswordResetService } from './password-reset.service.js';

export interface LockdownResult {
  sessionsRevoked: number;
  sharesSuspended: number;
  pendingSharesRevoked: number;
}

export const LOCKDOWN_SUSPENSION_REASON = 'ACCOUNT_LOCKDOWN';

/**
 * Compromised-account lockdown (IDN-072). In one SERIALIZABLE transaction:
 * - marks the account locked (sign-in and refresh refuse it until a password
 *   reset completes);
 * - revokes every session, pending MFA sign-in challenge and reset link;
 * - suspends every ACTIVE share she owns and revokes PENDING ones. Share
 *   rows are locked first (FOR UPDATE), the same lock authorisation takes,
 *   so no read through a share can interleave (CON-024 pattern);
 * - writes one audit event with the counts.
 * Then a fresh reset link is emailed. Suspended shares are kept, not
 * deleted; resuming them is owner-controlled share management (CON-012).
 */
@Injectable()
export class AccountLockdownService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  /**
   * `initiatedBy` is set when support staff lock the account (GOV-002); the
   * audit row then names the staff member and reason instead of her.
   */
  async lockdown(
    userId: string,
    metadata: { ipAddress?: string; userAgent?: string },
    initiatedBy?: { staffId: string; reason: string },
  ): Promise<LockdownResult> {
    const { result, email } = await runSerializable(
      this.prisma,
      async (tx) => {
        const now = new Date();

        const user = await tx.user.update({
          where: { id: userId },
          data: { lockedDownAt: now },
          select: { email: true },
        });

        const liveFamilies = await tx.authSession.findMany({
          where: { userId, revokedAt: null, rotatedAt: null, expiresAt: { gt: now } },
          distinct: ['familyId'],
          select: { familyId: true },
        });

        const sessionRows = await tx.authSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });

        await tx.mfaLoginChallenge.updateMany({
          where: { userId, consumedAt: null },
          data: { consumedAt: now },
        });

        // An attacker may hold a reset link already: invalidate it.
        await tx.passwordResetToken.updateMany({
          where: { userId, usedAt: null },
          data: { usedAt: now },
        });

        await tx.$queryRaw`
          SELECT "id" FROM "SharePermission"
          WHERE "ownerId" = ${userId} AND "status" IN ('ACTIVE', 'PENDING')
          FOR UPDATE
        `;

        const suspended = await tx.sharePermission.updateMany({
          where: { ownerId: userId, status: SharePermissionStatus.ACTIVE },
          data: {
            status: SharePermissionStatus.SUSPENDED,
            suspendedAt: now,
            suspensionReason: LOCKDOWN_SUSPENSION_REASON,
          },
        });

        const pendingRevoked = await tx.sharePermission.updateMany({
          where: { ownerId: userId, status: SharePermissionStatus.PENDING },
          data: { status: SharePermissionStatus.REVOKED, revokedAt: now },
        });

        const counts: LockdownResult = {
          sessionsRevoked: liveFamilies.length,
          sharesSuspended: suspended.count,
          pendingSharesRevoked: pendingRevoked.count,
        };

        await this.auditService.record(
          {
            subjectId: userId,
            actorId: initiatedBy ? null : userId,
            staffActorId: initiatedBy?.staffId ?? null,
            action: AuditAction.REVOKE_ACCESS,
            resourceType: 'ACCOUNT',
            resourceId: userId,
            metadata: {
              operation: 'account_lockdown',
              initiatedBy: initiatedBy ? 'staff' : 'account_owner',
              ...(initiatedBy ? { staffReason: initiatedBy.reason } : {}),
              ...counts,
              sessionRowsRevoked: sessionRows.count,
            },
            ipAddress: metadata.ipAddress ?? null,
            userAgent: metadata.userAgent?.slice(0, 200) ?? null,
          },
          tx,
        );

        return { result: counts, email: user.email };
      },
      'Account lockdown could not be completed. Please retry.',
    );

    this.passwordReset.issueInBackground(userId, email);

    return result;
  }
}
