import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { AuditAction, type ProfileLegacyData } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

/**
 * Unreviewed legacy profile data (M1.5, ADR-048): the only reader of
 * `ProfileLegacyData`. Owner-only: there is no shared or staff route, and the
 * owner is checked on every row. Never a health record: no provenance class,
 * never in the timeline, overview, completeness, AI or intelligence. Only
 * counts and states are audited; the content never is.
 */
@Injectable()
export class LegacyDataService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private view(row: ProfileLegacyData) {
    return {
      id: row.id,
      kind: 'LEGACY_UNREVIEWED' as const,
      informationClass: null,
      sourceColumn: row.sourceColumn,
      originalJson: row.originalJson,
      valueKind: row.valueKind,
      contentSha256: row.contentSha256,
      hashScheme: row.hashScheme,
      reviewState: row.reviewState,
      reviewedAt: row.reviewedAt,
      createdAt: row.createdAt,
    };
  }

  async listMine(userId: string) {
    const rows = await this.prisma.profileLegacyData.findMany({
      where: { userId },
      orderBy: { sourceColumn: 'asc' },
    });
    return rows.map((row) => this.view(row));
  }

  private async lockOwned(tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0], userId: string, id: string) {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "ProfileLegacyData" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new NotFoundException('Legacy profile data not found');
    }
  }

  async review(userId: string, id: string, reviewState: 'REVIEWED' | 'DISMISSED') {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOwned(tx, userId, id);
      const current = await tx.profileLegacyData.findUniqueOrThrow({ where: { id }, select: { reviewState: true } });
      if (current.reviewState !== 'UNREVIEWED') {
        // The review state moves forward once (database guard); never overwritten.
        throw new ConflictException('This legacy data has already been reviewed');
      }
      const row = await tx.profileLegacyData.update({
        where: { id },
        data: { reviewState, reviewedAt: new Date() },
      });
      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.UPDATE,
          resourceType: 'PROFILE_LEGACY_DATA',
          resourceId: id,
          metadata: { operation: 'legacy_profile_data_reviewed', reviewState },
        },
        tx,
      );
      return this.view(row);
    });
  }

  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOwned(tx, userId, id);
      await tx.profileLegacyData.delete({ where: { id } });
      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.DELETE,
          resourceType: 'PROFILE_LEGACY_DATA',
          resourceId: id,
          metadata: { operation: 'legacy_profile_data_deleted' },
        },
        tx,
      );
      return { id, deleted: true };
    });
  }
}
