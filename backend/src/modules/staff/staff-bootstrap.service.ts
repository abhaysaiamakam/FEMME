import { ConflictException, ForbiddenException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AuditAction, Prisma, StaffAccountStatus, StaffRole } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { runSerializable } from '../../database/serializable-transaction.js';
import { AuditService } from '../audit/audit.service.js';
import { EmailService } from '../email/email.service.js';
import type { PolicyAdminContext } from '../consent/consent-policy-governance.js';
import { adminContextMetadata } from '../consent/consent-policy-governance.js';
import { STAFF_INVITATION_TTL_HOURS, issueStaffInvitation } from './staff-auth.service.js';
import { lockStaffAdministration } from './staff-locks.js';

/**
 * First-administrator bootstrap (ADR-036/037). Only through the audited CLI,
 * only by an operator listed in STAFF_ADMIN_OPERATORS, and only while no
 * active or invited administrator exists. There is no default credential:
 * the new administrator sets a password and TOTP through an emailed,
 * single-use invitation.
 */
@Injectable()
export class StaffBootstrapService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly email: EmailService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Only an operator listed in STAFF_ADMIN_OPERATORS, with a reason of at least
   * 10 characters. A refusal is audited on its own: it is the only write and
   * must be kept even though the operation does not run.
   */
  private async requireOperator(context: PolicyAdminContext): Promise<void> {
    const allowed = (this.config.get<string>('STAFF_ADMIN_OPERATORS') ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);

    if (!allowed.includes(context.operator) || context.reason.trim().length < 10) {
      await this.auditService.record({
        subjectId: null,
        action: AuditAction.ACCESS_DENIED,
        resourceType: 'STAFF_BOOTSTRAP',
        metadata: { decision: 'DENIED', reason: 'OPERATOR_NOT_AUTHORISED_OR_REASON_MISSING', ...adminContextMetadata(context) },
      });
      throw new ForbiddenException({
        statusCode: HttpStatus.FORBIDDEN,
        error: 'STAFF_BOOTSTRAP_NOT_AUTHORISED',
        message: 'The operator is not listed in STAFF_ADMIN_OPERATORS, or no reason (at least 10 characters) was given.',
      });
    }
  }

  async bootstrapAdmin(context: PolicyAdminContext, input: { email: string; displayName: string }) {
    await this.requireOperator(context);

    const email = input.email.trim().toLowerCase();

    const { created: staff, token } = await runSerializable(this.prisma, async (tx) => {
      await lockStaffAdministration(tx, 'bootstrap', true);

      const existingAdmins = await tx.staffRoleAssignment.count({
        where: { role: StaffRole.ADMIN, revokedAt: null, staff: { status: { in: ['ACTIVE', 'INVITED'] } } },
      });

      if (existingAdmins > 0) {
        throw new ConflictException('An administrator already exists; invite further staff through the staff API.');
      }

      try {
        const created = await tx.staffAccount.create({ data: { email, displayName: input.displayName.trim() } });
        await tx.staffRoleAssignment.create({
          data: { staffId: created.id, role: StaffRole.ADMIN, grantedById: null, reason: `Bootstrap: ${context.reason}` },
        });

        await this.auditService.record(
          {
            subjectId: null,
            action: AuditAction.CREATE,
            resourceType: 'STAFF_ACCOUNT',
            resourceId: created.id,
            metadata: { operation: 'staff_admin_bootstrapped', role: StaffRole.ADMIN, ...adminContextMetadata(context) },
          },
          tx,
        );

        // Same transaction: the first administrator never exists without a usable invitation (OPS-001).
        const token = await issueStaffInvitation(tx, created.id);
        return { created, token };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException('A staff account with this email already exists.');
        }
        throw error;
      }
    });

    await this.email.sendStaffInvitationEmail(staff.email, token, STAFF_INVITATION_TTL_HOURS);

    return { staffId: staff.id, email: staff.email, status: staff.status, invitationSent: true };
  }

  /**
   * Recovery when the first administrator's invitation was lost, for example
   * when the email was never delivered (owner decision 2026-12-05, M0.5 W1).
   * Allowed only for the sole administrator, still INVITED and never enrolled
   * (no password, no second factor, never signed in), so it can never take
   * over an account in use. Earlier invitations are spent, a new one is issued
   * and audited in one transaction, and it is emailed after commit. Prints no
   * secret.
   */
  async reissueAdminInvitation(context: PolicyAdminContext, input: { email: string }) {
    await this.requireOperator(context);
    const email = input.email.trim().toLowerCase();

    const { staff, token } = await runSerializable(this.prisma, async (tx) => {
      await lockStaffAdministration(tx, 'bootstrap', true);

      const target = await tx.staffAccount.findUnique({
        where: { email },
        select: {
          id: true, email: true, status: true, passwordHash: true, mfaEnabledAt: true, lastLoginAt: true,
          roles: { where: { role: StaffRole.ADMIN, revokedAt: null }, select: { id: true } },
        },
      });
      const admins = await tx.staffRoleAssignment.count({
        where: { role: StaffRole.ADMIN, revokedAt: null, staff: { status: { in: ['ACTIVE', 'INVITED'] } } },
      });

      const eligible =
        target !== null &&
        target.roles.length > 0 &&
        target.status === StaffAccountStatus.INVITED &&
        target.passwordHash === null &&
        target.mfaEnabledAt === null &&
        target.lastLoginAt === null &&
        admins === 1;
      if (!eligible) {
        throw new ConflictException(
          'Re-issue is allowed only for the sole administrator while still invited and never enrolled; otherwise an administrator re-invites through the staff API.',
        );
      }

      const issued = await issueStaffInvitation(tx, target.id);
      await this.auditService.record(
        {
          subjectId: null,
          action: AuditAction.UPDATE,
          resourceType: 'STAFF_ACCOUNT',
          resourceId: target.id,
          metadata: { operation: 'staff_admin_invitation_reissued', ...adminContextMetadata(context) },
        },
        tx,
      );
      return { staff: target, token: issued };
    });

    await this.email.sendStaffInvitationEmail(staff.email, token, STAFF_INVITATION_TTL_HOURS);
    return { staffId: staff.id, email: staff.email, status: staff.status, invitationSent: true };
  }
}
