import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type PeriodsStoppedStatement, type Prisma } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';
import { AuditService } from '../audit/audit.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';

const HOUR_MS = 3_600_000;
const view = (row: PeriodsStoppedStatement) => ({ lastPeriodOn: row.lastPeriodOn.toISOString().slice(0, 10), statedAt: row.updatedAt.toISOString() });

/**
 * Her own statement that her periods have stopped for good (M11.6 amendment 1). **Only she makes it**: nothing works it
 * out from her age or from gaps between periods (M10.9 D2), and nothing else reads it than the pattern search. It is not
 * a diagnosis, raises no warning (M10.9 D4) and changes no prediction. She can withdraw it at any time.
 */
@Injectable()
export class PeriodsStoppedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly audit: AuditService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  async get(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, userId, 'READ');
      const row = await tx.periodsStoppedStatement.findUnique({ where: { userId } });
      return row ? { stated: true, ...view(row) } : { stated: false };
    });
  }

  /** States it, or corrects the date. Safe to repeat. */
  async state(userId: string, lastPeriodOn: string) {
    const day = this.day(lastPeriodOn);
    return this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, userId, 'CREATE');
      const row = await tx.periodsStoppedStatement.upsert({ where: { userId }, create: { userId, lastPeriodOn: day, ...WORKFLOW_PROVENANCE.patientStructuredEntry }, update: { lastPeriodOn: day } });
      // what was stated is never written to the audit record
      await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'HEALTH_SETTING', resourceId: row.id, metadata: { operation: 'health_setting_changed' } }, tx);
      return { stated: true, ...view(row) };
    });
  }

  async withdraw(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, userId, 'DELETE');
      const row = await tx.periodsStoppedStatement.findUnique({ where: { userId } });
      if (!row) throw new NotFoundException('There is no statement to withdraw');
      await tx.periodsStoppedStatement.delete({ where: { id: row.id } });
      await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.DELETE, resourceType: 'HEALTH_SETTING', resourceId: row.id, metadata: { operation: 'health_setting_removed' } }, tx);
      return { stated: false };
    });
  }

  /** A real calendar day, from 1900, that has already begun somewhere on Earth. */
  private day(value: string): Date {
    const day = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(day.getTime()) || !day.toISOString().startsWith(value)) throw new BadRequestException('lastPeriodOn is not a calendar date');
    if (day.getUTCFullYear() < 1900) throw new BadRequestException('lastPeriodOn must not be before 1900');
    if (value > new Date(this.now().getTime() + 14 * HOUR_MS).toISOString().slice(0, 10)) throw new BadRequestException('lastPeriodOn must not be in the future');
    return day;
  }

  private async authorize(tx: Prisma.TransactionClient, userId: string, action: AuthorizationAction): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId: userId, ownerId: userId, resourceType: 'HEALTH_SETTING', resourceId: userId, action, requiredScope: 'REPRODUCTIVE_HEALTH', purpose: 'PERSONAL_HEALTH_MANAGEMENT',
    });
    if (!decision.authorized) throw new ForbiddenException('Unable to access this statement');
  }
}
