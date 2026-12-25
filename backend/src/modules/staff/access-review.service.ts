import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';

import { AuditAction } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { StaffPrincipal } from './staff-auth.guard.js';

/** A quarterly review is overdue after this long without one (SEC-042). */
export const ACCESS_REVIEW_INTERVAL_DAYS = 92;

export interface AccessReviewFinding {
  staffId: string;
  decision: 'KEEP' | 'CHANGE' | 'REMOVE';
  note?: string;
}

/**
 * Periodic staff access review — mechanism and evidence only (SEC-042,
 * derived SEC-043). Performing the reviews on schedule is operational
 * (SEC-044, M6.3); recording one here does not claim that it happened on
 * time. The snapshot is computed by the server at submission and stored
 * with its SHA-256, so evidence cannot be edited (append-only trigger).
 */
@Injectable()
export class AccessReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async snapshot(periodStart: Date, periodEnd: Date) {
    const staff = await this.prisma.staffAccount.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        email: true,
        status: true,
        lastLoginAt: true,
        roles: { where: { revokedAt: null }, select: { role: true, grantedAt: true }, orderBy: { role: 'asc' } },
        _count: {
          select: {
            grantsRequested: { where: { requestedAt: { gte: periodStart, lt: periodEnd } } },
          },
        },
      },
    });

    return staff.map((entry) => ({
      staffId: entry.id,
      email: entry.email,
      status: entry.status,
      lastLoginAt: entry.lastLoginAt?.toISOString() ?? null,
      roles: entry.roles.map((role) => role.role),
      accessGrantsInPeriod: entry._count.grantsRequested,
    }));
  }

  async status() {
    const last = await this.prisma.staffAccessReview.findFirst({
      orderBy: { completedAt: 'desc' },
      select: { id: true, completedAt: true, periodStart: true, periodEnd: true, reviewerId: true },
    });
    const overdueAfter = last ? new Date(last.completedAt.getTime() + ACCESS_REVIEW_INTERVAL_DAYS * 24 * 3_600_000) : null;

    return {
      lastReview: last,
      overdue: !last || (overdueAfter !== null && overdueAfter < new Date()),
      nextDueBy: overdueAfter,
    };
  }

  async record(
    staff: StaffPrincipal,
    input: { periodStart: Date; periodEnd: Date; findings: AccessReviewFinding[]; notes?: string },
  ) {
    if (!(input.periodEnd > input.periodStart) || input.periodEnd > new Date()) {
      throw new BadRequestException('The review period must be in the past and end after it starts.');
    }

    const snapshot = await this.snapshot(input.periodStart, input.periodEnd);
    const covered = new Set(input.findings.map((finding) => finding.staffId));
    const missing = snapshot.filter((entry) => !covered.has(entry.staffId)).map((entry) => entry.staffId);
    const unknown = [...covered].filter((id) => !snapshot.some((entry) => entry.staffId === id));

    if (missing.length > 0 || unknown.length > 0 || covered.size !== input.findings.length) {
      throw new BadRequestException(
        'Findings must cover every staff account exactly once (missing: ' +
          missing.length + ', unknown: ' + unknown.length + ').',
      );
    }

    const serialised = JSON.stringify(snapshot);
    const snapshotSha256 = createHash('sha256').update(serialised).digest('hex');

    return this.prisma.$transaction(async (tx) => {
      const review = await tx.staffAccessReview.create({
        data: {
          reviewerId: staff.staffId,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          snapshot,
          snapshotSha256,
          findings: input.findings.map((finding) => ({ ...finding })),
          notes: input.notes ?? null,
        },
      });

      await this.auditService.record(
        {
          subjectId: null,
          staffActorId: staff.staffId,
          action: AuditAction.CREATE,
          resourceType: 'STAFF_ACCESS_REVIEW',
          resourceId: review.id,
          metadata: {
            operation: 'staff_access_review_recorded',
            snapshotSha256,
            staffReviewed: snapshot.length,
            removals: input.findings.filter((finding) => finding.decision === 'REMOVE').length,
          },
        },
        tx,
      );

      return review;
    });
  }
}
