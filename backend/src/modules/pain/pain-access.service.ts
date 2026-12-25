import { Injectable, NotFoundException } from '@nestjs/common';

import type { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { ConditionCatalogue } from '../condition-modules/condition-catalogue.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';

/** The two modules that share pain details (M10.6, M10.7). */
export const PAIN_MODULES = ['endometriosis', 'adenomyosis'] as const;

@Injectable()
export class PainAccessService {
  constructor(
    private readonly catalogue: ConditionCatalogue,
    private readonly selection: ModuleSelectionService,
    private readonly audit: AuditService,
  ) {}

  /** Open here and switched on by her, for either module; otherwise the routes do not exist. */
  async assertOpen(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    for (const key of PAIN_MODULES) {
      if (this.catalogue.open(key) && (await this.selection.isEnabled(tx, userId, key))) return;
    }
    throw new NotFoundException('Module not found');
  }

  /** Content-free audit: field names only. */
  record(tx: Prisma.TransactionClient, userId: string, action: AuditAction, resourceType: string, resourceId: string, operation: string, changedFields: string[] = []) {
    return this.audit.record({ subjectId: userId, actorId: userId, action, resourceType, resourceId, metadata: { operation, changedFields: [...changedFields].sort() } }, tx);
  }
}
