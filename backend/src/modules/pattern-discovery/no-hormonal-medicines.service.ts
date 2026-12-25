import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';
import { AuditService } from '../audit/audit.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';

/**
 * Her own statement that she does not use hormonal medicines (M11.6 amendment 3, F4). **Nothing reads her medicines**: this
 * is how a woman with periods can be searched at all, because hormonal treatment can make symptoms follow its own cycle.
 * It cannot be checked, is not a diagnosis, and she can withdraw it whenever she wishes. Only she makes it; only the
 * pattern search reads it. Nothing is audited that says what it is.
 */
@Injectable()
export class NoHormonalMedicinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly audit: AuditService,
  ) {}

  async get(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, userId, 'READ');
      const row = await tx.noHormonalMedicinesStatement.findUnique({ where: { userId } });
      return row ? { stated: true, statedAt: row.updatedAt.toISOString() } : { stated: false };
    });
  }

  /** States it. Safe to repeat. */
  async state(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, userId, 'CREATE');
      const row = await tx.noHormonalMedicinesStatement.upsert({ where: { userId }, create: { userId, ...WORKFLOW_PROVENANCE.patientStructuredEntry }, update: {} });
      await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'HEALTH_SETTING', resourceId: row.id, metadata: { operation: 'health_setting_changed' } }, tx);
      return { stated: true, statedAt: row.updatedAt.toISOString() };
    });
  }

  async withdraw(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, userId, 'DELETE');
      const row = await tx.noHormonalMedicinesStatement.findUnique({ where: { userId } });
      if (!row) throw new NotFoundException('There is no statement to withdraw');
      await tx.noHormonalMedicinesStatement.delete({ where: { id: row.id } });
      await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.DELETE, resourceType: 'HEALTH_SETTING', resourceId: row.id, metadata: { operation: 'health_setting_removed' } }, tx);
      return { stated: false };
    });
  }

  private async authorize(tx: Prisma.TransactionClient, userId: string, action: AuthorizationAction): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId: userId, ownerId: userId, resourceType: 'HEALTH_SETTING', resourceId: userId, action, requiredScope: 'REPRODUCTIVE_HEALTH', purpose: 'PERSONAL_HEALTH_MANAGEMENT',
    });
    if (!decision.authorized) throw new ForbiddenException('Unable to access this statement');
  }
}
