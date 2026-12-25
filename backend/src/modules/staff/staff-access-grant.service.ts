import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  AuditAction,
  Prisma,
  StaffAccessGrantKind,
  StaffAccessGrantStatus,
  type StaffAccessReviewOutcome,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { arePermissionScopes } from '../access-control/constants/permission-scopes.js';
import { AuditService } from '../audit/audit.service.js';
import { OutboxService } from '../outbox/outbox.service.js';
import type { StaffPrincipal } from './staff-auth.guard.js';

export const ORDINARY_MAX_MINUTES = 60;
export const EMERGENCY_MAX_MINUTES = 30;
/** An unapproved request goes stale after 24 hours. */
export const PENDING_APPROVAL_TTL_MS = 24 * 3_600_000;
/** A finished grant not reviewed within 7 days is overdue (GOV-019 weekly review). */
export const REVIEW_OVERDUE_MS = 7 * 24 * 3_600_000;
/** More emergency grants than this by one person in 24 hours is suspicious. */
export const EMERGENCY_REPEAT_THRESHOLD = 2;

const GRANT_VIEW = {
  id: true,
  kind: true,
  status: true,
  requestedById: true,
  subjectUserId: true,
  scopes: true,
  justification: true,
  durationMinutes: true,
  requestedAt: true,
  approvedById: true,
  approvedAt: true,
  rejectedAt: true,
  rejectReason: true,
  activatedAt: true,
  expiresAt: true,
  revokedById: true,
  revokedAt: true,
  revokeReason: true,
  accessCount: true,
  lastAccessAt: true,
  suspicionFlags: true,
  reviewedById: true,
  reviewedAt: true,
  reviewOutcome: true,
  reviewNotes: true,
} satisfies Prisma.StaffAccessGrantSelect;

export interface GrantRequestInput {
  subjectUserId: string;
  scopes: string[];
  justification: string;
  durationMinutes: number;
}

/**
 * Break-glass grant lifecycle (ADR-038). Two paths:
 * - ORDINARY: requested, then approved by a different staff member holding
 *   the approve permission; active for at most 60 minutes from approval.
 * - EMERGENCY: started by a holder of the emergency permission without
 *   waiting for anyone; active immediately for at most 30 minutes.
 * Every grant is revocable, read-only, and queued for independent review.
 * Authorisation of each read happens in AccessControlService.authorizeBreakGlass.
 */
@Injectable()
export class StaffAccessGrantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async request(staff: StaffPrincipal, input: GrantRequestInput) {
    this.validate(input, ORDINARY_MAX_MINUTES);
    await this.requireSubject(input.subjectUserId);

    return this.prisma.$transaction(async (tx) => {
      const grant = await tx.staffAccessGrant.create({
        data: {
          kind: StaffAccessGrantKind.ORDINARY,
          status: StaffAccessGrantStatus.PENDING_APPROVAL,
          requestedById: staff.staffId,
          subjectUserId: input.subjectUserId,
          scopes: input.scopes,
          justification: input.justification.trim(),
          durationMinutes: input.durationMinutes,
        },
        select: GRANT_VIEW,
      });

      await this.audit(tx, staff.staffId, grant, 'break_glass_requested');
      return grant;
    });
  }

  async startEmergency(staff: StaffPrincipal, input: GrantRequestInput) {
    this.validate(input, EMERGENCY_MAX_MINUTES);
    await this.requireSubject(input.subjectUserId);

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const recentEmergencies = await tx.staffAccessGrant.count({
        where: {
          requestedById: staff.staffId,
          kind: StaffAccessGrantKind.EMERGENCY,
          requestedAt: { gt: new Date(now.getTime() - 24 * 3_600_000) },
        },
      });

      const grant = await tx.staffAccessGrant.create({
        data: {
          kind: StaffAccessGrantKind.EMERGENCY,
          status: StaffAccessGrantStatus.ACTIVE,
          requestedById: staff.staffId,
          subjectUserId: input.subjectUserId,
          scopes: input.scopes,
          justification: input.justification.trim(),
          durationMinutes: input.durationMinutes,
          activatedAt: now,
          expiresAt: new Date(now.getTime() + input.durationMinutes * 60_000),
          suspicionFlags: recentEmergencies >= EMERGENCY_REPEAT_THRESHOLD ? ['REPEATED_EMERGENCY_ACCESS'] : [],
        },
        select: GRANT_VIEW,
      });

      await this.audit(tx, staff.staffId, grant, 'break_glass_emergency_started');
      await this.tellHer(tx, grant, now);
      return grant;
    });
  }

  async approve(staff: StaffPrincipal, grantId: string) {
    return this.prisma.$transaction(async (tx) => {
      const grant = await this.lockGrant(tx, grantId);

      if (grant.requestedById === staff.staffId) {
        throw this.separationOfDuties('You cannot approve your own access request.');
      }
      if (grant.kind !== StaffAccessGrantKind.ORDINARY || grant.status !== StaffAccessGrantStatus.PENDING_APPROVAL) {
        throw new ConflictException('Only pending ordinary requests can be approved.');
      }

      const now = new Date();
      if (now.getTime() - grant.requestedAt.getTime() > PENDING_APPROVAL_TTL_MS) {
        throw new ConflictException('This request is older than 24 hours; ask for a new one.');
      }

      const approved = await tx.staffAccessGrant.update({
        where: { id: grant.id },
        data: {
          status: StaffAccessGrantStatus.ACTIVE,
          approvedById: staff.staffId,
          approvedAt: now,
          activatedAt: now,
          expiresAt: new Date(now.getTime() + grant.durationMinutes * 60_000),
        },
        select: GRANT_VIEW,
      });

      await this.audit(tx, staff.staffId, approved, 'break_glass_approved');
      await this.tellHer(tx, approved, now);
      return approved;
    });
  }

  /**
   * NOT-014: she is told when access to her records starts. Written with the grant itself, so that the notice cannot be
   * lost, and delivered afterwards, so that a mail failure never touches the grant or its audit trail.
   */
  private async tellHer(tx: Prisma.TransactionClient, grant: { id: string; subjectUserId: string | null }, startedAt: Date): Promise<void> {
    if (!grant.subjectUserId) return;
    await this.outbox.enqueue(tx, { type: 'notification.staff-access', dedupeKey: grant.id, payload: { userId: grant.subjectUserId, subjectRef: grant.id, occurredAt: startedAt.toISOString() } });
  }

  async reject(staff: StaffPrincipal, grantId: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const grant = await this.lockGrant(tx, grantId);

      if (grant.requestedById === staff.staffId) {
        throw this.separationOfDuties('Withdraw your own request by revoking it.');
      }
      if (grant.status !== StaffAccessGrantStatus.PENDING_APPROVAL) {
        throw new ConflictException('Only pending requests can be rejected.');
      }

      const rejected = await tx.staffAccessGrant.update({
        where: { id: grant.id },
        data: { status: StaffAccessGrantStatus.REJECTED, rejectedAt: new Date(), rejectReason: reason },
        select: GRANT_VIEW,
      });

      await this.audit(tx, staff.staffId, rejected, 'break_glass_rejected', { reason });
      return rejected;
    });
  }

  /**
   * The requester may end their own grant; holders of the revoke permission
   * may end any. Takes the same row lock as authorizeBreakGlass, so it waits
   * for an in-flight read and every later read is denied.
   */
  async revoke(staff: StaffPrincipal, grantId: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const grant = await this.lockGrant(tx, grantId);

      if (grant.requestedById !== staff.staffId && !staff.permissions.has('BREAK_GLASS_REVOKE')) {
        throw new ForbiddenException('Only the requester or security staff can revoke this grant.');
      }
      if (grant.status !== StaffAccessGrantStatus.ACTIVE && grant.status !== StaffAccessGrantStatus.PENDING_APPROVAL) {
        throw new ConflictException('This grant is not open.');
      }

      const revoked = await tx.staffAccessGrant.update({
        where: { id: grant.id },
        data: {
          status: StaffAccessGrantStatus.REVOKED,
          revokedAt: new Date(),
          revokedById: staff.staffId,
          revokeReason: reason,
        },
        select: GRANT_VIEW,
      });

      await this.audit(tx, staff.staffId, revoked, 'break_glass_revoked', { reason });
      return revoked;
    });
  }

  /** Requesters see their own grants; reviewers and approvers see all. */
  async list(staff: StaffPrincipal, filter: { status?: StaffAccessGrantStatus } = {}) {
    const seesAll = ['BREAK_GLASS_APPROVE', 'BREAK_GLASS_REVIEW', 'BREAK_GLASS_REVOKE'].some((permission) =>
      staff.permissions.has(permission as never),
    );

    return this.prisma.staffAccessGrant.findMany({
      where: { ...(seesAll ? {} : { requestedById: staff.staffId }), ...(filter.status ? { status: filter.status } : {}) },
      select: GRANT_VIEW,
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
      take: 200,
    });
  }

  /**
   * Review queue: every grant that was active and has ended (expired or
   * revoked), not yet reviewed. Flags overdue reviews and suspicious usage,
   * including denied attempts counted from audit events.
   */
  async reviewQueue() {
    const now = new Date();
    const grants = await this.prisma.staffAccessGrant.findMany({
      where: {
        reviewedAt: null,
        activatedAt: { not: null },
        OR: [{ status: StaffAccessGrantStatus.REVOKED }, { expiresAt: { lte: now } }],
      },
      select: GRANT_VIEW,
      orderBy: [{ activatedAt: 'asc' }, { id: 'asc' }],
      take: 500,
    });

    const denials = grants.length
      ? await this.prisma.$queryRaw<Array<{ grantId: string; denied: bigint }>>`
          SELECT "metadata"->>'grantId' AS "grantId", COUNT(*) AS denied
          FROM "AuditEvent"
          WHERE "action" = 'ACCESS_DENIED' AND "metadata"->>'breakGlass' = 'true'
            AND "metadata"->>'grantId' IN (${Prisma.join(grants.map((grant) => grant.id))})
          GROUP BY 1
        `
      : [];
    const deniedByGrant = new Map(denials.map((row) => [row.grantId, Number(row.denied)]));

    return grants.map((grant) => {
      const endedAt = grant.revokedAt ?? grant.expiresAt ?? now;
      const deniedAttempts = deniedByGrant.get(grant.id) ?? 0;
      const flags = new Set(grant.suspicionFlags);

      if (deniedAttempts > 0) {
        flags.add('DENIED_ACCESS_ATTEMPTS');
      }

      return {
        ...grant,
        endedAt,
        deniedAttempts,
        suspicionFlags: [...flags],
        reviewOverdue: now.getTime() - endedAt.getTime() > REVIEW_OVERDUE_MS,
      };
    });
  }

  async review(staff: StaffPrincipal, grantId: string, outcome: StaffAccessReviewOutcome, notes: string) {
    return this.prisma.$transaction(async (tx) => {
      const grant = await this.lockGrant(tx, grantId);

      if (grant.requestedById === staff.staffId || grant.approvedById === staff.staffId) {
        throw this.separationOfDuties('Grants are reviewed by someone who neither requested nor approved them.');
      }
      if (grant.reviewedAt) {
        throw new ConflictException('This grant has already been reviewed.');
      }

      const ended =
        grant.activatedAt !== null &&
        (grant.status === StaffAccessGrantStatus.REVOKED || (grant.expiresAt !== null && grant.expiresAt <= new Date()));

      if (!ended) {
        throw new ConflictException('Only grants that were used and have ended can be reviewed.');
      }

      const reviewed = await tx.staffAccessGrant.update({
        where: { id: grant.id },
        data: { reviewedById: staff.staffId, reviewedAt: new Date(), reviewOutcome: outcome, reviewNotes: notes },
        select: GRANT_VIEW,
      });

      await this.audit(tx, staff.staffId, reviewed, 'break_glass_reviewed', { outcome });
      return reviewed;
    });
  }

  private validate(input: GrantRequestInput, maxMinutes: number): void {
    if (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 1 || input.durationMinutes > maxMinutes) {
      throw new BadRequestException(`durationMinutes must be between 1 and ${maxMinutes}.`);
    }
    if (!arePermissionScopes(input.scopes) || input.scopes.length === 0) {
      throw new BadRequestException('scopes must be registered permission scopes.');
    }
    if (input.justification.trim().length < 30) {
      throw new BadRequestException('justification must explain the need in at least 30 characters.');
    }
  }

  private async requireSubject(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { deletedAt: true } });

    if (!user || user.deletedAt) {
      throw new NotFoundException('Patient account not found');
    }
  }

  private async lockGrant(tx: Prisma.TransactionClient, grantId: string) {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "StaffAccessGrant" WHERE "id" = ${grantId} FOR UPDATE
    `;

    if (locked.length === 0) {
      throw new NotFoundException('Access grant not found');
    }

    return tx.staffAccessGrant.findUniqueOrThrow({ where: { id: grantId } });
  }

  private separationOfDuties(message: string): ForbiddenException {
    return new ForbiddenException({ statusCode: 403, error: 'SEPARATION_OF_DUTIES', message });
  }

  private async audit(
    tx: Prisma.TransactionClient,
    staffId: string,
    grant: { id: string; kind: string; status: string; subjectUserId: string | null; scopes: string[]; justification: string; expiresAt: Date | null },
    operation: string,
    extra: Prisma.InputJsonObject = {},
  ): Promise<void> {
    await this.auditService.record(
      {
        subjectId: grant.subjectUserId,
        staffActorId: staffId,
        action: AuditAction.UPDATE,
        resourceType: 'STAFF_ACCESS_GRANT',
        resourceId: grant.id,
        metadata: {
          operation,
          grantKind: grant.kind,
          status: grant.status,
          subjectUserId: grant.subjectUserId,
          scopes: grant.scopes,
          justification: grant.justification,
          expiresAt: grant.expiresAt?.toISOString() ?? null,
          ...extra,
        },
      },
      tx,
    );
  }
}
