import { BadRequestException, Injectable } from '@nestjs/common';

import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { StaffPrincipal } from './staff-auth.guard.js';

export const AUDIT_SEARCH_MAX_WINDOW_DAYS = 92;
export const AUDIT_SEARCH_MAX_LIMIT = 100;

export interface AuditSearchFilters {
  from: Date;
  to: Date;
  actorId?: string;
  staffActorId?: string;
  resourceType?: string;
  resourceId?: string;
  action?: AuditAction;
  cursor?: string;
  limit?: number;
}

/**
 * Audit review (GOV-014, ADR-039). Bounded queries (time window, page size,
 * cursor). IP address and user agent are returned only with the
 * network-fields permission. Each search writes exactly one meta-audit row
 * with its filters and result count — never result content — so audit
 * reading cannot multiply audit rows.
 */
@Injectable()
export class AuditSearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async search(staff: StaffPrincipal, filters: AuditSearchFilters) {
    const windowMs = filters.to.getTime() - filters.from.getTime();

    if (!(windowMs > 0) || windowMs > AUDIT_SEARCH_MAX_WINDOW_DAYS * 24 * 3_600_000) {
      throw new BadRequestException(`from/to must span between 1 ms and ${AUDIT_SEARCH_MAX_WINDOW_DAYS} days.`);
    }

    const limit = Math.min(Math.max(filters.limit ?? 50, 1), AUDIT_SEARCH_MAX_LIMIT);
    const cursor = filters.cursor ? this.decodeCursor(filters.cursor) : undefined;
    const showNetwork = staff.permissions.has('AUDIT_VIEW_NETWORK');

    const where: Prisma.AuditEventWhereInput = {
      occurredAt: { gte: filters.from, lt: filters.to },
      ...(filters.actorId ? { actorId: filters.actorId } : {}),
      ...(filters.staffActorId ? { staffActorId: filters.staffActorId } : {}),
      ...(filters.resourceType ? { resourceType: filters.resourceType } : {}),
      ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
      ...(filters.action ? { action: filters.action } : {}),
      ...(cursor
        ? {
            OR: [
              { occurredAt: { lt: cursor.occurredAt } },
              { occurredAt: cursor.occurredAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };

    const rows = await this.prisma.auditEvent.findMany({
      where,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: {
        id: true,
        occurredAt: true,
        action: true,
        actorId: true,
        staffActorId: true,
        resourceType: true,
        resourceId: true,
        metadata: true,
        ipAddress: true,
        userAgent: true,
      },
    });

    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const nextCursor = rows.length > limit && last ? this.encodeCursor(last.occurredAt, last.id) : null;

    await this.auditService.record({
      subjectId: null,
      staffActorId: staff.staffId,
      action: AuditAction.READ,
      resourceType: 'AUDIT_LOG',
      metadata: {
        operation: 'audit_search',
        filters: {
          from: filters.from.toISOString(),
          to: filters.to.toISOString(),
          actorId: filters.actorId ?? null,
          staffActorId: filters.staffActorId ?? null,
          resourceType: filters.resourceType ?? null,
          resourceId: filters.resourceId ?? null,
          action: filters.action ?? null,
          paged: Boolean(cursor),
        },
        resultCount: page.length,
        networkFieldsShown: showNetwork,
      },
    });

    return {
      data: page.map((row) => ({
        ...row,
        ipAddress: showNetwork ? row.ipAddress : undefined,
        userAgent: showNetwork ? row.userAgent : undefined,
      })),
      nextCursor,
    };
  }

  private encodeCursor(occurredAt: Date, id: string): string {
    return Buffer.from(JSON.stringify([occurredAt.toISOString(), id])).toString('base64url');
  }

  private decodeCursor(cursor: string): { occurredAt: Date; id: string } {
    try {
      const [iso, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as [string, string];
      const occurredAt = new Date(iso);

      if (Number.isNaN(occurredAt.getTime()) || typeof id !== 'string' || id.length > 64) {
        throw new Error('bad cursor');
      }

      return { occurredAt, id };
    } catch {
      throw new BadRequestException('Invalid cursor');
    }
  }
}
