import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

/**
 * A user-facing "session" is a refresh-token family: every refresh rotates
 * to a new AuthSession row in the same family, and access tokens are bound
 * to the newest row. Revocation therefore always applies to whole families.
 *
 * Revocations run in SERIALIZABLE transactions: under READ COMMITTED a
 * refresh committing concurrently could insert a new row into the family
 * after the revoking UPDATE took its snapshot, leaving a live session.
 */
export interface SessionSummary {
  id: string;
  current: boolean;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date;
  userAgent: string | null;
}

const MAX_ATTEMPTS = 3;
const USER_AGENT_DISPLAY_LENGTH = 200;

@Injectable()
export class SessionManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  /** Active sessions (families) of the user, newest activity first. */
  async listSessions(
    userId: string,
    currentSessionId: string,
  ): Promise<SessionSummary[]> {
    const now = new Date();

    const [active, current] = await Promise.all([
      // Live rows: the newest row of each active family.
      this.prisma.authSession.findMany({
        where: {
          userId,
          revokedAt: null,
          rotatedAt: null,
          expiresAt: { gt: now },
        },
        select: {
          familyId: true,
          lastUsedAt: true,
          expiresAt: true,
          userAgent: true,
        },
      }),
      this.prisma.authSession.findUnique({
        where: { id: currentSessionId },
        select: { familyId: true },
      }),
    ]);

    if (active.length === 0) {
      return [];
    }

    // Family start = first row created in the family (sign-in time).
    const starts = await this.prisma.authSession.groupBy({
      by: ['familyId'],
      where: { userId, familyId: { in: active.map((row) => row.familyId) } },
      _min: { createdAt: true },
    });
    const startedAt = new Map(
      starts.map((row) => [row.familyId, row._min.createdAt]),
    );

    return active
      .map((row) => ({
        id: row.familyId,
        current: row.familyId === current?.familyId,
        createdAt: startedAt.get(row.familyId) ?? row.expiresAt,
        lastUsedAt: row.lastUsedAt,
        expiresAt: row.expiresAt,
        userAgent: row.userAgent
          ? row.userAgent.slice(0, USER_AGENT_DISPLAY_LENGTH)
          : null,
      }))
      .sort(
        (a, b) =>
          (b.lastUsedAt?.getTime() ?? 0) - (a.lastUsedAt?.getTime() ?? 0),
      );
  }

  /** Logout: revokes the family of the session the request is bound to. */
  async logout(userId: string, currentSessionId: string): Promise<void> {
    await this.serializable(async (tx) => {
      const session = await tx.authSession.findFirst({
        where: { id: currentSessionId, userId },
        select: { familyId: true },
      });

      if (!session) {
        return;
      }

      const revoked = await this.revokeFamilies(tx, userId, [session.familyId]);

      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.LOGOUT,
          resourceType: 'AUTH_SESSION',
          resourceId: session.familyId,
          metadata: { operation: 'logout', rowsRevoked: revoked },
        },
        tx,
      );
    });
  }

  /**
   * Revokes one session (family) owned by the user. Unknown or foreign IDs
   * return 404 without revealing whether they exist.
   * Returns whether the revoked session was the current one.
   */
  async revokeSession(
    userId: string,
    familyId: string,
    currentSessionId: string,
  ): Promise<{ wasCurrent: boolean }> {
    return this.serializable(async (tx) => {
      const [target, current] = await Promise.all([
        tx.authSession.findFirst({
          where: {
            userId,
            familyId,
            revokedAt: null,
            rotatedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { familyId: true },
        }),
        tx.authSession.findUnique({
          where: { id: currentSessionId },
          select: { familyId: true },
        }),
      ]);

      if (!target) {
        throw new NotFoundException('Session not found');
      }

      const revoked = await this.revokeFamilies(tx, userId, [familyId]);

      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.REVOKE_ACCESS,
          resourceType: 'AUTH_SESSION',
          resourceId: familyId,
          metadata: { operation: 'session_revoked', rowsRevoked: revoked },
        },
        tx,
      );

      return { wasCurrent: current?.familyId === familyId };
    });
  }

  /**
   * Revokes all of the user's sessions, optionally keeping the current one
   * ("sign out of other devices"). Returns the number of sessions revoked.
   */
  async revokeAll(
    userId: string,
    currentSessionId: string,
    options: { keepCurrent: boolean },
  ): Promise<{ sessionsRevoked: number }> {
    return this.serializable(async (tx) => {
      const current = await tx.authSession.findUnique({
        where: { id: currentSessionId },
        select: { familyId: true },
      });

      const keepFamily =
        options.keepCurrent && current ? current.familyId : undefined;
      const familyFilter = keepFamily ? { familyId: { not: keepFamily } } : {};

      // Sessions the user would see as active (for the response and audit).
      const liveFamilies = await tx.authSession.findMany({
        where: {
          userId,
          revokedAt: null,
          rotatedAt: null,
          expiresAt: { gt: new Date() },
          ...familyFilter,
        },
        distinct: ['familyId'],
        select: { familyId: true },
      });

      // Defence in depth: revoke every unrevoked row, including stale ones.
      const { count: revoked } = await tx.authSession.updateMany({
        where: { userId, revokedAt: null, ...familyFilter },
        data: { revokedAt: new Date() },
      });

      const familyIds = liveFamilies.map((row) => row.familyId);

      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.REVOKE_ACCESS,
          resourceType: 'AUTH_SESSION',
          resourceId: userId,
          metadata: {
            operation: options.keepCurrent
              ? 'other_sessions_revoked'
              : 'all_sessions_revoked',
            sessionsRevoked: familyIds.length,
            rowsRevoked: revoked,
          },
        },
        tx,
      );

      return { sessionsRevoked: familyIds.length };
    });
  }

  private async revokeFamilies(
    tx: Prisma.TransactionClient,
    userId: string,
    familyIds: string[],
  ): Promise<number> {
    if (familyIds.length === 0) {
      return 0;
    }

    const result = await tx.authSession.updateMany({
      where: { userId, familyId: { in: familyIds }, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    return result.count;
  }

  private async serializable<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.prisma.$transaction(operation, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        const conflict =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2034';

        if (!conflict) {
          throw error;
        }

        if (attempt >= MAX_ATTEMPTS) {
          throw new ServiceUnavailableException(
            'Session change could not be completed. Please retry.',
          );
        }
      }
    }
  }
}
