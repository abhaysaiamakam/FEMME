import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import { AuditAction, Prisma, StaffAccountStatus, StaffRole } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { runSerializable } from '../../database/serializable-transaction.js';
import { AuditService } from '../audit/audit.service.js';
import { EmailService } from '../email/email.service.js';
import { lockStaffAdministration } from './staff-locks.js';
import { STAFF_INVITATION_TTL_HOURS, issueStaffInvitation } from './staff-auth.service.js';

const STAFF_SUMMARY = {
  id: true,
  email: true,
  displayName: true,
  status: true,
  mfaEnabledAt: true,
  lastLoginAt: true,
  createdAt: true,
  disabledAt: true,
  roles: { where: { revokedAt: null }, select: { role: true, grantedAt: true, grantedById: true } },
} satisfies Prisma.StaffAccountSelect;

/**
 * Staff administration (ADR-037): invitations, role grants and revocations,
 * disabling and re-invitation. Never on oneself; never removing the last
 * active administrator; serialised per account; every change audited.
 */
@Injectable()
export class StaffAdminService {
  private readonly logger = new Logger(StaffAdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly email: EmailService,
  ) {}

  list() {
    return this.prisma.staffAccount.findMany({ select: STAFF_SUMMARY, orderBy: { createdAt: 'asc' } });
  }

  async invite(actorId: string, input: { email: string; displayName: string; roles: StaffRole[]; reason: string }) {
    const email = input.email.trim().toLowerCase();

    let created;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const staff = await tx.staffAccount.create({
          data: { email, displayName: input.displayName.trim(), invitedById: actorId },
        });

        for (const role of input.roles) {
          await tx.staffRoleAssignment.create({
            data: { staffId: staff.id, role, grantedById: actorId, reason: input.reason },
          });
        }

        await this.auditService.record(
          {
            subjectId: null,
            staffActorId: actorId,
            action: AuditAction.CREATE,
            resourceType: 'STAFF_ACCOUNT',
            resourceId: staff.id,
            metadata: { operation: 'staff_invited', roles: input.roles, reason: input.reason },
          },
          tx,
        );

        // Same transaction: no account without a usable invitation (OPS-001).
        const token = await issueStaffInvitation(tx, staff.id);
        return { staff, token };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A staff account with this email already exists.');
      }
      throw error;
    }

    await this.email.sendStaffInvitationEmail(created.staff.email, created.token, STAFF_INVITATION_TTL_HOURS);
    return this.prisma.staffAccount.findUniqueOrThrow({ where: { id: created.staff.id }, select: STAFF_SUMMARY });
  }

  async grantRole(actorId: string, staffId: string, role: StaffRole, reason: string) {
    this.refuseSelf(actorId, staffId);

    return runSerializable(this.prisma, async (tx) => {
      await lockStaffAdministration(tx, staffId, role === StaffRole.ADMIN);

      const staff = await tx.staffAccount.findUnique({ where: { id: staffId }, select: { status: true } });
      if (!staff) throw new NotFoundException('Staff account not found');
      if (staff.status === StaffAccountStatus.DISABLED) {
        throw new ConflictException('Roles cannot be granted to a disabled staff account.');
      }

      const existing = await tx.staffRoleAssignment.findFirst({ where: { staffId, role, revokedAt: null } });
      if (existing) throw new ConflictException(`The staff member already holds ${role}.`);

      const assignment = await tx.staffRoleAssignment.create({ data: { staffId, role, grantedById: actorId, reason } });

      await this.auditService.record(
        {
          subjectId: null,
          staffActorId: actorId,
          action: AuditAction.UPDATE,
          resourceType: 'STAFF_ROLE',
          resourceId: assignment.id,
          metadata: { operation: 'staff_role_granted', staffId, role, reason },
        },
        tx,
      );

      return assignment;
    });
  }

  async revokeRole(actorId: string, staffId: string, role: StaffRole, reason: string) {
    this.refuseSelf(actorId, staffId);

    return runSerializable(this.prisma, async (tx) => {
      await lockStaffAdministration(tx, staffId, role === StaffRole.ADMIN);

      const assignment = await tx.staffRoleAssignment.findFirst({ where: { staffId, role, revokedAt: null } });
      if (!assignment) throw new NotFoundException('Active role assignment not found');

      if (role === StaffRole.ADMIN) {
        await this.refuseLastAdmin(tx, staffId);
      }

      const revoked = await tx.staffRoleAssignment.update({
        where: { id: assignment.id },
        data: { revokedAt: new Date(), revokedById: actorId, revokeReason: reason },
      });

      await this.auditService.record(
        {
          subjectId: null,
          staffActorId: actorId,
          action: AuditAction.REVOKE_ACCESS,
          resourceType: 'STAFF_ROLE',
          resourceId: assignment.id,
          metadata: { operation: 'staff_role_revoked', staffId, role, reason },
        },
        tx,
      );

      return revoked;
    });
  }

  /** Disables the account, ends its sessions and revokes its open access grants. */
  async disable(actorId: string, staffId: string, reason: string) {
    this.refuseSelf(actorId, staffId);

    return runSerializable(this.prisma, async (tx) => {
      await lockStaffAdministration(tx, staffId, true);

      const staff = await tx.staffAccount.findUnique({ where: { id: staffId }, select: { status: true } });
      if (!staff) throw new NotFoundException('Staff account not found');
      if (staff.status === StaffAccountStatus.DISABLED) return { disabled: true };

      await this.refuseLastAdmin(tx, staffId);

      const now = new Date();
      await tx.staffAccount.update({
        where: { id: staffId },
        data: { status: StaffAccountStatus.DISABLED, disabledAt: now, disabledById: actorId },
      });
      const sessions = await tx.staffSession.updateMany({ where: { staffId, revokedAt: null }, data: { revokedAt: now } });
      const grants = await tx.staffAccessGrant.updateMany({
        where: { requestedById: staffId, status: { in: ['PENDING_APPROVAL', 'ACTIVE'] } },
        data: { status: 'REVOKED', revokedAt: now, revokedById: actorId, revokeReason: `Staff account disabled: ${reason}` },
      });

      await this.auditService.record(
        {
          subjectId: null,
          staffActorId: actorId,
          action: AuditAction.UPDATE,
          resourceType: 'STAFF_ACCOUNT',
          resourceId: staffId,
          metadata: {
            operation: 'staff_disabled',
            reason,
            sessionsRevoked: sessions.count,
            grantsRevoked: grants.count,
          },
        },
        tx,
      );

      return { disabled: true };
    });
  }

  /**
   * Lost authenticator or password: credentials and sessions are cleared and
   * a new invitation is emailed to the staff address on record (ADR-036).
   */
  async reinvite(actorId: string, staffId: string, reason: string) {
    this.refuseSelf(actorId, staffId);

    const staff = await runSerializable(this.prisma, async (tx) => {
      await lockStaffAdministration(tx, staffId, false);

      const current = await tx.staffAccount.findUnique({ where: { id: staffId }, select: { email: true, status: true } });
      if (!current) throw new NotFoundException('Staff account not found');
      if (current.status === StaffAccountStatus.DISABLED) {
        throw new ConflictException('A disabled staff account cannot be re-invited.');
      }

      const now = new Date();
      await tx.staffAccount.update({
        where: { id: staffId },
        data: {
          status: StaffAccountStatus.INVITED,
          passwordHash: null,
          mfaSecretCiphertext: null,
          mfaEnabledAt: null,
          mfaLastUsedStep: null,
          mfaFailedAttempts: 0,
          mfaLockedUntil: null,
        },
      });
      await tx.staffSession.updateMany({ where: { staffId, revokedAt: null }, data: { revokedAt: now } });

      await this.auditService.record(
        {
          subjectId: null,
          staffActorId: actorId,
          action: AuditAction.UPDATE,
          resourceType: 'STAFF_ACCOUNT',
          resourceId: staffId,
          metadata: { operation: 'staff_reinvited', reason },
        },
        tx,
      );

      // Same transaction: a reset account always has a usable invitation (OPS-001).
      const token = await issueStaffInvitation(tx, staffId);
      return { email: current.email, token };
    });

    await this.email.sendStaffInvitationEmail(staff.email, staff.token, STAFF_INVITATION_TTL_HOURS);
    return { reinvited: true };
  }

  private refuseSelf(actorId: string, staffId: string): void {
    if (actorId === staffId) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'STAFF_SELF_ADMINISTRATION_REFUSED',
        message: 'Staff cannot change their own roles or account status.',
      });
    }
  }

  private async refuseLastAdmin(tx: Prisma.TransactionClient, staffId: string): Promise<void> {
    const otherActiveAdmins = await tx.staffRoleAssignment.count({
      where: {
        role: StaffRole.ADMIN,
        revokedAt: null,
        staffId: { not: staffId },
        staff: { status: StaffAccountStatus.ACTIVE },
      },
    });

    const isAdmin = await tx.staffRoleAssignment.count({ where: { role: StaffRole.ADMIN, revokedAt: null, staffId } });

    if (isAdmin > 0 && otherActiveAdmins === 0) {
      throw new ConflictException('The last active administrator cannot be removed.');
    }
  }
}
