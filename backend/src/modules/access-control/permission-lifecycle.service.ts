
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  AuditAction,
  SharePermissionStatus,
} from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

@Injectable()
export class PermissionLifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Revokes a sharing permission owned by the requesting user.
   *
   * ownerId must come from the authenticated server-side identity,
   * never directly from an untrusted request body.
   *
   * Uses the same PostgreSQL row lock as AccessControlService.authorize.
   */
  async revokePermission(
    ownerId: string,
    permissionId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Verify ownership before locking the permission.
      const candidate = await tx.sharePermission.findFirst({
        where: {
          id: permissionId,
          ownerId,
        },
        select: {
          id: true,
        },
      });

      if (!candidate) {
        throw new NotFoundException(
          'Sharing permission not found',
        );
      }

      // Coordinate with concurrent authorization operations.
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "SharePermission"
        WHERE "id" = ${candidate.id}
        FOR UPDATE
      `;

      // Re-read after acquiring the lock.
      const current = await tx.sharePermission.findFirst({
        where: {
          id: permissionId,
          ownerId,
        },
      });

      if (!current) {
        throw new NotFoundException(
          'Sharing permission not found',
        );
      }

      // Already revoked: return the existing state without
      // generating another audit event.
      if (current.status === SharePermissionStatus.REVOKED) {
        if (!current.revokedAt) {
          throw new ConflictException(
            'Revoked permission is missing its revocation timestamp',
          );
        }

        return current;
      }

      if (current.revokedAt !== null) {
        throw new ConflictException(
          'Permission has an inconsistent revocation state',
        );
      }

      if (
        current.status !== SharePermissionStatus.PENDING &&
        current.status !== SharePermissionStatus.ACTIVE
      ) {
        throw new ConflictException(
          'Only pending or active permissions can be revoked',
        );
      }

      const now = new Date();

      const revokedPermission = await tx.sharePermission.update({
        where: {
          id: current.id,
        },
        data: {
          status: SharePermissionStatus.REVOKED,
          revokedAt: now,
        },
      });

      // The permission update and audit event are atomic.
      await this.auditService.record(
        {
          subjectId: ownerId,
          actorId: ownerId,
          action: AuditAction.REVOKE_ACCESS,
          resourceType: 'SHARE_PERMISSION',
          resourceId: current.id,
          metadata: {
            decision: 'REVOKED',
            previousStatus: current.status,
            recipientId: current.recipientId,
            ...(current.purposeKey
              ? { purposeKey: current.purposeKey }
              : {}),
            scopes: current.scopes,
          },
        },
        tx,
      );

      return revokedPermission;
    });
  }
}
