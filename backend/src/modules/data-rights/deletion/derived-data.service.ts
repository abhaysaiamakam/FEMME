import { BadRequestException, ConflictException, HttpStatus, Injectable } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { AuditAction } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';
import { withdrawnPurposes } from '../../consent/withdrawn-purposes.js';
import { FindingsDataRightsService } from '../../findings/findings-data-rights.service.js';

/** Purposes under which FEMME stores calculated results she can remove after withdrawing (D20). */
export const DERIVED_PURPOSES = ['CYCLE_PREDICTION', 'CYCLE_INSIGHTS', 'CROSS_CONDITION_INTELLIGENCE'] as const;

@Injectable()
export class DerivedDataService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly findings: FindingsDataRightsService,
    private readonly audit: AuditService,
  ) {}

  /** Removes what was calculated under a purpose she has withdrawn. Her records are untouched. */
  async remove(userId: string, purpose: string) {
    if (!(DERIVED_PURPOSES as readonly string[]).includes(purpose)) throw new BadRequestException('Nothing calculated is stored under that purpose');
    return this.prisma.$transaction(async (tx) => {
      if (!(await withdrawnPurposes(tx, userId)).has(purpose)) {
        throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'CONSENT_NOT_WITHDRAWN', message: 'Withdraw this permission first.' });
      }
      const findingsRemoved = await this.findings.eraseFor(userId, tx, purpose);
      // estimates made before findings existed have no finding to go with
      const older = purpose === 'CYCLE_PREDICTION' ? (await tx.cyclePrediction.deleteMany({ where: { userId } })).count : 0;
      await this.audit.record(
        { subjectId: userId, actorId: userId, action: AuditAction.DELETE, resourceType: 'DERIVED_DATA', resourceId: userId, metadata: { operation: 'derived_data_removed', purpose, findingsRemoved } },
        tx,
      );
      return { purpose, findingsRemoved, olderEstimatesRemoved: older };
    });
  }
}
