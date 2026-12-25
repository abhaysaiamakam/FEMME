import { Injectable, NotFoundException } from '@nestjs/common';

import type { Prisma } from '../../generated/prisma/client.js';
import { AuditAction } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { ConditionCatalogue } from '../condition-modules/condition-catalogue.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';

/** What both migraine writers share: the gate, and a content-free audit entry. */
@Injectable()
export class MigraineAccessService {
  constructor(
    private readonly catalogue: ConditionCatalogue,
    private readonly selection: ModuleSelectionService,
    private readonly audit: AuditService,
  ) {}

  /** As the module page: open here and switched on by her, or it does not exist. */
  async assertOpen(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    if (!this.catalogue.open('migraine') || !(await this.selection.isEnabled(tx, userId, 'migraine'))) {
      throw new NotFoundException('Module not found');
    }
  }

  record(tx: Prisma.TransactionClient, userId: string, action: AuditAction, resourceType: string, resourceId: string, operation: string, changedFields: string[] = []) {
    return this.audit.record({ subjectId: userId, actorId: userId, action, resourceType, resourceId, metadata: { operation, changedFields: [...changedFields].sort() } }, tx);
  }
}
